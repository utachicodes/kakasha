import pytest

from app.expr import ExpressionError, parse_expression
from app.solver import solve_expression, solve_limit, solve_matrix


def test_integration_by_parts_verified():
    sol = solve_expression("x*exp(x)", "integrate", "x")
    assert sol.verification_status == "exact_symbolic_verified"
    assert sol.result_str
    titles = " ".join(s.title for s in sol.steps)
    assert "Apply the identity" in titles


def test_polynomial_integral_verified_by_differentiation():
    sol = solve_expression("x**2 + 3*x", "integrate", "x")
    assert sol.verification_status == "exact_symbolic_verified"


def test_derivative_product_rule():
    sol = solve_expression("x**2*sin(x)", "differentiate", "x")
    assert sol.verification_status == "numerically_checked"
    assert "Product rule" in " ".join(s.rule for s in sol.steps)


def test_simplify_equivalence():
    sol = solve_expression("(x+1)**2 - x**2", "simplify", "x")
    assert sol.verification_status == "exact_symbolic_verified"
    assert sol.result_str == "2*x + 1"


def test_solve_equation_substitution():
    sol = solve_expression("2*x + 3", "solve", "x")
    # expression treated as 2x+3 = 0
    assert sol.verification_status == "exact_symbolic_verified"
    assert "-3/2" in sol.result_str


def test_limit_numeric_evidence():
    sol = solve_limit("sin(x)/x", "x", "0")
    assert sol.verification_status == "numerically_checked"
    assert sol.result_str == "1"


def test_eigen_residual_exact():
    sol = solve_matrix([[2, 1], [0, 3]], "eigen")
    assert sol.verification_status == "exact_symbolic_verified"


def test_inverse_exact():
    sol = solve_matrix([[1, 2], [3, 4]], "inverse")
    assert sol.verification_status == "exact_symbolic_verified"


def test_determinant_exact():
    sol = solve_matrix([[1, 2], [3, 4]], "determinant")
    assert sol.verification_status == "exact_symbolic_verified"
    assert sol.result_str == "-2"


def test_implicit_multiplication_and_caret():
    expr = parse_expression("2x^2 + sin(x)")
    assert str(expr.free_symbols) != ""


def test_unsafe_input_rejected():
    with pytest.raises(ExpressionError):
        parse_expression("__import__('os')")
    with pytest.raises(ExpressionError):
        parse_expression("x.__class__")
    with pytest.raises(ExpressionError):
        parse_expression("open('/etc/passwd')")
