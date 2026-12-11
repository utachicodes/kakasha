"""Convert editor LaTeX into the plain expression syntax the parser accepts.

Handles fractions, roots, powers, subscripts, Greek letters, common
functions, log with a base, and the integral / summation / limit templates
produced by the symbol palette and MathLive. Anything else raises a clear
error instead of being silently dropped.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .expr import GREEK_NAMES, ExpressionError


@dataclass
class Converted:
    expression: str
    kind: str | None = None  # "integral" | "summation" | "limit"
    variable: str | None = None
    lower: str | None = None
    upper: str | None = None
    index_variable: str | None = None
    extra: dict = field(default_factory=dict)


def _read_group(s: str, i: int):
    """Read a {...} group starting at i. Returns (content, next_index)."""
    if i >= len(s) or s[i] != "{":
        raise ExpressionError("expected { in LaTeX input")
    depth = 0
    start = i + 1
    j = i
    while j < len(s):
        if s[j] == "{":
            depth += 1
        elif s[j] == "}":
            depth -= 1
            if depth == 0:
                return s[start:j], j + 1
        j += 1
    raise ExpressionError("unbalanced braces in LaTeX input")


def _read_argument(s: str, i: int):
    """Read a {group}, (group) or single token argument at i."""
    while i < len(s) and s[i] == " ":
        i += 1
    if i >= len(s):
        raise ExpressionError("missing argument in LaTeX input")
    if s[i] == "{":
        return _read_group(s, i)
    if s[i] == "(":
        depth = 0
        start = i + 1
        j = i
        while j < len(s):
            if s[j] == "(":
                depth += 1
            elif s[j] == ")":
                depth -= 1
                if depth == 0:
                    return s[start:j], j + 1
            j += 1
        raise ExpressionError("unbalanced parentheses in LaTeX input")
    j = i
    while j < len(s) and (s[j].isalnum()):
        j += 1
        # Stop after a single letter symbol; numbers may be multi-digit.
        if s[i].isalpha():
            break
    if j == i:
        j = i + 1
    return s[i:j], j


def _skip_spaces(s: str, i: int) -> int:
    while i < len(s) and s[i] == " ":
        i += 1
    return i


def _handle_frac(s: str) -> str:
    while True:
        m = re.search(r"\\[dt]?frac", s)
        if not m:
            return s
        i = _skip_spaces(s, m.end())
        num, i = _read_group(s, i)
        i = _skip_spaces(s, i)
        den, i = _read_group(s, i)
        replacement = "((" + convert_fragment(num) + ")/(" + convert_fragment(den) + "))"
        s = s[: m.start()] + replacement + s[i:]


def _handle_sqrt(s: str) -> str:
    while True:
        idx = s.find("\\sqrt")
        if idx < 0:
            return s
        i = _skip_spaces(s, idx + len("\\sqrt"))
        root = None
        if i < len(s) and s[i] == "[":
            j = s.find("]", i)
            if j < 0:
                raise ExpressionError("unbalanced [ in sqrt")
            root = s[i + 1 : j]
            i = _skip_spaces(s, j + 1)
        body, i = _read_argument(s, i)
        conv = convert_fragment(body)
        if root is None:
            replacement = "sqrt(" + conv + ")"
        else:
            replacement = "((" + conv + ")**(1/(" + convert_fragment(root) + ")))"
        s = s[:idx] + replacement + s[i:]


def _handle_log(s: str) -> str:
    while True:
        idx = s.find("\\log")
        if idx < 0:
            return s
        i = _skip_spaces(s, idx + len("\\log"))
        base = None
        if s.startswith("_{", i):
            base_raw, i = _read_group(s, i + 1)
            base = convert_fragment(base_raw)
        elif i < len(s) and s[i] == "_":
            base = s[i + 1]
            i += 2
        arg, i = _read_argument(s, i)
        conv = convert_fragment(arg)
        if base is not None:
            replacement = "log(" + conv + ", " + base + ")"
        else:
            replacement = "log(" + conv + ")"
        s = s[:idx] + replacement + s[i:]


def _handle_scripts(s: str) -> str:
    out = []
    i = 0
    while i < len(s):
        if s.startswith("^{", i):
            content, i = _read_group(s, i + 1)
            out.append("**(" + convert_fragment(content) + ")")
        elif s[i] == "^":
            if i + 1 >= len(s):
                raise ExpressionError("missing superscript in LaTeX input")
            out.append("**" + s[i + 1])
            i += 2
        elif s.startswith("_{", i):
            content, i = _read_group(s, i + 1)
            suffix = convert_fragment(content).strip()
            if not re.fullmatch(r"[A-Za-z0-9]+", suffix):
                raise ExpressionError(f"unsupported subscript: {content}")
            out.append(suffix)
        elif s[i] == "_":
            if i + 1 >= len(s) or not s[i + 1].isalnum():
                raise ExpressionError("missing subscript in LaTeX input")
            out.append(s[i + 1])
            i += 2
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


_COMMANDS = {
    r"\cdot": "*",
    r"\times": "*",
    r"\div": "/",
    r"\pi": "pi",
    r"\infty": "oo",
    r"\pm": "+",  # first branch; documented limitation in convert output
    r"\sin": "sin",
    r"\cos": "cos",
    r"\tan": "tan",
    r"\arcsin": "asin",
    r"\arccos": "acos",
    r"\arctan": "atan",
    r"\sinh": "sinh",
    r"\cosh": "cosh",
    r"\tanh": "tanh",
    r"\exp": "exp",
    r"\ln": "ln",
    r"\log": "log",
    r"\lambda": "lambda_",
    r"\left": "",
    r"\right": "",
    r"\displaystyle": "",
    r"\limits": "",
    r"\,": " ",
    r"\;": " ",
    r"\:": " ",
    r"\ ": " ",
}


def convert_fragment(s: str) -> str:
    """Convert a LaTeX fragment (no big operators) to plain syntax."""
    s = s.strip()
    s = s.replace("\\left|", "|").replace("\\right|", "|")
    s = _handle_frac(s)
    s = _handle_sqrt(s)
    s = _handle_log(s)
    s = _handle_scripts(s)
    for src, dst in _COMMANDS.items():
        s = s.replace(src, dst)
    for name in GREEK_NAMES:
        s = s.replace("\\" + name, name)
    if "\\" in s:
        m = re.search(r"\\[A-Za-z]+", s)
        bad = m.group(0) if m else "\\"
        raise ExpressionError(f"unsupported LaTeX command: {bad}")
    s = s.replace("{", "(").replace("}", ")")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _parse_bounds(s: str, i: int):
    r"""Parse _{..} and ^{..} bound groups in either order after \int or \sum."""
    lower = upper = None
    while True:
        i = _skip_spaces(s, i)
        if s.startswith("_{", i):
            lower, i = _read_group(s, i + 1)
        elif s.startswith("^{", i):
            upper, i = _read_group(s, i + 1)
        elif i < len(s) and s[i] == "_":
            lower, i = s[i + 1], i + 2
        elif i < len(s) and s[i] == "^":
            upper, i = s[i + 1], i + 2
        else:
            break
    return lower, upper, i


def convert_latex(text: str) -> Converted:
    if not isinstance(text, str) or not text.strip():
        raise ExpressionError("LaTeX input is empty")
    s = text.strip()
    if s.startswith("$") and s.endswith("$") and len(s) > 2:
        s = s[1:-1].strip()

    # Derivative operator templates: \frac{d}{dx}\left(...\right) and
    # \frac{d^2}{dx^2}\left(...\right). These are operators, not fractions.
    m = re.match(
        r"\\frac\{d(\^2)?\}\{d([A-Za-z])(?:\^\{?2\}?)?\}",
        s,
    )
    if m:
        order = 2 if m.group(1) else 1
        rest = s[m.end():].strip()
        if not rest:
            raise ExpressionError("derivative operator needs an argument after it")
        return Converted(
            expression=convert_fragment(rest),
            kind="derivative",
            variable=m.group(2),
            extra={"order": order},
        )

    if "\\int" in s:
        idx = s.find("\\int")
        if s[:idx].strip():
            raise ExpressionError("integral must start the expression")
        i = idx + len("\\int")
        if s.startswith("\\limits", i):
            i += len("\\limits")
        lower, upper, i = _parse_bounds(s, i)
        body = s[i:].strip()
        variable = "x"
        m = re.search(r"(?:\\,|,)?\s*d\s*([A-Za-z](?:_\{?[A-Za-z0-9]+\}?)?)\s*$", body)
        if m:
            variable = convert_fragment(m.group(1).replace("_{", "").replace("}", "").replace("_", ""))
            body = body[: m.start()].strip()
        return Converted(
            expression=convert_fragment(body),
            kind="integral",
            variable=variable,
            lower=convert_fragment(lower) if lower else None,
            upper=convert_fragment(upper) if upper else None,
        )

    if "\\sum" in s:
        idx = s.find("\\sum")
        if s[:idx].strip():
            raise ExpressionError("summation must start the expression")
        i = idx + len("\\sum")
        lower_raw, upper, i = _parse_bounds(s, i)
        index_var = "k"
        lower = None
        if lower_raw:
            if "=" in lower_raw:
                left, _, right = lower_raw.partition("=")
                index_var = convert_fragment(left)
                lower = convert_fragment(right)
            else:
                lower = convert_fragment(lower_raw)
        return Converted(
            expression=convert_fragment(s[i:].strip()),
            kind="summation",
            variable=index_var,
            index_variable=index_var,
            lower=lower,
            upper=convert_fragment(upper) if upper else None,
        )

    if "\\lim" in s:
        idx = s.find("\\lim")
        if s[:idx].strip():
            raise ExpressionError("limit must start the expression")
        i = idx + len("\\lim")
        i = _skip_spaces(s, i)
        variable, point = "x", "0"
        if s.startswith("_{", i):
            sub, i = _read_group(s, i + 1)
            parts = re.split(r"\\to|->|\u2192", sub)
            if len(parts) == 2:
                variable = convert_fragment(parts[0])
                point = convert_fragment(parts[1])
            else:
                raise ExpressionError("limit subscript must look like x \\to a")
        return Converted(
            expression=convert_fragment(s[i:].strip()),
            kind="limit",
            variable=variable,
            lower=point,
        )

    return Converted(expression=convert_fragment(s))
