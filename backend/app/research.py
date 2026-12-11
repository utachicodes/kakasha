"""Research laboratory computations.

Everything here is labelled by epistemic status. A computational search
that finds no counterexample inside a bound is an observation, not a proof.
"""
from __future__ import annotations

import math
from fractions import Fraction


def _radical(n: int) -> int:
    m = n
    out = 1
    p = 2
    x = m
    primes = []
    d = 2
    while d * d <= x:
        if x % d == 0:
            primes.append(d)
            while x % d == 0:
                x //= d
        d += 1 if d == 2 else 2
    if x > 1:
        primes.append(x)
    for q in primes:
        out *= q
    return out


def abc_search(bound: int):
    """Find coprime triples a + b = c with high abc quality log c / log rad(abc)."""
    bound = max(10, min(int(bound), 5000))
    found = []
    for c in range(5, bound + 1):
        for a in range(1, c):
            b = c - a
            if math.gcd(a, b) != 1:
                continue
            rad = _radical(a * b * c)
            if rad <= 1:
                continue
            quality = math.log(c) / math.log(rad)
            if quality > 1.0:
                found.append({"a": a, "b": b, "c": c, "radical": rad, "quality": round(quality, 6)})
    found.sort(key=lambda r: -r["quality"])
    return {
        "status_label": "computational observation (not a proof)",
        "bound": bound,
        "triples_with_quality_above_1": len(found),
        "top": found[:10],
        "note": "Quality above 1 at c having many small prime factors is expected; "
                "the abc conjecture asserts this cannot happen above 1 + epsilon for large c. "
                "This search does not prove or disprove any conjecture.",
    }


def diophantine_search(exponent: int, bound: int):
    """Search x^p + y^p = z^p for positive integers within a bound.

    For p = 2 this enumerates Pythagorean triples. For p >= 3 a null result
    inside the bound is only evidence about that finite range.
    """
    exponent = int(exponent)
    bound = max(5, min(int(bound), 2000))
    if exponent < 2:
        raise ValueError("exponent must be at least 2")
    powers = {i**exponent: i for i in range(1, bound + 1)}
    solutions = []
    for x in range(1, bound + 1):
        xp = x**exponent
        for y in range(x, bound + 1):
            s = xp + y**exponent
            z = powers.get(s)
            if z is not None:
                solutions.append({"x": x, "y": y, "z": z})
                if len(solutions) >= 200:
                    break
        if len(solutions) >= 200:
            break
    if exponent == 2:
        label = "exact enumeration within the stated bound"
    elif exponent >= 3:
        label = "finite computational search (observation only; not a proof of Fermat's Last Theorem)"
    else:
        label = "finite computational search"
    return {
        "status_label": label,
        "equation": f"x^{exponent} + y^{exponent} = z^{exponent}",
        "bound": bound,
        "solutions_found": solutions,
        "count": len(solutions),
    }
