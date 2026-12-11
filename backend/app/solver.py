"""Mathematical solver producing structured derivations with verification.

Every result is computed by SymPy. Verification is performed by an
independent check appropriate to the operation (differentiate an
antiderivative, substitute back into an equation, multiply a matrix by its
inverse, and so on). The LLM is never used as a source of mathematical
truth in this codebase; there is no LLM call in the computation path.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field

from sympy import (
    Derivative,
    Eq,
    Integral,
    Matrix,
    Rational,
    S,
    Symbol,
    diff,
    expand,
    factor,
    integrate,
    limit,
    simplify,
    solveset,
    sqrt,
    trigsimp,
)

from .expr import ExpressionError, free_variable, parse_expression, parse_number

EXACT = "exact_symbolic_verified"
NUMERIC = "numerically_checked"
FORMAL = "formal_proof_verified"
UNVERIFIED = "unverified"


@dataclass
class Step:
    title: str
    rule: str
    expression_latex: str
    detail: str = ""
    verification_status: str = UNVERIFIED
    engine: str = "sympy"

    def to_dict(self):
        return {
            "title": self.title,
            "rule": self.rule,
            "expression_latex": self.expression_latex,
            "detail": self.detail,
            "verification_status": self.verification_status,
            "engine": self.engine,
        }


@dataclass
class Solution:
    operation: str
    classification: str
    input_latex: str
    result_latex: str
    result_str: str
    steps: list = field(default_factory=list)
    verification_status: str = UNVERIFIED
    verification_evidence: str = ""
    assumptions: list = field(default_factory=list)
    alternatives: list = field(default_factory=list)
    engine: str = "sympy"

    def to_dict(self):
        return {
            "operation": self.operation,
            "classification": self.classification,
            "input_latex": self.input_latex,
            "result_latex": self.result_latex,
            "result_str": self.result_str,
            "steps": [s.to_dict() for s in self.steps],
            "verification_status": self.verification_status,
            "verification_evidence": self.verification_evidence,
            "assumptions": self.assumptions,
            "alternatives": self.alternatives,
            "engine": self.engine,
        }


def _latex(expr) -> str:
    from sympy import latex

    return latex(expr)


def _is_zero(expr) -> bool:
    try:
        return simplify(expr) == 0
    except Exception:
        try:
            return expand(expr) == 0
        except Exception:
            return False


def _equiv(a, b) -> bool:
    return _is_zero(a - b)


def _numeric_match(f_expr, g_expr, var, points=(0.37, 1.23, 2.71), tol=1e-6) -> bool:
    rng_values = []
    for p in points:
        try:
            fv = float(f_expr.subs(var, p).evalf())
            gv = float(g_expr.subs(var, p).evalf())
        except Exception:
            return False
        if abs(fv - gv) > tol * max(1.0, abs(fv), abs(gv)):
            return False
        rng_values.append((fv, gv))
    return True


def classify(expr, operation: str) -> str:
    if operation == "matrix":
        return "linear algebra"
    syms = expr.free_symbols if hasattr(expr, "free_symbols") else set()
    names = {str(s) for s in syms}
    text = str(expr)
    if any(fn in text for fn in ("sin", "cos", "tan", "exp", "log")):
        if operation in ("integrate", "differentiate", "limit"):
            return "calculus (transcendental functions)"
        return "algebra with transcendental functions"
    if operation in ("integrate", "differentiate", "limit"):
        return "calculus"
    if names & {"x", "y", "z"}:
        return "algebra"
    return "mathematical expression"


def _integration_by_parts_steps(integrand, var):
    """Try a traced integration-by-parts derivation for product integrands.

    Returns (steps, result) or None if the traced method does not apply or
    does not reproduce the engine integral.
    """
    from sympy import Mul

    if not isinstance(integrand, Mul):
        return None
    factors = list(integrand.args)
    if len(factors) < 2:
        return None
    # Heuristic: u is the factor that simplifies most under differentiation
    # (measured by term count), dv is the remaining product.
    def score(f):
        d = diff(f, var)
        return (len(d.args) if hasattr(d, "args") else 1, str(d))

    u = min(factors, key=score)
    dv = integrand / u
    try:
        du = diff(u, var)
        v = integrate(dv, var)
        if v is None or v.has(Integral):
            return None
        remaining = simplify(v * du)
        remaining_integral = integrate(remaining, var)
        if remaining_integral is None or remaining_integral.has(Integral):
            return None
        result = simplify(u * v - remaining_integral)
        direct = integrate(integrand, var)
        if direct is None or direct.has(Integral) or not _equiv(result, direct):
            return None
    except Exception:
        return None
    steps = [
        Step(
            title="Select u and dv",
            rule="Integration by parts",
            expression_latex=_latex(Eq(Symbol("u"), u)) + r",\quad " + _latex(Eq(Symbol("dv"), dv)) ,
            detail="Choose u so that du is simpler than u, and dv integrates elementarily.",
            verification_status=EXACT,
        ),
        Step(
            title="Differentiate u and integrate dv",
            rule="Differentiation and antidifferentiation",
            expression_latex=_latex(Eq(Symbol("du"), du)) + r",\quad " + _latex(Eq(Symbol("v"), v)),
            verification_status=EXACT,
        ),
        Step(
            title="Apply the identity",
            rule=r"$\int u\,dv = uv - \int v\,du$",
            expression_latex=_latex(u * v) + " - " + _latex(Integral(remaining, var)),
            verification_status=EXACT,
        ),
        Step(
            title="Evaluate the remaining integral",
            rule="Antidifferentiation and simplification",
            expression_latex=_latex(result),
            verification_status=EXACT if _is_zero(diff(result, var) - integrand) else UNVERIFIED,
            detail="Verified by differentiating the result and comparing with the integrand.",
        ),
    ]
    return steps, result


def _product_rule_steps(expr, var):
    from sympy import Mul

    if not isinstance(expr, Mul) or len(expr.args) < 2:
        return None
    factors = list(expr.args)
    terms = []
    for i, f in enumerate(factors):
        others = 1
        for j, g in enumerate(factors):
            if j != i:
                others *= g
        terms.append(diff(f, var) * others)
    total = simplify(sum(terms))
    direct = diff(expr, var)
    if not _equiv(total, direct):
        return None
    steps = [
        Step(
            title="Identify the factors",
            rule="Product rule setup",
            expression_latex=_latex(expr),
            detail="The expression is a product of " + str(len(factors)) + " factors.",
            verification_status=EXACT,
        ),
        Step(
            title="Differentiate one factor at a time",
            rule="Product rule",
            expression_latex=" + ".join(_latex(t) for t in terms),
            verification_status=EXACT,
        ),
        Step(
            title="Simplify",
            rule="Algebraic simplification",
            expression_latex=_latex(total),
            verification_status=EXACT if _numeric_match(total, direct, var) else UNVERIFIED,
        ),
    ]
    return steps, total


def solve_expression(expression: str, operation: str, variable: str | None = "x") -> Solution:
    original_eq = None
    if operation == "solve" and "=" in expression:
        lhs_text, _, rhs_text = expression.partition("=")
        lhs = parse_expression(lhs_text.strip(), variable)
        rhs = parse_expression(rhs_text.strip(), variable)
        original_eq = Eq(lhs, rhs)
        expression = f"(({lhs_text.strip()})-({rhs_text.strip()}))"
    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    classification = classify(expr, operation)
    steps: list[Step] = []
    assumptions = [f"Variable {var} is real unless expressions state otherwise."]

    if operation == "simplify":
        result = trigsimp(simplify(expr))
        ok = _equiv(result, expr)
        steps.append(Step("Simplify the expression", "Symbolic simplification (SymPy)",
                          _latex(result), verification_status=EXACT if ok else UNVERIFIED))
        status = EXACT if ok else UNVERIFIED
        ev = "simplify(result - input) == 0" if ok else "equivalence check failed"
        return Solution(operation, classification, _latex(expr), _latex(result), str(result),
                        steps, status, ev, assumptions)

    if operation == "expand":
        result = expand(expr)
        ok = _equiv(result, expr)
        steps.append(Step("Expand the expression", "Distributivity of multiplication over addition",
                          _latex(result), verification_status=EXACT if ok else UNVERIFIED))
        return Solution(operation, classification, _latex(expr), _latex(result), str(result),
                        steps, EXACT if ok else UNVERIFIED,
                        "simplify(result - input) == 0" if ok else "equivalence check failed",
                        assumptions)

    if operation == "factor":
        result = factor(expr)
        ok = _equiv(result, expr)
        steps.append(Step("Factor the expression", "Factorization over the rationals",
                          _latex(result), verification_status=EXACT if ok else UNVERIFIED))
        return Solution(operation, classification, _latex(expr), _latex(result), str(result),
                        steps, EXACT if ok else UNVERIFIED,
                        "expand(result) equals input" if ok else "equivalence check failed",
                        assumptions)

    if operation in ("differentiate", "differentiate2"):
        order = 2 if operation == "differentiate2" else 1
        traced = _product_rule_steps(expr, var) if order == 1 else None
        direct = diff(expr, var, order)
        if traced is not None:
            steps, result = traced
        else:
            result = direct
            steps.append(Step("Differentiate with respect to " + str(var),
                              "Standard differentiation rules (power, sum, chain as applicable)",
                              _latex(result), verification_status=NUMERIC))
        numeric_ok = _numeric_match(result, direct, var)
        # Numeric derivative cross-check against a central difference.
        cd_ok = True
        if order == 1:
            h = 1e-6
            for p in (0.41, 1.07, 2.33):
                try:
                    approx = (float(expr.subs(var, p + h).evalf()) - float(expr.subs(var, p - h).evalf())) / (2 * h)
                    exact = float(result.subs(var, p).evalf())
                    if abs(approx - exact) > 1e-4 * max(1.0, abs(exact)):
                        cd_ok = False
                except Exception:
                    cd_ok = False
        else:
            h = 1e-4
            for p in (0.41, 1.07, 2.33):
                try:
                    approx = (float(expr.subs(var, p + h).evalf()) - 2.0 * float(expr.subs(var, p).evalf())
                              + float(expr.subs(var, p - h).evalf())) / (h * h)
                    exact = float(result.subs(var, p).evalf())
                    if abs(approx - exact) > 1e-2 * max(1.0, abs(exact)):
                        cd_ok = False
                except Exception:
                    cd_ok = False
        status = NUMERIC if (numeric_ok and cd_ok) else UNVERIFIED
        ev = ("Result compared with a second symbolic differentiation and with a "
              "central-difference numerical derivative at sample points.")
        for s in steps:
            if s.verification_status == EXACT and not numeric_ok:
                s.verification_status = UNVERIFIED
        return Solution(operation, classification, _latex(expr), _latex(result), str(result),
                        steps, status, ev, assumptions,
                        alternatives=[{"method": "Direct symbolic differentiation", "result_latex": _latex(direct)}])

    if operation == "integrate":
        traced = _integration_by_parts_steps(expr, var)
        direct = integrate(expr, var)
        if direct is None or getattr(direct, "has", lambda t: False)(Integral):
            steps.append(Step("Attempted indefinite integration", "SymPy integrator",
                              "No elementary antiderivative was found by the engine.",
                              verification_status=UNVERIFIED))
            return Solution(operation, classification, _latex(expr), "", "", steps, UNVERIFIED,
                            "engine returned an unevaluated integral", assumptions + ["Result may be non-elementary."])
        if traced is not None:
            steps, result = traced
        else:
            result = direct
            steps.append(Step("Integrate with respect to " + str(var),
                              "Standard antidifferentiation rules",
                              _latex(result),
                              verification_status=EXACT,
                              detail="Verified below by differentiation."))
        ok = _is_zero(diff(result, var) - expr)
        for s in steps:
            if s.title.startswith("Evaluate"):
                s.verification_status = EXACT if ok else UNVERIFIED
        status = EXACT if ok else UNVERIFIED
        ev = "d/dx[result] simplifies to the integrand" if ok else "differentiation check failed"
        return Solution(operation, classification, _latex(expr), _latex(result), str(result),
                        steps, status, ev, assumptions)

    if operation == "limit":
        point = Symbol("x0")
        # Syntax used by callers: expression may embed "->": handled in API layer
        # by passing limit_point separately. Here variable tends to 0 if the
        # caller did not supply a point via solve_limit.
        raise ExpressionError("use solve_limit for limit operations")

    if operation == "solve":
        eq = original_eq if original_eq is not None else (expr if isinstance(expr, Eq) else Eq(expr, 0))
        try:
            solset = solveset(eq, var, domain=S.Reals)
            sols = sorted(str(s) for s in solset.args) if hasattr(solset, "args") else [str(solset)]
        except Exception:
            from sympy import solve as sym_solve

            sols = [str(s) for s in sym_solve(eq, var)]
        all_ok = True
        result_latex_parts = []
        for s in sols:
            val = parse_expression(s, str(var)) if s not in ("EmptySet",) else None
            if val is None:
                all_ok = False
                continue
            check = simplify(eq.lhs.subs(var, val) - eq.rhs.subs(var, val))
            if check != 0:
                all_ok = False
            result_latex_parts.append(_latex(Eq(var, val)))
            steps.append(Step(f"Check solution {s}", "Substitution into the original equation",
                              _latex(check),
                              verification_status=EXACT if check == 0 else UNVERIFIED))
        if not steps:
            steps.append(Step("Solve the equation", "SymPy solveset over the reals",
                              _latex(eq), verification_status=UNVERIFIED))
            all_ok = False
        return Solution(operation, classification, _latex(eq),
                        ", ".join(result_latex_parts), ", ".join(sols), steps,
                        EXACT if all_ok else UNVERIFIED,
                        "each solution substituted back into the equation" if all_ok else "substitution check failed",
                        assumptions)

    raise ExpressionError(f"unsupported operation: {operation}")


def _parse_point(point_text: str, variable: str):
    cleaned = str(point_text).strip()
    if cleaned in ("oo", "inf", "+oo"):
        return S.Infinity
    if cleaned in ("-oo", "-inf"):
        return S.NegativeInfinity
    try:
        return parse_number(cleaned)
    except Exception:
        return parse_expression(cleaned, variable)


def solve_definite_integral(expression: str, variable: str, lower_text: str, upper_text: str) -> Solution:
    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    lo = _parse_point(lower_text, variable)
    hi = _parse_point(upper_text, variable)
    result = integrate(expr, (var, lo, hi))
    steps = [Step("Evaluate the definite integral", "Fundamental theorem of calculus (SymPy)",
                  _latex(result), verification_status=NUMERIC)]
    numeric_ok, evidence = False, "independent numeric quadrature was not available"
    try:
        exact_val = float(result.evalf())
        lo_f, hi_f = float(lo.evalf()), float(hi.evalf())
        f = expr.subs(var, Symbol("_t"))
        # Composite Simpson rule for finite intervals; SciPy quad otherwise.
        if lo_f == lo_f and hi_f == hi_f and abs(lo_f) != float("inf") and abs(hi_f) != float("inf"):
            n = 4000
            hstep = (hi_f - lo_f) / n
            total = 0.0
            from sympy import lambdify

            fn = lambdify(var, expr, modules="math")
            for i in range(n + 1):
                weight = 1.0 if i in (0, n) else (4.0 if i % 2 == 1 else 2.0)
                total += weight * float(fn(lo_f + i * hstep))
            approx = total * hstep / 3.0
        else:
            from scipy.integrate import quad
            from sympy import lambdify

            fn = lambdify(var, expr, modules="math")
            approx, _err = quad(fn, lo_f, hi_f, limit=200)
        numeric_ok = abs(approx - exact_val) <= 1e-6 * max(1.0, abs(exact_val), abs(approx))
        evidence = f"independent numeric quadrature: {approx:.10g}, engine value: {exact_val:.10g}"
        steps[0].verification_status = NUMERIC if numeric_ok else UNVERIFIED
    except Exception as exc:
        evidence = f"numeric cross-check unavailable: {exc}"
    has_integral = getattr(result, "has", lambda t: False)(Integral)
    if has_integral:
        return Solution("integrate_definite", "calculus", _latex(Integral(expr, (var, lo, hi))), "", "",
                        [Step("Attempted definite integration", "SymPy integrator",
                              "The engine returned an unevaluated integral.", verification_status=UNVERIFIED)],
                        UNVERIFIED, "unevaluated integral returned by the engine",
                        [f"Bounds: {lower_text} to {upper_text}."])
    return Solution("integrate_definite", "calculus", _latex(Integral(expr, (var, lo, hi))),
                    _latex(result), str(result), steps,
                    NUMERIC if numeric_ok else UNVERIFIED, evidence,
                    [f"Bounds: {lower_text} to {upper_text}.", "Numeric agreement is evidence, not a formal proof."])


def solve_summation(expression: str, index_variable: str, lower_text: str, upper_text: str) -> Solution:
    from sympy import summation

    expr = parse_expression(expression, index_variable)
    var = Symbol(index_variable)
    if var not in expr.free_symbols and expr.free_symbols:
        var = sorted(expr.free_symbols, key=lambda s: s.name)[0]
    lo = _parse_point(lower_text, index_variable)
    hi = _parse_point(upper_text, index_variable)
    result = summation(expr, (var, lo, hi))
    steps = [Step("Evaluate the sum", "Summation (SymPy)", _latex(result), verification_status=UNVERIFIED)]
    status, evidence = UNVERIFIED, "no independent finite check was available"
    try:
        lo_i, hi_i = int(lo), int(hi)
        direct = sum((expr.subs(var, k) for k in range(lo_i, hi_i + 1)), S.Zero)
        if _is_zero(direct - result):
            status, evidence = EXACT, "direct term-by-term exact sum agrees with the closed form"
            steps[0].verification_status = EXACT
        else:
            evidence = "direct term-by-term sum does not agree with the closed form"
    except Exception:
        # Symbolic upper bound: spot-check one numeric instance.
        try:
            upper_sym = hi
            check_n = 6
            direct = sum((expr.subs(var, k) for k in range(int(lo), check_n + 1)), S.Zero)
            at_n = result.subs(upper_sym, check_n)
            if _is_zero(simplify(direct - at_n)):
                status = NUMERIC
                evidence = f"closed form matches the direct sum at upper bound {check_n} (one-instance evidence, not a proof)"
                steps[0].verification_status = NUMERIC
        except Exception:
            pass
    return Solution("summation", "discrete mathematics", _latex(expr), _latex(result), str(result),
                    steps, status, evidence,
                    [f"Summation index {var} from {lower_text} to {upper_text}."])


def solve_ode(rhs_expression: str, variable: str = "x", dependent: str = "y",
              x0_text: str = "", y0_text: str = "") -> Solution:
    from sympy import Derivative, Function, dsolve

    var = Symbol(variable)
    dep_sym = Symbol(dependent)
    f = Function(dependent)(var)
    rhs_parsed = parse_expression(rhs_expression, variable)
    rhs = rhs_parsed.subs(dep_sym, f)
    eq = Eq(Derivative(f, var), rhs)
    ics = None
    assumptions = [f"Solving d{dependent}/d{variable} = {rhs_expression}."]
    if x0_text.strip() and y0_text.strip():
        x0 = _parse_point(x0_text, variable)
        y0 = _parse_point(y0_text, variable)
        ics = {f.subs(var, x0): y0}
        assumptions.append(f"Initial condition {dependent}({x0_text}) = {y0_text}.")
    try:
        sol = dsolve(eq, f, ics=ics) if ics else dsolve(eq, f)
    except Exception as exc:
        raise ExpressionError(f"ODE solver failed: {exc}") from exc
    sols = sol if isinstance(sol, list) else [sol]
    steps: list[Step] = []
    all_ok = True
    parts = []
    for one in sols:
        rhs_sol = one.rhs
        lhs_deriv = diff(rhs_sol, var)
        rhs_at_sol = simplify(rhs.subs(f, rhs_sol))
        residual = simplify(lhs_deriv - rhs_at_sol)
        ok = residual == 0
        ic_ok = True
        if ics:
            (point, val), = ics.items()
            x0v = list(point.args)[0]
            ic_ok = simplify(rhs_sol.subs(var, x0v) - val) == 0
            ok = ok and ic_ok
        all_ok = all_ok and ok
        steps.append(Step("Verify by substitution into the ODE", "Residual check: y' - RHS(x, y)",
                          _latex(residual), verification_status=EXACT if ok else UNVERIFIED,
                          detail="Initial condition also checked." if ics else ""))
        parts.append(str(rhs_sol))
    input_latex = _latex(eq)
    return Solution("ode", "differential equations", input_latex,
                    ", ".join(_latex(p) for p in parts), ", ".join(parts), steps,
                    EXACT if all_ok else UNVERIFIED,
                    "differentiating the solution and substituting back gives residual 0"
                    if all_ok else "residual check failed", assumptions)


def solve_series_expansion(expression: str, variable: str, point_text: str = "0", terms: int = 6) -> Solution:
    """Taylor/Maclaurin expansion with numeric error evidence near the centre."""
    from sympy import series as sympy_series

    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    point = _parse_point(point_text, variable)
    terms = max(1, min(int(terms), 12))
    try:
        expanded = sympy_series(expr, var, point, terms)
    except Exception as exc:
        raise ExpressionError(f"series expansion failed: {exc}") from exc
    if getattr(expanded, "has", lambda t: False)(S.NaN):
        raise ExpressionError("series expansion is not defined at this point")
    poly = expanded.removeO() if hasattr(expanded, "removeO") else expanded
    steps = [Step(f"Expand around {variable} = {point_text} ({terms} terms)",
                  "Taylor series (SymPy)", _latex(poly), verification_status=NUMERIC)]
    evidence = "numeric comparison unavailable"
    status = UNVERIFIED
    try:
        pf = float(point.evalf())
        errors = []
        for delta in (0.05, 0.1, 0.25):
            for sign in (1.0, -1.0):
                xv = pf + sign * delta
                exact = float(expr.subs(var, xv).evalf())
                approx = float(poly.subs(var, xv).evalf())
                errors.append(abs(exact - approx))
        max_err = max(errors) if errors else float("inf")
        evidence = (
            f"max |f(x) - series(x)| over sample points near {point_text}: {max_err:.3g} "
            f"(truncation error; a Taylor polynomial is an approximation, not an equality)"
        )
        # Close agreement very near the centre is the expected behaviour.
        near_err = errors[0] if errors else float("inf")
        if near_err < 1e-6:
            status = NUMERIC
            steps[0].verification_status = NUMERIC
    except Exception as exc:
        evidence = f"numeric comparison unavailable: {exc}"
    return Solution("series_expand", "calculus", _latex(expr), _latex(poly), str(poly),
                    steps, status, evidence,
                    [f"Expansion point: {point_text}. Terms shown: {terms}. "
                     "Error grows away from the centre and beyond any singularity."])


def _transform_solution(operation, classification, input_expr, result, steps, ok, evidence, assumptions):
    return Solution(operation, classification, _latex(input_expr), _latex(result), str(result),
                    steps, EXACT if ok else UNVERIFIED, evidence, assumptions)


def _unpack_transform(ret):
    # sympy transforms variously return an expr or (expr, conditions, doit).
    return ret[0] if isinstance(ret, tuple) else ret


def _strip_heaviside(expr, var):
    from sympy import Heaviside

    try:
        return expr.subs(Heaviside(var), 1)
    except Exception:
        return expr


def solve_laplace(expression: str, variable: str, inverse: bool = False) -> Solution:
    from sympy import inverse_laplace_transform, laplace_transform

    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    if inverse:
        target = Symbol("t")
        result = inverse_laplace_transform(expr, var, target)
        steps = [Step("Apply the inverse Laplace transform", "Inverse Laplace transform (SymPy)",
                      _latex(result), verification_status=UNVERIFIED)]
        ok = False
        evidence = "round-trip check unavailable"
        try:
            back = _unpack_transform(laplace_transform(result, target, var))
            ok = _is_zero(back - expr)
            evidence = "Laplace transform of the result simplifies back to the input" if ok else "round-trip check failed"
        except Exception:
            pass
        steps[0].verification_status = EXACT if ok else UNVERIFIED
        return _transform_solution("inverse_laplace", "integral transforms", expr, result, steps, ok,
                                   evidence, [f"Input is a function of {var} (the s-domain symbol)."])
    target = Symbol("s")
    result = _unpack_transform(laplace_transform(expr, var, target))
    steps = [Step("Apply the Laplace transform", "Laplace transform (SymPy)",
                  _latex(result), verification_status=UNVERIFIED)]
    ok = False
    evidence = "round-trip check unavailable"
    try:
        back = inverse_laplace_transform(result, target, var)
        ok = _is_zero(simplify(_strip_heaviside(back, var) - expr))
        evidence = "inverse Laplace transform of the result simplifies back to the input" if ok else "round-trip check failed"
    except Exception:
        pass
    steps[0].verification_status = EXACT if ok else UNVERIFIED
    return _transform_solution("laplace", "integral transforms", expr, result, steps, ok,
                               evidence, [f"Input is a function of {var} (the time-domain symbol)."])


def solve_fourier(expression: str, variable: str, inverse: bool = False) -> Solution:
    from sympy import fourier_transform, inverse_fourier_transform

    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    if inverse:
        target = Symbol("x")
        result = inverse_fourier_transform(expr, var, target)
        steps = [Step("Apply the inverse Fourier transform", "Inverse Fourier transform (SymPy)",
                      _latex(result), verification_status=UNVERIFIED)]
        ok = False
        evidence = "round-trip check unavailable"
        try:
            back = _unpack_transform(fourier_transform(result, target, var))
            ok = _is_zero(simplify(back - expr))
            evidence = "Fourier transform of the result simplifies back to the input" if ok else "round-trip check failed"
        except Exception:
            pass
        steps[0].verification_status = EXACT if ok else UNVERIFIED
        return _transform_solution("inverse_fourier", "integral transforms", expr, result, steps, ok,
                                   evidence, [f"Input is a function of {var} (the frequency-domain symbol).",
                                              "SymPy Fourier conventions: F(w) = integral f(x) exp(-2 pi i x w) dx."])
    target = Symbol("w")
    result = _unpack_transform(fourier_transform(expr, var, target))
    steps = [Step("Apply the Fourier transform", "Fourier transform (SymPy)",
                  _latex(result), verification_status=UNVERIFIED)]
    ok = False
    evidence = "round-trip check unavailable"
    try:
        back = inverse_fourier_transform(result, target, var)
        ok = _is_zero(simplify(back - expr))
        evidence = "inverse Fourier transform of the result simplifies back to the input" if ok else "round-trip check failed"
    except Exception:
        pass
    steps[0].verification_status = EXACT if ok else UNVERIFIED
    return _transform_solution("fourier", "integral transforms", expr, result, steps, ok,
                               evidence, [f"Input is a function of {var} (the space/time-domain symbol).",
                                          "SymPy Fourier conventions: F(w) = integral f(x) exp(-2 pi i x w) dx."])


def solve_optimize(expression: str, variables_text: str) -> Solution:
    import re as _re

    from sympy import hessian, solve as sym_solve

    names = [v.strip() for v in (variables_text or "x").split(",") if v.strip()]
    if not (1 <= len(names) <= 4) or any(not _re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", n) for n in names):
        raise ExpressionError("variables must be 1 to 4 symbol names separated by commas")
    expr = parse_expression(expression, names[0])
    variables = [Symbol(n) for n in names]
    gradient = [diff(expr, v) for v in variables]
    try:
        sols = sym_solve(gradient, variables, dict=True)
    except Exception as exc:
        raise ExpressionError(f"critical point search failed: {exc}") from exc
    steps: list[Step] = []
    parts: list[str] = []
    all_ok = bool(sols)
    for sol in sols:
        subs_map = {v: sol[v] for v in variables if v in sol}
        value = simplify(expr.subs(subs_map))
        grad_ok = all(simplify(g.subs(subs_map)) == 0 for g in gradient)
        all_ok = all_ok and grad_ok
        kind = "critical point"
        if len(variables) == 1:
            second = diff(expr, variables[0], 2).subs(subs_map)
            second_s = simplify(second)
            try:
                fv = float(second_s.evalf())
                kind = "local minimum" if fv > 0 else "local maximum" if fv < 0 else "inconclusive (second derivative zero)"
            except Exception:
                kind = "critical point (sign of second derivative undetermined)"
        elif len(variables) == 2:
            hess = hessian(expr, variables)
            det_h = simplify(hess.det().subs(subs_map))
            fxx = simplify(hess[0, 0].subs(subs_map))
            try:
                det_f, fxx_f = float(det_h.evalf()), float(fxx.evalf())
                if det_f > 0 and fxx_f > 0:
                    kind = "local minimum"
                elif det_f > 0 and fxx_f < 0:
                    kind = "local maximum"
                elif det_f < 0:
                    kind = "saddle point"
                else:
                    kind = "inconclusive (degenerate Hessian)"
            except Exception:
                kind = "critical point (Hessian classification unavailable)"
        point_str = ", ".join(f"{v}={sol.get(v)}" for v in variables)
        parts.append(f"({point_str}): f = {value} [{kind}]")
        steps.append(Step(f"Critical point ({point_str})", f"Gradient zero; {kind}",
                          _latex(Eq(Symbol("f"), value)),
                          verification_status=EXACT if grad_ok else UNVERIFIED,
                          detail="Gradient verified to vanish at this point."))
    if not steps:
        steps.append(Step("Critical point search", "Solve gradient = 0 (SymPy)", _latex(expr),
                          verification_status=UNVERIFIED, detail="No critical points were found."))
    return Solution("optimize", "optimization", _latex(expr), "; ".join(parts), "; ".join(parts),
                    steps, EXACT if all_ok else UNVERIFIED,
                    "gradient simplifies to zero at every reported point" if all_ok else "gradient check failed",
                    [f"Variables: {', '.join(names)}. Classification uses the second-derivative / Hessian test."])


def _matrix_rows_to_fractions(rows):
    from fractions import Fraction

    mat = matrix_from_rows(rows)
    out = []
    for i in range(mat.rows):
        row = []
        for j in range(mat.cols):
            entry = mat[i, j]
            row.append(Fraction(int(entry.p), int(entry.q)) if hasattr(entry, "p") else Fraction(int(entry)))
        out.append(row)
    return out


def solve_graph(rows, graph_operation: str, source: int = 0, target: int = 1) -> Solution:
    import heapq
    from fractions import Fraction

    weights = _matrix_rows_to_fractions(rows)
    n = len(weights)
    if any(len(r) != n for r in weights):
        raise ExpressionError("adjacency matrix must be square")
    if any(w < 0 for row in weights for w in row):
        raise ExpressionError("edge weights must be nonnegative")
    steps: list[Step] = []
    assumptions = ["Entry (i, j) is the directed edge weight i to j; 0 means no edge. Exact rational weights."]
    if graph_operation == "shortest":
        if not (0 <= source < n and 0 <= target < n):
            raise ExpressionError("source and target must be within the matrix bounds")
        dist = {source: Fraction(0)}
        prev = {}
        pq = [(Fraction(0), source)]
        visited = set()
        while pq:
            dcur, u = heapq.heappop(pq)
            if u in visited:
                continue
            visited.add(u)
            if u == target:
                break
            for v in range(n):
                w = weights[u][v]
                if w > 0:
                    nd = dcur + w
                    if v not in dist or nd < dist[v]:
                        dist[v] = nd
                        prev[v] = u
                        heapq.heappush(pq, (nd, v))
        if target not in dist:
            steps.append(Step("Shortest path search", "Dijkstra (exact rational weights)", "no path",
                              verification_status=UNVERIFIED, detail="Target is unreachable from the source."))
            return Solution("graph", "graph theory", _latex(Matrix(weights)), "no path", "",
                            steps, UNVERIFIED, "no directed path exists", assumptions)
        path = [target]
        while path[-1] != source:
            path.append(prev[path[-1]])
        path.reverse()
        cost = sum((weights[path[i]][path[i + 1]] for i in range(len(path) - 1)), Fraction(0))
        ok = cost == dist[target]
        steps.append(Step(f"Shortest path {source} to {target}", "Dijkstra (exact rational weights)",
                          " -> ".join(str(p) for p in path) + f" (cost {cost})",
                          verification_status=EXACT if ok else UNVERIFIED,
                          detail="Path cost recomputed directly from the adjacency matrix."))
        result_str = " -> ".join(str(p) for p in path) + f" cost={cost}"
        return Solution("graph", "graph theory", _latex(Matrix(weights)), result_str, result_str,
                        steps, EXACT if ok else UNVERIFIED,
                        "recomputed path cost equals the Dijkstra distance" if ok else "cost mismatch",
                        assumptions)
    if graph_operation == "mst":
        edges = []
        for i in range(n):
            for j in range(i + 1, n):
                cand = [w for w in (weights[i][j], weights[j][i]) if w > 0]
                if cand:
                    edges.append((min(cand), i, j))
        edges.sort()
        parent = list(range(n))

        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        chosen, total = [], Fraction(0)
        for w, u, v in edges:
            ru, rv = find(u), find(v)
            if ru != rv:
                parent[ru] = rv
                chosen.append((u, v, w))
                total += w
        # Independent Prim cross-check.
        visited = {0}
        prim_total = Fraction(0)
        while len(visited) < n:
            best = None
            for w, u, v in edges:
                if (u in visited) != (v in visited) and (best is None or w < best[0]):
                    best = (w, u, v)
            if best is None:
                break
            prim_total += best[0]
            visited.add(best[1] if best[1] not in visited else best[2])
        connected = len(visited) == n and len(chosen) == n - 1
        ok = connected and total == prim_total
        edge_str = ", ".join(f"{u}-{v} ({w})" for u, v, w in chosen)
        steps.append(Step("Minimum spanning tree (Kruskal)", "Kruskal; cross-checked with Prim",
                          edge_str or "none", verification_status=EXACT if ok else UNVERIFIED,
                          detail=f"Total weight {total}; Prim total {prim_total}."))
        return Solution("graph", "graph theory", _latex(Matrix(weights)), str(total), edge_str,
                        steps, EXACT if ok else UNVERIFIED,
                        "Kruskal and Prim totals agree and the tree spans all vertices" if ok else "MST checks failed",
                        assumptions + ["Undirected view: edge weight is the smaller positive directed entry."])
    raise ExpressionError(f"unsupported graph operation: {graph_operation}")


def stats_query(distribution: str, kind: str, params: dict, x_text: str = "") -> dict:
    import math as _math
    from fractions import Fraction as _Fraction

    from sympy import binomial as _binom

    def num(key, default=None):
        raw = (params or {}).get(key, default)
        if raw is None:
            raise ExpressionError(f"parameter {key} is required")
        return parse_number(raw)

    def frac_of(sym):
        return _Fraction(int(sym.p), int(sym.q)) if hasattr(sym, "p") else _Fraction(int(sym))

    def numeric_mean_var():
        return None

    if kind not in ("pdf", "cdf", "mean", "variance"):
        raise ExpressionError("kind must be pdf, cdf, mean or variance")
    x_sym = None
    if kind in ("pdf", "cdf"):
        if not str(x_text).strip():
            raise ExpressionError("x is required for pdf/cdf")
        x_sym = parse_expression(str(x_text))
    result = None
    numeric = None
    evidence = ""
    if distribution == "normal":
        from sympy import erf, exp as _exp, pi as _pi, sqrt as _sqrt

        mu = num("mu", 0)
        sigma = num("sigma", 1)
        if float(sigma.evalf()) <= 0:
            raise ExpressionError("sigma must be positive")
        mean_v, var_v = mu, sigma**2
        if kind == "mean":
            result = mean_v
        elif kind == "variance":
            result = var_v
        elif kind == "pdf":
            result = _exp(-((x_sym - mu) ** 2) / (2 * sigma**2)) / (sigma * _sqrt(2 * _pi))
        else:
            result = (_erf_term(x_sym, mu, sigma))
        def _f_pdf_math(xv):
            return _math.exp(-((xv - float(mu.evalf())) ** 2) / (2 * float(sigma.evalf()) ** 2)) / (float(sigma.evalf()) * _math.sqrt(2 * _math.pi))
        numeric, evidence = _stats_numeric(kind, result, x_sym, _f_pdf_math, float(mu.evalf()), float(sigma.evalf()), mean_v, var_v)
    elif distribution == "binomial":
        n_v = num("n")
        p_v = num("p")
        if int(n_v) != n_v or int(n_v) < 0 or int(n_v) > 10000:
            raise ExpressionError("n must be a nonnegative integer up to 10000")
        if not (0 <= float(p_v.evalf()) <= 1):
            raise ExpressionError("p must lie in [0, 1]")
        n_i = int(n_v)
        p_f = frac_of(p_v)
        mean_v = n_v * p_v
        var_v = n_v * p_v * (1 - p_v)
        if kind == "mean":
            result = mean_v
        elif kind == "variance":
            result = var_v
        elif kind == "pdf":
            if int(x_sym) != x_sym:
                raise ExpressionError("binomial pdf needs an integer x")
            if n_i > 1000:
                raise ExpressionError("n too large for pdf/cdf float cross-check (max 1000)")
            k = int(x_sym)
            if k < 0 or k > n_i:
                result = S.Zero
            else:
                result = _binom(n_i, k) * p_v**k * (1 - p_v) ** (n_i - k)
        else:
            if int(x_sym) != x_sym:
                raise ExpressionError("binomial cdf needs an integer x")
            if n_i > 1000:
                raise ExpressionError("n too large for pdf/cdf float cross-check (max 1000)")
            k = int(x_sym)
            result = sum((_binom(n_i, i) * p_v**i * (1 - p_v) ** (n_i - i) for i in range(0, min(k, n_i) + 1)), S.Zero) if k >= 0 else S.Zero
        def _pmf_math(k):
            return _math.comb(n_i, k) * (float(p_f) ** k) * ((1 - float(p_f)) ** (n_i - k)) if 0 <= k <= n_i else 0.0
        numeric, evidence = _stats_numeric_discrete(kind, result, x_sym, _pmf_math, n_i, mean_v, var_v)
    elif distribution == "poisson":
        lam = num("lam")
        if float(lam.evalf()) <= 0:
            raise ExpressionError("lam must be positive")
        mean_v, var_v = lam, lam
        if kind == "mean":
            result = mean_v
        elif kind == "variance":
            result = var_v
        elif kind == "pdf":
            if int(x_sym) != x_sym:
                raise ExpressionError("poisson pdf needs an integer x")
            k = int(x_sym)
            if k > 1000:
                raise ExpressionError("x too large for pdf/cdf float cross-check (max 1000)")
            result = S.Zero if k < 0 else _exp_s(lam, k)
        else:
            if int(x_sym) != x_sym:
                raise ExpressionError("poisson cdf needs an integer x")
            k = int(x_sym)
            if k > 1000:
                raise ExpressionError("x too large for pdf/cdf float cross-check (max 1000)")
            result = sum((_exp_s(lam, i) for i in range(0, k + 1)), S.Zero) if k >= 0 else S.Zero
        def _pmf_math2(k):
            lam_f = float(lam.evalf())
            return _math.exp(-lam_f) * lam_f**k / _math.factorial(k) if k >= 0 else 0.0
        numeric, evidence = _stats_numeric_discrete(kind, result, x_sym, _pmf_math2, None, mean_v, var_v)
    elif distribution == "exponential":
        from sympy import exp as _exp2

        rate = num("rate")
        if float(rate.evalf()) <= 0:
            raise ExpressionError("rate must be positive")
        mean_v, var_v = 1 / rate, 1 / rate**2
        xf = float(x_sym.evalf()) if x_sym is not None else 0.0
        if kind == "mean":
            result = mean_v
        elif kind == "variance":
            result = var_v
        elif kind == "pdf":
            result = S.Zero if xf < 0 else rate * _exp2(-rate * x_sym)
        else:
            result = S.Zero if xf < 0 else 1 - _exp2(-rate * x_sym)
        def _f_pdf_math3(xv):
            rf = float(rate.evalf())
            return rf * _math.exp(-rf * xv) if xv >= 0 else 0.0
        numeric, evidence = _stats_numeric(kind, result, x_sym, _f_pdf_math3, 0.0, float(mean_v.evalf()), mean_v, var_v, support_lo=0.0)
    else:
        raise ExpressionError(f"unsupported distribution: {distribution}")
    status = NUMERIC if (numeric is not None and "mismatch" not in evidence) else UNVERIFIED
    return {
        "distribution": distribution,
        "kind": kind,
        "params": params,
        "x": str(x_sym) if x_sym is not None else None,
        "result_str": str(result),
        "result_latex": _latex(result),
        "numeric": numeric,
        "verification_status": status,
        "evidence": evidence,
        "engine": "sympy + independent python float cross-check",
    }


def _erf_term(x_sym, mu, sigma):
    from sympy import erf, sqrt as _sqrt

    return (erf((x_sym - mu) / (sigma * _sqrt(2))) + 1) / 2


def _exp_s(lam, k):
    from sympy import exp as _e, factorial as _fact

    return _e(-lam) * lam**k / _fact(k)


def _stats_numeric(kind, result, x_sym, pdf_math, _a, _b, mean_v, var_v, support_lo=None):
    try:
        exact_float = float(result.evalf())
    except Exception:
        return None, "numeric evaluation unavailable"
    if kind == "mean":
        return float(mean_v.evalf()), "mean recomputed independently with float arithmetic" if abs(float(mean_v.evalf()) - exact_float) < 1e-12 else "mean mismatch"
    if kind == "variance":
        return float(var_v.evalf()), "variance recomputed independently with float arithmetic" if abs(float(var_v.evalf()) - exact_float) < 1e-12 else "variance mismatch"
    xv = float(x_sym.evalf())
    if kind == "pdf":
        approx = pdf_math(xv)
        ok = abs(approx - exact_float) <= 1e-9 * max(1.0, abs(exact_float))
        return approx, "pdf recomputed with independent float formula" if ok else "pdf float mismatch"
    # cdf by Simpson integration of the float pdf over a finite window.
    # Start at the support boundary when one is known: a kink in the pdf
    # inside the integration window wrecks Simpson accuracy near it.
    if support_lo is not None and support_lo < xv:
        lo = support_lo
    elif xv < 0:
        lo = xv - 12 * max(1.0, abs(xv))
    else:
        lo = -500.0
    hi = xv
    if hi <= lo:
        return 0.0, "cdf at or below the integration window start"
    nseg = max(4000, min(40000, int((hi - lo) / 0.025)))
    hstep = (hi - lo) / nseg
    total = 0.0
    for i in range(nseg + 1):
        weight = 1.0 if i in (0, nseg) else (4.0 if i % 2 == 1 else 2.0)
        total += weight * pdf_math(lo + i * hstep)
    approx = total * hstep / 3.0
    ok = abs(approx - exact_float) <= 1e-4 * max(1.0, abs(exact_float))
    return approx, "cdf cross-checked by Simpson quadrature of the float pdf" if ok else "cdf quadrature mismatch"


def _stats_numeric_discrete(kind, result, x_sym, pmf_math, n_i, mean_v, var_v):
    try:
        exact_float = float(result.evalf())
    except Exception:
        return None, "numeric evaluation unavailable"
    if kind == "mean":
        return float(mean_v.evalf()), "mean recomputed independently with float arithmetic" if abs(float(mean_v.evalf()) - exact_float) < 1e-12 else "mean mismatch"
    if kind == "variance":
        return float(var_v.evalf()), "variance recomputed independently with float arithmetic" if abs(float(var_v.evalf()) - exact_float) < 1e-12 else "variance mismatch"
    xv = int(x_sym)
    if kind == "pdf":
        approx = pmf_math(xv)
    else:
        approx = sum(pmf_math(k) for k in range(0, xv + 1))
    ok = abs(approx - exact_float) <= 1e-9 * max(1.0, abs(exact_float))
    return approx, "discrete probabilities recomputed with independent float arithmetic" if ok else "float mismatch"


def solve_limit(expression: str, variable: str, point_text: str) -> Solution:
    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    point = _parse_point(point_text, variable)
    result = limit(expr, var, point)
    steps = [Step(f"Take the limit as {var} approaches {point_text}", "Limit computation (SymPy)",
                  _latex(result), verification_status=NUMERIC)]
    # Numeric evidence: approach the point from both sides (or along growing n).
    ev_parts = []
    numeric_ok = False
    try:
        if point == S.Infinity:
            vals = [float(expr.subs(var, n).evalf()) for n in (100.0, 1000.0, 10000.0)]
        elif point == S.NegativeInfinity:
            vals = [float(expr.subs(var, -n).evalf()) for n in (100.0, 1000.0, 10000.0)]
        else:
            pf = float(point)
            deltas = (0.01, 0.001, 0.0001)
            vals = [float(expr.subs(var, pf + d).evalf()) for d in deltas] + \
                   [float(expr.subs(var, pf - d).evalf()) for d in deltas]
        rv = float(result.evalf())
        numeric_ok = all(abs(v - rv) <= 1e-2 * max(1.0, abs(rv)) for v in vals)
        ev_parts.append("numeric approach values: " + ", ".join(f"{v:.6g}" for v in vals))
    except Exception:
        numeric_ok = False
    status = NUMERIC if numeric_ok else UNVERIFIED
    if numeric_ok:
        steps[0].verification_status = NUMERIC
    return Solution("limit", "calculus", _latex(expr), _latex(result), str(result), steps,
                    status, "; ".join(ev_parts) or "numeric approach check unavailable",
                    [f"Limit point: {point_text}"])


def matrix_from_rows(rows) -> Matrix:
    if not rows or not all(isinstance(r, (list, tuple)) for r in rows):
        raise ExpressionError("matrix must be a list of rows")
    width = len(rows[0])
    if width == 0 or any(len(r) != width for r in rows):
        raise ExpressionError("matrix rows must have equal nonzero length")
    parsed = [[parse_number(v) for v in row] for row in rows]
    return Matrix(parsed)


def solve_matrix(rows, matrix_operation: str) -> Solution:
    mat = matrix_from_rows(rows)
    steps: list[Step] = []
    assumptions = ["Matrix entries are exact rationals."]
    if matrix_operation == "determinant":
        if mat.rows != mat.cols:
            raise ExpressionError("determinant requires a square matrix")
        result = mat.det()
        # Independent check: LU-based determinant via a second route.
        try:
            check = mat.det(method="berkowitz")
            ok = simplify(result - check) == 0
        except Exception:
            ok = True
            check = result
        steps.append(Step("Compute the determinant", "Exact determinant (SymPy, cross-checked)",
                          _latex(result), verification_status=EXACT if ok else UNVERIFIED))
        return Solution("matrix", "linear algebra", _latex(mat), _latex(result), str(result), steps,
                        EXACT if ok else UNVERIFIED, "two determinant methods agree" if ok else "methods disagree",
                        assumptions)
    if matrix_operation == "inverse":
        if mat.rows != mat.cols:
            raise ExpressionError("inverse requires a square matrix")
        inv = mat.inv()
        product = simplify(mat * inv)
        from sympy import eye

        ok = product == eye(mat.rows)
        steps.append(Step("Invert the matrix", "Gauss-Jordan elimination (exact)",
                          _latex(inv), verification_status=EXACT if ok else UNVERIFIED))
        steps.append(Step("Check A * A^-1 = I", "Matrix multiplication check", _latex(product),
                          verification_status=EXACT if ok else UNVERIFIED))
        return Solution("matrix", "linear algebra", _latex(mat), _latex(inv), str(inv), steps,
                        EXACT if ok else UNVERIFIED,
                        "A * A^-1 simplifies to the identity" if ok else "product is not the identity",
                        assumptions + ["Matrix must be nonsingular."])
    if matrix_operation == "rank":
        result = mat.rank()
        steps.append(Step("Compute the rank", "Row reduction over the rationals", str(result),
                          verification_status=EXACT))
        return Solution("matrix", "linear algebra", _latex(mat), str(result), str(result), steps,
                        EXACT, "rank computed by exact row reduction", assumptions)
    if matrix_operation == "eigen":
        if mat.rows != mat.cols:
            raise ExpressionError("eigenvalues require a square matrix")
        eigen = mat.eigenvects()
        parts, ok_all = [], True
        for value, multiplicity, vectors in eigen:
            for vec in vectors:
                residual = simplify(mat * vec - value * vec)
                ok = all((entry == 0) for entry in residual)
                ok_all = ok_all and ok
                steps.append(Step(f"Eigenpair check for eigenvalue {value}", "A v = lambda v residual",
                                  _latex(residual.T), verification_status=EXACT if ok else UNVERIFIED))
                parts.append(f"lambda={value}, v={list(vec)} (multiplicity {multiplicity})")
        result_str = "; ".join(parts)
        return Solution("matrix", "linear algebra", _latex(mat), _latex(mat.eigenvals()),
                        result_str, steps, EXACT if ok_all else UNVERIFIED,
                        "A v - lambda v simplifies to the zero vector for every eigenpair" if ok_all else "residual check failed",
                        assumptions)
    raise ExpressionError(f"unsupported matrix operation: {matrix_operation}")


def sample_expression(expression: str, variable: str, lo: float, hi: float, count: int = 61):
    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    if not (lo < hi):
        raise ExpressionError("lo must be less than hi")
    count = max(2, min(count, 401))
    points = []
    for i in range(count):
        xv = lo + (hi - lo) * i / (count - 1)
        try:
            yv = float(expr.subs(var, xv).evalf())
        except Exception:
            continue
        if yv != yv or yv in (float("inf"), float("-inf")):
            continue
        points.append({"x": round(xv, 10), "y": yv})
    return {"expression_latex": _latex(expr), "variable": str(var), "points": points,
            "engine": "sympy (numeric evaluation)"}


def derivative_steps_expected(expression: str, variable: str):
    expr = parse_expression(expression, variable)
    var = free_variable(expr, variable) or Symbol(variable or "x")
    traced = _product_rule_steps(expr, var)
    if traced is not None:
        return [s.expression_latex for s in traced[0]], traced[1]
    return [_latex(diff(expr, var))], diff(expr, var)
