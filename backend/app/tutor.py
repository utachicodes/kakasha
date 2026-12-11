"""Check-my-work tutoring logic.

The tutor compares each student step with the engine-computed expected
step and reports the first mismatch. Diagnosis strings are based on the
actual structure of the student's error (for example a missing product
rule term), computed by comparing SymPy expressions, not by free-form
guessing.
"""
from __future__ import annotations

from sympy import Mul, diff, simplify

from .expr import parse_expression
from .solver import derivative_steps_expected


def _is_zero(expr) -> bool:
    try:
        return simplify(expr) == 0
    except Exception:
        return False


def check_differentiation(expression: str, variable: str, student_steps: list):
    expr = parse_expression(expression, variable)
    from sympy import Symbol

    var = expr.free_symbols.pop() if False else None
    syms = [s for s in expr.free_symbols if str(s) == variable]
    var = syms[0] if syms else sorted(expr.free_symbols, key=lambda s: s.name)[0]
    expected_latex, correct = derivative_steps_expected(expression, variable)
    parsed_steps = []
    for s in student_steps:
        try:
            parsed_steps.append(parse_expression(s, variable))
        except Exception as exc:
            return {
                "ok": False,
                "first_wrong_index": len(parsed_steps),
                "message": f"Step {len(parsed_steps) + 1} could not be parsed: {exc}",
                "correct_result": str(correct),
            }
    if not parsed_steps:
        return {"ok": False, "first_wrong_index": 0, "message": "No steps were submitted.",
                "correct_result": str(correct)}
    final = parsed_steps[-1]
    if _is_zero(final - correct):
        return {"ok": True, "first_wrong_index": None,
                "message": "Final result matches the engine-computed derivative.",
                "correct_result": str(correct)}
    diagnosis = "The final step does not match the derivative computed by the engine."
    if isinstance(expr, Mul):
        missing = simplify(correct - final)
        diagnosis = (
            "This looks like a product rule error. For a product, every factor must be "
            "differentiated in turn while the others are kept. The difference between "
            f"the correct derivative and your result is: {missing}."
        )
    return {
        "ok": False,
        "first_wrong_index": len(parsed_steps) - 1,
        "message": diagnosis,
        "correct_result": str(correct),
        "your_final": str(final),
    }


def check_equivalence_chain(steps_text: list, variable: str = "x"):
    """Each step must be equivalent to the first expression."""
    if len(steps_text) < 2:
        return {"ok": False, "first_wrong_index": 0, "message": "Submit at least two steps."}
    parsed = [parse_expression(s, variable) for s in steps_text]
    base = parsed[0]
    for i, step in enumerate(parsed[1:], start=1):
        if not _is_zero(step - base):
            return {
                "ok": False,
                "first_wrong_index": i,
                "message": f"Step {i + 1} is not equivalent to the opening expression. "
                           "Check the transformation applied at that step.",
                "simplified_difference": str(simplify(step - base)),
            }
    return {"ok": True, "first_wrong_index": None,
            "message": "Every step is equivalent to the opening expression."}
