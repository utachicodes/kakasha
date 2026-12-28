"""Kakasha API.

Routes computation to deterministic engines (SymPy, exact rational
arithmetic). Responses carry derivation steps and verification evidence.
No endpoint fabricates a verification status: formal_proof_verified is
returned only by the Lean adapter after a successful kernel check.
"""
from __future__ import annotations

import json
import os
import secrets
import shutil
import subprocess
import threading
import time
import zlib
from collections import deque

import sympy
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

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


class RateLimiter:
    """Sliding-window per-key limiter (best effort per process instance)."""

    def __init__(
        self,
        limit_per_minute: int = 300,
        window_seconds: float = 60.0,
        max_keys: int = 10_000,
    ):
        self.limit = limit_per_minute
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: dict = {}
        self._lock = threading.Lock()

    def allow(self, key: str, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        with self._lock:
            cutoff = now - self.window
            dq = self._hits.get(key)
            if dq is None:
                if len(self._hits) >= self.max_keys:
                    self._sweep(cutoff)
                dq = self._hits[key] = deque()
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= self.limit:
                return False
            dq.append(now)
            return True

    def _sweep(self, cutoff: float) -> None:
        """Drop expired keys; if still full, evict the oldest-tracked keys."""
        for k in [k for k, d in self._hits.items() if not d or d[-1] <= cutoff]:
            del self._hits[k]
        while len(self._hits) >= self.max_keys:
            del self._hits[next(iter(self._hits))]


def _rate_limit() -> int:
    try:
        return max(10, int(os.environ.get("RATE_LIMIT_PER_MINUTE", "300")))
    except ValueError:
        return 300


_rate_limiter = RateLimiter(_rate_limit())


def _client_key(request) -> str:
    """Rate limit identity. With TRUST_PROXY=1 use the last X-Forwarded-For
    hop (the one appended by our own proxy); never enable it unless the
    backend is only reachable through a proxy that sets that header."""
    if os.environ.get("TRUST_PROXY", "").lower() in ("1", "true", "yes"):
        fwd = request.headers.get("x-forwarded-for", "")
        hop = fwd.split(",")[-1].strip()
        if hop:
            return hop
    return request.client.host if request.client else "unknown"


@app.middleware("http")
async def _rate_limit_middleware(request, call_next):
    if request.url.path == "/health":
        return await call_next(request)
    client = _client_key(request)
    if not _rate_limiter.allow(client):
        from fastapi.responses import JSONResponse

        return JSONResponse(
            status_code=429,
            content={"detail": "rate limit exceeded; slow down and retry shortly"},
            headers={"Retry-After": "60"},
        )
    return await call_next(request)


def _request_uid(request, fallback: str) -> str:
    # No accounts: identity is a browser-generated id persisted in
    # localStorage and sent as user_id by the frontend. The server
    # simply groups history/attempts under that opaque id.
    return fallback or "anonymous"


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
    graph_source: int = 0
    graph_target: int = 1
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


class ShareRequest(BaseModel):
    payload: dict


class StatsRequest(BaseModel):
    distribution: str
    kind: str
    params: dict = Field(default_factory=dict)
    x: str = ""


class ErrorReportRequest(BaseModel):
    message: str
    url: str = ""
    user_id: str = "anonymous"


@app.get("/health")
def health():
    return {"status": "ok", "service": "kakasha-backend", "sympy": sympy.__version__}


@app.get("/api/capabilities")
def capabilities():
    engine_list = [
        {"name": "SymPy", "role": "symbolic computation", "available": True, "version": sympy.__version__},
        {"name": "NumPy/SciPy", "role": "numeric cross-checks", "available": _numpy_available()},
        {"name": "SageMath", "role": "advanced computation (SageMath)", "available": engines.sage_available()},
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
def solve(req: SolveRequest, request: Request):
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
        elif operation == "laplace":
            sol = solver.solve_laplace(expression, variable, inverse=False)
        elif operation == "inverse_laplace":
            sol = solver.solve_laplace(expression, variable, inverse=True)
        elif operation == "fourier":
            sol = solver.solve_fourier(expression, variable, inverse=False)
        elif operation == "inverse_fourier":
            sol = solver.solve_fourier(expression, variable, inverse=True)
        elif operation == "optimize":
            sol = solver.solve_optimize(expression, variable)
        elif operation == "graph":
            sol = solver.solve_graph(req.matrix or [], req.matrix_operation or "shortest",
                                     req.graph_source, req.graph_target)
        else:
            sol = solver.solve_expression(expression, operation, variable)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"computation failed: {exc}") from exc
    payload = sol.to_dict()
    store.record_solve(_request_uid(request, req.user_id), sol.operation, sol.classification,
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
def grade(req: GradeRequest, request: Request):
    uid = _request_uid(request, req.user_id)
    result = assess.grade(req.question_ids, req.answers, uid)
    for row in result["results"]:
        if "topic" in row:
            store.record_attempt(uid, row["topic"], bool(row.get("correct")))
    m = store.mastery(uid)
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
def get_mastery(user_id: str, request: Request):
    uid = _request_uid(request, user_id)
    m = store.mastery(uid)
    m["recommendations"] = knowledge.recommend_next(m["topics"])
    return m


@app.post("/api/share")
def create_share(req: ShareRequest):
    payload_json = json.dumps(req.payload)
    if len(payload_json) > 10000:
        raise HTTPException(status_code=422, detail="share payload too large")
    for _ in range(5):
        code = secrets.token_urlsafe(6)[:8]
        if store.create_share(code, payload_json):
            return {"code": code, "path": f"/api/share/{code}"}
    raise HTTPException(status_code=500, detail="could not allocate share code")


@app.get("/api/share/{code}")
def get_share(code: str):
    row = store.get_share(code)
    if row is None:
        raise HTTPException(status_code=404, detail="unknown share code")
    return {"code": code, "payload": json.loads(row["payload_json"]), "created_at": row["created_at"]}


@app.get("/api/review-queue/{user_id}")
def review_queue(user_id: str, request: Request):
    uid = _request_uid(request, user_id)
    now = time.time()
    due = []
    for row in store.topic_attempt_stats(uid):
        topic = row["topic"]
        attempts = int(row["n"])
        correct = int(row["c"] or 0)
        score = correct / attempts if attempts else 0.0
        last_at = float(row["last_at"] or now)
        if score >= 0.8:
            interval_days = 7
        elif score >= 0.5:
            interval_days = 3
        else:
            interval_days = 1
        days_since = (now - last_at) / 86400.0
        if days_since < interval_days:
            continue
        entry = {
            "topic": topic,
            "score": round(score, 3),
            "attempts": attempts,
            "interval_days": interval_days,
            "days_since": round(days_since, 2),
            "reason": f"last practised {days_since:.1f} days ago (interval {interval_days} days at {round(score * 100)}%)",
        }
        if topic in assess.TOPIC_TO_GENERATOR:
            seed = zlib.crc32(f"{topic}:{uid}".encode()) & 0x7FFFFFFF
            questions, ids = assess.generate(topic, "medium", 1, seed)
            entry["question"] = questions[0]
            entry["question_id"] = ids[0]
        due.append(entry)
    due.sort(key=lambda e: -e["days_since"])
    return {"user_id": uid, "due": due}


@app.post("/api/stats")
def stats(req: StatsRequest):
    try:
        return solver.stats_query(req.distribution, req.kind, req.params, req.x)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"statistics computation failed: {exc}") from exc


def _run_tesseract(tesseract: str, tmp_path: str):
    """Run tesseract synchronously; async callers must use run_in_threadpool."""
    return subprocess.run(
        [tesseract, tmp_path, "stdout", "--psm", "6"],
        capture_output=True, text=True, timeout=120, check=False,
    )


@app.post("/api/ocr")
async def ocr_upload(file: UploadFile = File(...)):
    """Extract draft text from an uploaded image (tesseract) or PDF (pypdf).

    The result is always flagged needs_confirmation: OCR of mathematical
    notation is error-prone, so the frontend loads it into the editor for
    the user to correct before anything is solved. Scanned-image PDFs
    without a text layer are rejected with an explanation instead of
    silently returning empty text.
    """
    import io
    import tempfile

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=422, detail="uploaded file is empty")
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=422, detail="file exceeds the 10MB limit")
    name = (file.filename or "").lower()
    ctype = (file.content_type or "").lower()
    if "pdf" in ctype or name.endswith(".pdf"):
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            text = "\n".join((page.extract_text() or "") for page in reader.pages).strip()
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"could not read PDF: {exc}") from exc
        if not text:
            raise HTTPException(
                status_code=422,
                detail="no extractable text layer in this PDF (scanned page images are not OCRed by the PDF path; upload a page image instead)",
            )
        return {"kind": "pdf-text", "engine": "pypdf", "text": text[:20000], "needs_confirmation": True}
    if ctype.startswith("image/") or name.rsplit(".", 1)[-1] in ("png", "jpg", "jpeg", "tif", "tiff", "webp", "bmp"):
        tesseract = shutil.which("tesseract")
        if tesseract is None:
            raise HTTPException(
                status_code=503,
                detail="image OCR unavailable: tesseract binary not installed on the server (local/Docker installs can add it; the deployed serverless API does not)",
            )
        suffix = "." + (name.rsplit(".", 1)[-1] if "." in name else "png")
        if suffix not in (".png", ".jpg", ".jpeg", ".tif", ".tiff", ".webp", ".bmp"):
            suffix = ".png"
        try:
            with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
                tmp.write(data)
                tmp_path = tmp.name
            proc = await run_in_threadpool(_run_tesseract, tesseract, tmp_path)
        except subprocess.TimeoutExpired as exc:
            raise HTTPException(status_code=422, detail="OCR timed out after 120 seconds") from exc
        finally:
            try:
                os.unlink(tmp_path)  # type: ignore[bound]
            except Exception:
                pass
        text = (proc.stdout or "").strip()
        if not text:
            raise HTTPException(status_code=422, detail="OCR found no text in this image")
        return {"kind": "image-ocr", "engine": "tesseract", "text": text[:20000], "needs_confirmation": True}
    raise HTTPException(status_code=422, detail="unsupported file type: upload an image or a PDF")


@app.post("/api/sage")
def sage(req: EngineRequest):
    try:
        return engines.sage_op(req.operation, req.params)
    except ExpressionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"SageMath failed: {exc}") from exc


@app.post("/api/errors")
def report_error(req: ErrorReportRequest, request: Request):
    if not req.message.strip():
        raise HTTPException(status_code=422, detail="message is required")
    err_id = store.record_error(req.message, req.url, _request_uid(request, req.user_id))
    return {"stored": True, "id": err_id}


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
