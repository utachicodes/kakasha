"""Kakasha API.

Routes computation to deterministic engines (SymPy, exact rational
arithmetic). Responses carry derivation steps and verification evidence.
No endpoint fabricates a verification status: formal_proof_verified is
returned only by the Lean adapter after a successful kernel check.
"""
from __future__ import annotations

import os
import shutil

import sympy
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import assess, engines, knowledge, lean_engine, research, solver, store, tutor
from .expr import ExpressionError
from .latex import convert_latex

app = FastAPI(title="Kakasha Mathematical Intelligence Workspace", version="0.1.0")

def _cors_origins() -> list:
    defaults = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://kakasha.utachi.website",
    ]
    extra = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    return defaults + [o for o in extra if o not in defaults]


app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.middleware("http")
async def _strip_vercel_function_prefix(request, call_next):
    """Vercel rewrites route requests to /api/index.py/<path> and (for
    backend framework projects) routes using the rewritten destination
    path, so the ASGI scope arrives as /api/index.py/api/solve for a
    request to /api/solve. Strip that prefix before routing. Local
    uvicorn requests never carry it, so this is a no-op in development.
    """
    path = request.scope.get("path", "")
    prefix = "/api/index.py"
    if path == prefix or path.startswith(prefix + "/"):
        stripped = path[len(prefix):] or "/"
        request.scope["path"] = stripped
        request.scope["raw_path"] = stripped.encode()
    return await call_next(request)


class SolveRequest(BaseModel):
    expression: str = ""
    latex: str = ""
    operation: str = "simplify"
    variable: str = "x"
    limit_point: str = "0"
    lower: str = ""
    upper: str = ""
    ode_rhs: str = ""
    ode_dependent: str = "y"
    ode_x0: str = ""
    ode_y0: str = ""
    series_terms: int = 6
    matrix: list | None = None
    matrix_operation: str | None = None
    user_id: str = "anonymous"


class ConvertLatexRequest(BaseModel):
    latex: str


class EngineRequest(BaseModel):
    operation: str
    params: dict = Field(default_factory=dict)


class CheckWorkRequest(BaseModel):
    operation: str = "differentiate"
    expression: str
    variable: str = "x"
    steps: list[str]


class GenerateRequest(BaseModel):
    topic: str = "calculus-1"
    difficulty: str = "medium"
    count: int = 5
    seed: int | None = None


class GradeRequest(BaseModel):
    question_ids: list[str]
    answers: dict[str, str]
    user_id: str = "anonymous"


class ExploreRequest(BaseModel):
    expression: str
    variable: str = "x"
    lo: float = -5.0
    hi: float = 5.0
    count: int = 61


class AbcRequest(BaseModel):
    bound: int = 200


class DiophantineRequest(BaseModel):
    exponent: int = 3
    bound: int = 100


class ProveRequest(BaseModel):
    theorem_id: str


@app.get("/health")
def health():
    return {"status": "ok", "service": "kakasha-backend", "sympy": sympy.__version__}


@app.get("/api/capabilities")
def capabilities():
    engine_list = [
        {"name": "SymPy", "role": "symbolic computation", "available": True, "version": sympy.__version__},
        {"name": "NumPy/SciPy", "role": "numeric cross-checks", "available": _numpy_available()},
        {"name": "SageMath", "role": "advanced computation (adapter specified)", "available": shutil.which("sage") is not None},
        {"name": "PARI/GP", "role": "computational number theory", "available": engines.pari_available()},
        {"name": "GAP", "role": "computational algebra", "available": engines.gap_available()},
        {"name": "Lean 4 + Mathlib", "role": "formal proof verification", "available": lean_engine.lean_binary() is not None},
    ]
    return {"engines": engine_list, "curriculum": knowledge.curriculum_graph()}


def _numpy_available() -> bool:
    try:
        import numpy  # noqa: F401
        import scipy  # noqa: F401

        return True
    except Exception:
        return False


@app.get("/api/curriculum")
def curriculum():
    return knowledge.curriculum_graph()


@app.get("/api/curriculum/{topic_id}")
def curriculum_topic(topic_id: str):
    found = knowledge.topic(topic_id)
    if found is None:
        raise HTTPException(status_code=404, detail="unknown topic")
    return found


@app.post("/api/convert-latex")
def convert_latex_endpoint(req: ConvertLatexRequest):
    try:
        conv = convert_latex(req.latex)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {
        "expression": conv.expression,
        "kind": conv.kind,
        "variable": conv.variable,
        "lower": conv.lower,
        "upper": conv.upper,
        "index_variable": conv.index_variable,
        "extra": conv.extra,
    }


@app.post("/api/solve")
def solve(req: SolveRequest):
    try:
        expression = req.expression
        operation = req.operation
        variable = req.variable
        lower, upper, limit_point = req.lower, req.upper, req.limit_point
        # Editor LaTeX takes precedence over the plain-text field and can
        # carry integral/summation/limit structure with it.
        if req.latex.strip() and operation != "matrix":
            conv = convert_latex(req.latex)
            expression = conv.expression
            if conv.kind == "integral" and operation == "integrate":
                if conv.lower is not None and conv.upper is not None:
                    operation = "integrate_definite"
                    lower, upper = conv.lower, conv.upper
                if conv.variable:
                    variable = conv.variable
            elif conv.kind == "summation":
                operation = "summation"
                variable = conv.index_variable or conv.variable or "k"
                if conv.lower is not None:
                    lower = conv.lower
                if conv.upper is not None:
                    upper = conv.upper
            elif conv.kind == "derivative":
                operation = "differentiate2" if conv.extra.get("order") == 2 else "differentiate"
                if conv.variable:
                    variable = conv.variable
            elif conv.kind == "limit":
                operation = "limit"
                if conv.variable:
                    variable = conv.variable
                if conv.lower is not None:
                    limit_point = conv.lower
        if operation == "matrix":
            sol = solver.solve_matrix(req.matrix or [], req.matrix_operation or "determinant")
        elif operation == "limit":
            sol = solver.solve_limit(expression, variable, limit_point)
        elif operation == "integrate_definite":
            sol = solver.solve_definite_integral(expression, variable, lower or "0", upper or "oo")
        elif operation == "summation":
            sol = solver.solve_summation(expression, variable, lower or "0", upper or "oo")
        elif operation == "ode":
            sol = solver.solve_ode(req.ode_rhs or expression, variable, req.ode_dependent, req.ode_x0, req.ode_y0)
        elif operation == "series_expand":
            sol = solver.solve_series_expansion(expression, variable, limit_point or "0", req.series_terms)
        else:
            sol = solver.solve_expression(expression, operation, variable)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"computation failed: {exc}") from exc
    payload = sol.to_dict()
    store.record_solve(req.user_id, sol.operation, sol.classification,
                       req.latex or expression or str(req.matrix), sol.result_str or sol.result_latex,
                       sol.verification_status)
    return payload


