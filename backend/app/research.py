"""Research laboratory computations.

Everything here is labelled by epistemic status. A computational search
that finds no counterexample inside a bound is an observation, not a proof.
"""
from __future__ import annotations

import math
import os

ABC_HARD_MAX_BOUND = 5000
ABC_DEFAULT_MAX_BOUND = 1000


def abc_max_bound() -> int:
    """Public cap on the abc search bound.

    Override with KAKASHA_ABC_MAX_BOUND; never above ABC_HARD_MAX_BOUND, since
    the search is O(bound^2) and the endpoint is unauthenticated.
    """
    try:
        cap = int(os.environ.get("KAKASHA_ABC_MAX_BOUND", ABC_DEFAULT_MAX_BOUND))
    except ValueError:
        cap = ABC_DEFAULT_MAX_BOUND
    return max(10, min(cap, ABC_HARD_MAX_BOUND))


def _radical_table(n: int) -> list[int]:
    """rad(k) for every k <= n, from a smallest-prime-factor sieve."""
    spf = list(range(n + 1))
    for i in range(2, math.isqrt(n) + 1):
        if spf[i] == i:
            for j in range(i * i, n + 1, i):
                if spf[j] == j:
                    spf[j] = i
    rad = [1] * (n + 1)
    for k in range(2, n + 1):
        p = spf[k]
        m = k // p
        rad[k] = rad[m] if m % p == 0 else rad[m] * p
    return rad


def abc_search(bound: int):
    """Find coprime triples a + b = c with high abc quality log c / log rad(abc)."""
    bound = max(10, min(int(bound), abc_max_bound()))
    rad_of = _radical_table(bound)
    found = []
    for c in range(5, bound + 1):
        for a in range(1, c):
            b = c - a
            if math.gcd(a, b) != 1:
                continue
            # a, b, c are pairwise coprime, so rad(abc) = rad(a) rad(b) rad(c).
            rad = rad_of[a] * rad_of[b] * rad_of[c]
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
