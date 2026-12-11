"""Safe parsing of user-supplied mathematical expressions into SymPy objects.

User input is validated with Python's ``ast`` module against an allowlist
before SymPy's parser sees it. Attribute access, subscripts, imports,
assignments and dunder names are rejected. Only allowlisted function names,
numeric constants, operators and single symbols may appear.
"""
from __future__ import annotations

import ast
import re
import string

from sympy import (
    Abs,
    E,
    I,
    Integer,
    Rational,
    Symbol,
    cos,
    exp,
    log,
    sin,
    sqrt,
    tan,
)
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

ALLOWED_FUNCS = {
    "sin": sin,
    "cos": cos,
    "tan": tan,
    "exp": exp,
    "log": log,
    "ln": log,
    "sqrt": sqrt,
    "Abs": Abs,
    "abs": Abs,
}

CONSTANTS = {"pi": "pi", "e": "E", "i": "I", "oo": "oo", "inf": "oo"}

_TRANSFORMS = standard_transformations + (convert_xor, implicit_multiplication_application)


class ExpressionError(ValueError):
    """Raised when user input is not a safe, parseable expression."""


def _validate(node: ast.AST) -> None:
    if isinstance(node, ast.Expression):
        _validate(node.body)
    elif isinstance(node, ast.BinOp):
        if not isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.Mod)):
            raise ExpressionError("operator not allowed")
        _validate(node.left)
        _validate(node.right)
    elif isinstance(node, ast.UnaryOp):
        if not isinstance(node.op, (ast.UAdd, ast.USub)):
            raise ExpressionError("unary operator not allowed")
        _validate(node.operand)
    elif isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name) or node.func.id not in ALLOWED_FUNCS:
            raise ExpressionError("function not allowed")
        if node.keywords or not (1 <= len(node.args) <= 2):
            raise ExpressionError("function arity not allowed")
        for arg in node.args:
            _validate(arg)
    elif isinstance(node, ast.Name):
        if node.id.startswith("_") or "__" in node.id:
            raise ExpressionError("name not allowed")
        # Multi-letter names other than functions/constants are rejected so
        # that input like "import os" cannot smuggle identifiers through.
        if len(node.id) > 1 and node.id not in CONSTANTS and node.id not in ALLOWED_FUNCS:
            if node.id not in ("lambda_",):
                raise ExpressionError(f"unknown name: {node.id}")
    elif isinstance(node, ast.Constant):
        if not isinstance(node.value, (int, float)):
            raise ExpressionError("only numeric constants are allowed")
        if isinstance(node.value, float) and node.value != node.value:
            raise ExpressionError("nan is not allowed")
    else:
        raise ExpressionError(f"syntax element not allowed: {type(node).__name__}")


def normalize_input(text: str) -> str:
    """Map common math notation to Python/SymPy syntax.

    Handles caret powers, unicode minus, and a leading integral sign form
    such as ``integral(x*exp(x), x)`` is intentionally not supported; callers
    select the operation separately.
    """
    if not isinstance(text, str) or not text.strip():
        raise ExpressionError("expression is empty")
    text = text.strip()
    if len(text) > 2000:
        raise ExpressionError("expression is too long")
    # Strip a surrounding $...$ pair if the user pasted LaTeX delimiters.
    if text.startswith("$") and text.endswith("$") and len(text) > 2:
        text = text[1:-1].strip()
    text = text.replace("\u2212", "-").replace("\u00d7", "*").replace("^", "**")
    # LaTeX command spellings for a few common functions.
    repl = {
        r"\sin": "sin",
        r"\cos": "cos",
        r"\tan": "tan",
        r"\exp": "exp",
        r"\log": "log",
        r"\ln": "ln",
        r"\sqrt": "sqrt",
        r"\pi": "pi",
        r"\infty": "oo",
        r"\ " : "",
        r"\,": "",
        r"\left": "",
        r"\right": "",
        r"\cdot": "*",
    }
    for src, dst in repl.items():
        text = text.replace(src, dst)
    if "\\" in text:
        raise ExpressionError("unsupported LaTeX command in expression")
    if ";" in text:
        raise ExpressionError("expected a single expression")
    # Expand implicit multiplication: 2x -> 2*x, 2(x+1) -> 2*(x+1),
    # (x+1)(x+2) -> (x+1)*(x+2), x(x+1) -> x*(x+1).
    text = re.sub(r"(\d)([A-Za-z])", r"\1*\2", text)
    text = re.sub(r"(\d)\(", r"\1*(", text)
    text = re.sub(r"\)\(", ")*(", text)
    text = re.sub(r"\)([A-Za-z])", r")*\1", text)
    text = re.sub(r"\b([A-Za-z])\(", r"\1*(", text)
    return text


def symbol_for(name: str) -> Symbol:
    return Symbol(name)


def local_dict(variable: str | None = None) -> dict:
    d: dict = {}
    for ch in string.ascii_lowercase + string.ascii_uppercase:
        d[ch] = Symbol(ch)
    d["lambda_"] = Symbol("lambda")
    from sympy import pi, oo

    d["pi"] = pi
    d["oo"] = oo
    d["E"] = E
    d["I"] = I
    d.update(ALLOWED_FUNCS)
    if variable:
        d[variable] = Symbol(variable)
    return d


def parse_expression(text: str, variable: str | None = None):
    """Parse a safe math expression string into a SymPy expression."""
    normalized = normalize_input(text)
    try:
        tree = ast.parse(normalized, mode="eval")
    except SyntaxError as exc:
        raise ExpressionError(f"could not parse expression: {exc.msg}") from exc
    _validate(tree)
    from sympy import Float, Integer, Rational

    safe_globals = {
        "__builtins__": {},
        "Integer": Integer,
        "Rational": Rational,
        "Float": Float,
        "Symbol": Symbol,
    }
    safe_globals.update(ALLOWED_FUNCS)
    try:
        result = parse_expr(
            normalized,
            local_dict=local_dict(variable),
            global_dict=safe_globals,
            transformations=_TRANSFORMS,
            evaluate=True,
        )
    except Exception as exc:  # SymPy parser errors carry varied types.
        raise ExpressionError(f"could not parse expression: {exc}") from exc
    return result


def parse_number(text) -> Rational | Integer:
    """Parse an int, float-as-string, or fraction string into exact SymPy."""
    if isinstance(text, bool):
        raise ExpressionError("boolean is not a number")
    if isinstance(text, int):
        return Integer(text)
    s = str(text).strip()
    if "/" in s:
        num, _, den = s.partition("/")
        return Rational(int(num.strip()), int(den.strip()))
    if re.fullmatch(r"-?\d+", s):
        return Integer(int(s))
    if re.fullmatch(r"-?\d+\.\d+", s):
        return Rational(s)
    raise ExpressionError(f"not an exact number: {text!r}")


def free_variable(expr, preferred: str | None = None):
    syms = sorted(expr.free_symbols, key=lambda s: s.name)
    if preferred:
        want = Symbol(preferred)
        if want in syms:
            return want
    return syms[0] if syms else None
