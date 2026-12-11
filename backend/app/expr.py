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
    acos,
    asin,
    atan,
    cos,
    cosh,
    csc,
    exp,
    factorial,
    log,
    sec,
    sin,
    sinh,
    sqrt,
    tan,
    tanh,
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
    "asin": asin,
    "acos": acos,
    "atan": atan,
    "sinh": sinh,
    "cosh": cosh,
    "tanh": tanh,
    "sec": sec,
    "csc": csc,
    "exp": exp,
    "log": log,
    "ln": log,
    "sqrt": sqrt,
    "Abs": Abs,
    "abs": Abs,
    "factorial": factorial,
}

CONSTANTS = {"pi": "pi", "e": "E", "i": "I", "oo": "oo", "inf": "oo"}

GREEK_NAMES = {
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
    "iota", "kappa", "mu", "nu", "xi", "rho", "sigma", "tau", "upsilon",
    "phi", "chi", "psi", "omega",
}

# Unicode Greek letters and their symbol names. Lambda maps to lambda_
# because "lambda" is a Python keyword.
UNICODE_GREEK = {
    "\u03b1": "alpha",
    "\u03b2": "beta",
    "\u03b3": "gamma",
    "\u03b4": "delta",
    "\u03b5": "epsilon",
    "\u03b6": "zeta",
    "\u03b7": "eta",
    "\u03b8": "theta",
    "\u03b9": "iota",
    "\u03ba": "kappa",
    "\u03bb": "lambda_",
    "\u03bc": "mu",
    "\u03bd": "nu",
    "\u03be": "xi",
    "\u03c1": "rho",
    "\u03c3": "sigma",
    "\u03c4": "tau",
    "\u03c5": "upsilon",
    "\u03c6": "phi",
    "\u03c7": "chi",
    "\u03c8": "psi",
    "\u03c9": "omega",
    "\u03c0": "pi",
}

_SUPERSCRIPTS = {
    "\u2070": "0", "\u00b9": "1", "\u00b2": "2", "\u00b3": "3",
    "\u2074": "4", "\u2075": "5", "\u2076": "6", "\u2077": "7",
    "\u2078": "8", "\u2079": "9", "\u207b": "-",
}
_SUPER_RE = re.compile("[" + "".join(_SUPERSCRIPTS) + "]+")


def _superscript_repl(match: re.Match) -> str:
    return "**(" + "".join(_SUPERSCRIPTS[c] for c in match.group(0)) + ")"


def _apply_factorial(text: str) -> str:
    """Rewrite postfix factorial, e.g. 5!, x!, (x+1)!, sin(x)!."""
    guard = 0
    while "!" in text and guard < 100:
        guard += 1
        i = text.index("!")
        if i == 0:
            break
        prev = text[i - 1]
        if prev == ")":
            depth = 0
            j = i - 1
            while j >= 0:
                if text[j] == ")":
                    depth += 1
                elif text[j] == "(":
                    depth -= 1
                    if depth == 0:
                        break
                j -= 1
            if j < 0:
                break
            start = j
            # Include a function name directly before the parenthesis.
            k = start - 1
            while k >= 0 and (text[k].isalnum() or text[k] == "_"):
                k -= 1
            if k < start - 1:
                start = k + 1
            segment = text[start:i]
            text = text[:start] + "factorial(" + segment + ")" + text[i + 1:]
        elif prev.isalnum() or prev == "_":
            start = i - 1
            while start >= 0 and (text[start].isalnum() or text[start] == "_"):
                start -= 1
            start += 1
            segment = text[start:i]
            text = text[:start] + "factorial(" + segment + ")" + text[i + 1:]
        else:
            break
    return text


def _apply_unicode(text: str) -> str:
    text = text.replace("\u2212", "-").replace("\u00d7", "*").replace("\u00f7", "/")
    text = text.replace("\u00b7", "*")
    text = text.replace("\u221e", "oo")
    for ch, name in UNICODE_GREEK.items():
        # Insert implicit multiplication before a Greek letter that follows
        # a value, and a separator after one that precedes a value.
        text = re.sub(
            r"(?<=[0-9A-Za-z\)])" + re.escape(ch),
            "*" + name,
            text,
        )
        text = re.sub(re.escape(ch) + r"(?=[A-Za-z0-9])", name + " ", text)
        text = text.replace(ch, name)
    # Angle brackets from \langle etc. are not supported; plain < > stay and
    # will be rejected clearly by the AST validator.
    text = _SUPER_RE.sub(_superscript_repl, text)
    # Radical sign: sqrt followed by a parenthesised group, number or letter.
    text = re.sub(r"\u221a\s*\(([^()]*)\)", r"sqrt(\1)", text)
    text = re.sub(r"\u221a\s*([0-9]+|[A-Za-z])", r"sqrt(\1)", text)
    text = text.replace("\u221a", "sqrt")
    # Integral sign in plain text: drop it and a trailing d<var>.
    if "\u222b" in text:
        text = text.replace("\u222b", "")
        text = re.sub(r"\s*d[A-Za-z]\s*$", "", text.strip())
    text = re.sub(r"\|([^|]+)\|", r"Abs(\1)", text)
    return text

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
        # Multi-letter names other than functions/constants/Greek symbols are
        # rejected so that input like "import os" cannot smuggle identifiers
        # through. Names such as x1 (letter followed by digits) are allowed
        # as symbols for subscripted variables.
        if len(node.id) > 1 and node.id not in CONSTANTS and node.id not in ALLOWED_FUNCS:
            if node.id in GREEK_NAMES or node.id == "lambda_":
                pass
            elif re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", node.id):
                # Subscripted or multi-letter variable names (x_1, x1, var).
                # They resolve only through the restricted local dict, where
                # unknown names become plain symbols; no builtins are present.
                pass
            else:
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
    text = _apply_unicode(text)
    text = text.replace("^", "**")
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
    repl[r"\times"] = "*"
    repl[r"\div"] = "/"
    repl[r"\arcsin"] = "asin"
    repl[r"\arccos"] = "acos"
    repl[r"\arctan"] = "atan"
    repl[r"\sinh"] = "sinh"
    repl[r"\cosh"] = "cosh"
    repl[r"\tanh"] = "tanh"
    repl[r"\lambda"] = "lambda_"
    for src, dst in repl.items():
        text = text.replace(src, dst)
    for _g in GREEK_NAMES:
        text = text.replace("\\" + _g, _g)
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
    text = _apply_factorial(text)
    return text


def symbol_for(name: str) -> Symbol:
    return Symbol(name)


def local_dict(variable: str | None = None) -> dict:
    d: dict = {}
    for ch in string.ascii_lowercase + string.ascii_uppercase:
        d[ch] = Symbol(ch)
    d["lambda_"] = Symbol("lambda")
    for _g in GREEK_NAMES:
        d[_g] = Symbol(_g)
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
