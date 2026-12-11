import shutil

import pytest

from app.engines import gap_available, pari_available, pari_op
from app.expr import ExpressionError, parse_expression
from app.latex import convert_latex
from app.solver import (
    solve_definite_integral,
    solve_expression,
    solve_ode,
    solve_series_expansion,
    solve_summation,
)


def test_latex_fraction_and_root():
    assert convert_latex(r"\frac{x^2+1}{x-1}").expression == "((x**2+1)/(x-1))"
    assert convert_latex(r"\sqrt{x+1}").expression == "sqrt(x+1)"
    assert convert_latex(r"\sqrt[3]{8}").expression == "((8)**(1/(3)))"


def test_latex_integral_bounds():
    conv = convert_latex(r"\int_{0}^{1} x^2 \,dx")
    assert conv.kind == "integral"
    assert (conv.lower, conv.upper, conv.variable) == ("0", "1", "x")
    assert conv.expression == "x**2"


def test_latex_summation_and_limit():
    conv = convert_latex(r"\sum_{k=1}^{n} k")
    assert conv.kind == "summation"
    assert conv.index_variable == "k"
    conv = convert_latex(r"\lim_{x \to 0} \frac{\sin(x)}{x}")
    assert conv.kind == "limit"
    assert conv.lower == "0"


def test_latex_derivative_operator():
    conv = convert_latex(r"\frac{d}{dx}\left(x^{2}\right)")
    assert conv.kind == "derivative"
    assert conv.extra["order"] == 1
    conv2 = convert_latex(r"\frac{d^2}{dx^2}\left(x^{3}\right)")
    assert conv2.kind == "derivative"
    assert conv2.extra["order"] == 2


def test_latex_greek_and_subscript():
    conv = convert_latex(r"x_{1} + \theta^2 + \pi")
    assert conv.expression == "x1 + theta**2 + pi"


def test_latex_unsupported_command_errors_clearly():
    with pytest.raises(ExpressionError):
        convert_latex(r"\varphi(x)")


def test_definite_integral_numeric_verification():
    sol = solve_definite_integral("x**2", "x", "0", "1")
    assert sol.result_str == "1/3"
    assert sol.verification_status == "numerically_checked"


def test_summation_finite_exact():
    sol = solve_summation("k", "k", "1", "10")
    assert sol.result_str == "55"
    assert sol.verification_status == "exact_symbolic_verified"


def test_ode_verified_by_substitution():
    sol = solve_ode("2*x*y", "x", "y")
    assert sol.verification_status == "exact_symbolic_verified"
    sol_ic = solve_ode("3*x**2", "x", "y", "0", "5")
    assert sol_ic.verification_status == "exact_symbolic_verified"
    assert "x**3 + 5" in sol_ic.result_str


def test_second_derivative():
    sol = solve_expression("x**3", "differentiate2", "x")
    assert sol.result_str == "6*x"
    assert sol.verification_status == "numerically_checked"


def test_equation_with_equals_sign():
    sol = solve_expression("2*x+3=7", "solve", "x")
    assert sol.verification_status == "exact_symbolic_verified"
    assert "2" in sol.result_str


def test_unicode_symbols_parse():
    assert str(parse_expression("x²+1")) == "x**2 + 1"
    assert str(parse_expression("5!")) == "120"
    assert "theta" in str(parse_expression("2θ"))
    assert "Abs" in str(parse_expression("|x-1|"))


@pytest.mark.skipif(not pari_available(), reason="gp not installed")
def test_pari_factorint_verified_against_python():
    out = pari_op("factorint", {"n": 360})
    assert out["verification_status"] == "exact_symbolic_verified"
    assert out["factors"] == [
        {"prime": 2, "exponent": 3},
        {"prime": 3, "exponent": 2},
        {"prime": 5, "exponent": 1},
    ]


@pytest.mark.skipif(not pari_available(), reason="gp not installed")
def test_pari_poldisc_agrees_with_sympy():
    out = pari_op("poldisc", {"coeffs": [1, 0, -5, 4]})
    assert out["verification_status"] == "exact_symbolic_verified"
    assert out["result"] == 68


@pytest.mark.skipif(not gap_available(), reason="gap not installed")
def test_gap_group_order_cross_checked():
    from app.engines import gap_op

    out = gap_op("group_info", {"kind": "symmetric", "n": 5})
    assert out["available"] is True
    assert out["order"] == 120
    assert out["verification_status"] == "exact_symbolic_verified"


def test_series_expansion_maclaurin_sin():
    sol = solve_series_expansion("sin(x)", "x", "0", 6)
    assert sol.verification_status == "numerically_checked"
    assert "- x**3/6 + x" in sol.result_str
    assert "x**5/120" in sol.result_str


def test_series_expansion_exp_terms():
    sol = solve_series_expansion("exp(x)", "x", "0", 4)
    assert "x**3/6" in sol.result_str


def test_daily_challenge_deterministic():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)
    first = client.get("/api/daily-challenge").json()
    second = client.get("/api/daily-challenge").json()
    assert len(first["questions"]) == 3
    assert [q["prompt_text"] for q in first["questions"]] == [q["prompt_text"] for q in second["questions"]]
    for q in first["questions"]:
        assert "_correct_choice" not in q