@app.post("/api/pari")
def pari(req: EngineRequest):
    try:
        return engines.pari_op(req.operation, req.params)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"PARI/GP failed: {exc}") from exc


@app.post("/api/gap")
def gap(req: EngineRequest):
    try:
        return engines.gap_op(req.operation, req.params)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"GAP failed: {exc}") from exc


@app.post("/api/check-work")
def check_work(req: CheckWorkRequest):
    try:
        if req.operation == "differentiate":
            return tutor.check_differentiation(req.expression, req.variable, req.steps)
        if req.operation == "equivalence":
            return tutor.check_equivalence_chain(req.steps, req.variable)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    raise HTTPException(status_code=422, detail="unsupported check operation")


@app.post("/api/generate")
def generate(req: GenerateRequest):
    try:
        questions, ids = assess.generate(req.topic, req.difficulty, req.count, req.seed)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"questions": questions, "question_ids": ids}


@app.post("/api/grade")
def grade(req: GradeRequest):
    result = assess.grade(req.question_ids, req.answers, req.user_id)
    for row in result["results"]:
        if "topic" in row:
            store.record_attempt(req.user_id, row["topic"], bool(row.get("correct")))
    m = store.mastery(req.user_id)
    result["recommendations"] = knowledge.recommend_next(m["topics"])
    return result


@app.post("/api/explore")
def explore(req: ExploreRequest):
    try:
        return solver.sample_expression(req.expression, req.variable, req.lo, req.hi, req.count)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/prove/catalog")
def prove_catalog():
    return {"theorems": lean_engine.catalog()}


@app.post("/api/prove")
def prove(req: ProveRequest):
    try:
        return lean_engine.attempt_proof(req.theorem_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/research/abc")
def research_abc(req: AbcRequest):
    return research.abc_search(req.bound)


@app.post("/api/research/diophantine")
def research_diophantine(req: DiophantineRequest):
    try:
        return research.diophantine_search(req.exponent, req.bound)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/daily-challenge")
def daily_challenge():
    """Deterministic daily set: same date, same questions, for every user."""
    import datetime

    today = datetime.date.today()
    topics = ["calculus-1", "calculus-2", "linear-algebra", "probability", "algebra"]
    topic = topics[today.toordinal() % len(topics)]
    seed = int(today.strftime("%Y%m%d"))
    questions, ids = assess.generate(topic, "medium", 3, seed)
    return {"date": today.isoformat(), "topic": topic, "questions": questions, "question_ids": ids}


@app.get("/api/mastery/{user_id}")
def get_mastery(user_id: str):
    m = store.mastery(user_id)
    m["recommendations"] = knowledge.recommend_next(m["topics"])
    return m


@app.get("/api/killer-demo")
def killer_demo():
    demos = []
    specs = [
        ("Integration by parts with verification", {"expression": "x*exp(x)", "operation": "integrate", "variable": "x"}),
        ("Eigenvalues with residual verification", {"expression": "", "operation": "matrix", "matrix": [[2, 1], [0, 3]], "matrix_operation": "eigen"}),
        ("Exact binomial probability", None),
        ("Diophantine search (observation only)", None),
        ("Formal proof via Lean (status comes from the kernel)", None),
    ]
    for title, spec in specs:
        entry = {"title": title}
        if spec is not None:
            try:
                if spec.get("operation") == "matrix":
                    sol = solver.solve_matrix(spec["matrix"], spec["matrix_operation"])
                else:
                    sol = solver.solve_expression(spec["expression"], spec["operation"], spec["variable"])
                entry["solution"] = sol.to_dict()
            except Exception as exc:
                entry["error"] = str(exc)
        demos.append(entry)
    from fractions import Fraction

    from sympy import binomial as _binom

    _p = Fraction(1, 3)
    _prob = Fraction(int(_binom(10, 4))) * _p**4 * (1 - _p) ** 6
    demos[2]["probability"] = {
        "problem": "X ~ Binomial(n=10, p=1/3). Compute P(X=4) exactly.",
        "result_fraction": f"{_prob.numerator}/{_prob.denominator}",
        "verification_status": "exact_symbolic_verified",
        "evidence": "C(10,4) * (1/3)^4 * (2/3)^6 computed with exact rational arithmetic",
    }
    demos[3]["research"] = research.diophantine_search(3, 60)
    demos[4]["lean_status"] = lean_engine.lean_binary()
    return {"demos": demos}


@app.exception_handler(ExpressionError)
def expression_error_handler(_request: Request, exc: ExpressionError):
    from fastapi.responses import JSONResponse

    return JSONResponse(status_code=422, content={"detail": str(exc)})
