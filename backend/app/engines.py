"""External engine adapters: PARI/GP and GAP.

Scripts are built only from validated integer parameters and enum values,
executed without a shell, with a timeout. Results that can be checked in
Python independently (factorization product, discriminant) are checked;
results that cannot (elliptic curve rank) are reported as unverified
single-engine output, never as verified.
"""
from __future__ import annotations

import math
import re
import shutil
import subprocess

from sympy import Symbol, discriminant

from .expr import ExpressionError

_TIMEOUT = 60


def _run(binary: str, script: str, stdin_text: str | None = None, extra_args: tuple = ()) -> str:
    proc = subprocess.run(
        [binary, *extra_args, "-q"] if stdin_text is not None else [binary, *extra_args, "-q", "-c", script],
        input=script if stdin_text is not None else None,
        capture_output=True,
        text=True,
        timeout=_TIMEOUT,
        check=False,
    )
    if proc.returncode != 0:
        raise ExpressionError(f"{binary} failed: {(proc.stderr or proc.stdout)[-500:]}")
    return proc.stdout


def _valid_int(value, name: str, lo=None, hi=None) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ExpressionError(f"{name} must be an integer")
    if lo is not None and value < lo:
        raise ExpressionError(f"{name} must be at least {lo}")
    if hi is not None and value > hi:
        raise ExpressionError(f"{name} must be at most {hi}")
    return value


# ---------------- PARI/GP ----------------

# First 13 prime bases: deterministic for all n < 3317044064679887385961981
# (Sorenson-Webster). This covers every integer the isprime API accepts.
_MR_BASES = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41)
_MR_DETERMINISTIC_BOUND = 3317044064679887385961981
_MR_EVIDENCE = (
    "GP isprime agrees with a deterministic Miller-Rabin check in Python "
    "using the first 13 prime bases (2..41), valid for n < 3.3e24"
)


def pari_available() -> bool:
    return shutil.which("gp") is not None


def _miller_rabin(n: int) -> bool:
    if n < 2:
        return False
    if n >= _MR_DETERMINISTIC_BOUND:
        raise ExpressionError(
            f"n must be less than {_MR_DETERMINISTIC_BOUND} for a deterministic Miller-Rabin check"
        )
    for p in _MR_BASES:
        if n % p == 0:
            return n == p
    d = n - 1
    r = 0
    while d % 2 == 0:
        d //= 2
        r += 1
    for a in _MR_BASES:
        if a >= n:
            continue
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(r - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def pari_op(operation: str, params: dict):
    if not pari_available():
        return {"engine": "PARI/GP", "available": False, "status": "unavailable",
                "detail": "gp binary not found on PATH"}
    if operation == "isprime":
        n = _valid_int(params.get("n"), "n", 0, _MR_DETERMINISTIC_BOUND - 1)
        out = _run("gp", f"print(isprime({n}))\n", stdin_text="")
        gp_result = out.strip().splitlines()[-1].strip() if out.strip() else ""
        py_result = _miller_rabin(n)
        agree = (gp_result == "1") == py_result
        return {"engine": "PARI/GP", "available": True, "operation": operation,
                "n": n, "result": py_result, "gp_output": gp_result,
                "verification_status": "exact_symbolic_verified" if agree else "unverified",
                "evidence": _MR_EVIDENCE
                if agree else "GP and Python disagree"}
    if operation == "factorint":
        n = _valid_int(params.get("n"), "n")
        if n == 0 or abs(n) > 10**18:
            raise ExpressionError("n must be nonzero with at most 10^18 magnitude")
        script = (
            f"f=factor({n}); "
            "for(i=1,matsize(f)[1], print(f[i,1],\"^\",f[i,2]));\n"
        )
        out = _run("gp", script, stdin_text="")
        factors = []
        product = 1
        for line in out.splitlines():
            line = line.strip()
            if not line:
                continue
            m = re.fullmatch(r"(\d+)\^(\d+)", line.replace(" ", ""))
            if not m:
                raise ExpressionError(f"could not parse GP factor output: {line!r}")
            p, e = int(m.group(1)), int(m.group(2))
            factors.append({"prime": p, "exponent": e})
            product *= p**e
        ok = product == abs(n)
        return {"engine": "PARI/GP", "available": True, "operation": operation,
                "n": n, "factors": factors,
                "verification_status": "exact_symbolic_verified" if ok else "unverified",
                "evidence": "product of prime powers equals |n|" if ok else "product does not equal |n|"}
    if operation == "poldisc":
        coeffs = params.get("coeffs")
        if not isinstance(coeffs, list) or not (2 <= len(coeffs) <= 8):
            raise ExpressionError("coeffs must be a list of 2 to 8 integers")
        coeffs = [_valid_int(c, "coefficient", -1000, 1000) for c in coeffs]
        if coeffs[0] == 0:
            raise ExpressionError("leading coefficient must be nonzero")
        x = Symbol("x")
        poly = sum(c * x ** (len(coeffs) - 1 - i) for i, c in enumerate(coeffs))
        terms = []
        for i, c in enumerate(coeffs):
            power = len(coeffs) - 1 - i
            if c == 0:
                continue
            terms.append(f"({c})*x^{power}" if power else f"({c})")
        poly_str = "+".join(terms) if terms else "0"
        out = _run("gp", f"print(poldisc({poly_str}))\n", stdin_text="")
        lines = [ln.strip() for ln in out.splitlines() if ln.strip()]
        gp_disc = int(lines[-1]) if lines else None
        py_disc = int(discriminant(poly, x))
        ok = gp_disc == py_disc
        return {"engine": "PARI/GP", "available": True, "operation": operation,
                "coeffs": coeffs, "result": gp_disc,
                "verification_status": "exact_symbolic_verified" if ok else "unverified",
                "evidence": "GP poldisc agrees with exact SymPy discriminant" if ok else "GP and SymPy disagree"}
    if operation == "ellrank":
        a = _valid_int(params.get("a"), "a", -100, 100)
        b = _valid_int(params.get("b"), "b", -100, 100)
        if 4 * a**3 + 27 * b**2 == 0:
            raise ExpressionError("singular curve: 4a^3 + 27b^2 = 0")
        out = _run("gp", f"E=ellinit([0,0,0,{a},{b}]); r=ellrank(E); print(r[1]);\n", stdin_text="")
        lines = [ln.strip() for ln in out.splitlines() if ln.strip()]
        rank = int(lines[-1]) if lines else None
        return {"engine": "PARI/GP", "available": True, "operation": operation,
                "curve": f"y^2 = x^3 + ({a})x + ({b})", "rank": rank,
                "verification_status": "unverified",
                "evidence": "single-engine result from PARI/GP ellrank; no independent check is implemented"}
    raise ExpressionError(f"unsupported PARI operation: {operation}")


# ---------------- GAP ----------------

def _gap_binary() -> str | None:
    found = shutil.which("gap")
    if found:
        return found
    import os

    for candidate in (
        os.path.expanduser("~/.local/bin/gap"),
        os.path.expanduser("~/gap-4.16.1/gap"),
        "/opt/homebrew/bin/gap",
    ):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def gap_available() -> bool:
    return _gap_binary() is not None


def _expected_order(kind: str, n: int) -> int:
    if kind == "symmetric":
        return math.factorial(n)
    if kind == "alternating":
        return math.factorial(n) // 2
    if kind == "cyclic":
        return n
    if kind == "dihedral":
        return 2 * n
    raise ExpressionError(f"unsupported group kind: {kind}")


def gap_op(operation: str, params: dict):
    if not gap_available():
        return {"engine": "GAP", "available": False, "status": "unavailable",
                "detail": "gap binary not found on PATH"}
    if operation == "group_info":
        kind = params.get("kind")
        constructors = {
            "symmetric": "SymmetricGroup",
            "alternating": "AlternatingGroup",
            "cyclic": "CyclicGroup",
            "dihedral": "DihedralGroup",
        }
        if kind not in constructors:
            raise ExpressionError("kind must be symmetric, alternating, cyclic, or dihedral")
        n = _valid_int(params.get("n"), "n", 2, 12)
        # GAP DihedralGroup(m) has order m, so the symmetries of an n-gon need m = 2n.
        gap_n = 2 * n if kind == "dihedral" else n
        script = (
            f"Print(Size({constructors[kind]}({gap_n})), \" \", "
            f"StructureDescription({constructors[kind]}({gap_n}))); QUIT;"
        )
        # --bare starts GAP without its suggested packages, which a core-only
        # build does not ship; the group constructors used here are in the core library.
        # GAP is fed over stdin because --bare with -c produced no output in testing.
        out = _run(_gap_binary(), script + "\n", stdin_text="", extra_args=("--bare",))
        head = out.strip().splitlines()[0] if out.strip() else ""
        m = re.match(r"(\d+)\s+(.+)", head)
        if not m:
            raise ExpressionError(f"could not parse GAP output: {head!r}")
        order = int(m.group(1))
        expected = _expected_order(kind, n)
        ok = order == expected
        return {"engine": "GAP", "available": True, "operation": operation,
                "group": f"{kind}({n})", "order": order, "structure": m.group(2).strip(),
                "verification_status": "exact_symbolic_verified" if ok else "unverified",
                "evidence": f"order cross-checked against the closed form {expected}" if ok else "order disagrees with the closed form"}
    raise ExpressionError(f"unsupported GAP operation: {operation}")


# ---------------- SageMath ----------------

def _sage_binary() -> str | None:
    found = shutil.which("sage")
    if found:
        return found
    import os

    for candidate in (
        "/opt/conda/bin/sage",
        os.path.expanduser("~/miniconda3/envs/sage/bin/sage"),
        os.path.expanduser("~/miniforge3/envs/sage/bin/sage"),
        os.path.expanduser("~/mambaforge/envs/sage/bin/sage"),
        "/opt/homebrew/bin/sage",
    ):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def sage_available() -> bool:
    return _sage_binary() is not None


def _parse_sage_factors(text: str):
    """Parse Sage factor() output such as '2^3 * 3^2 * 5' into prime/exponent pairs."""
    factors = []
    cleaned = text.strip().strip("*").strip()
    if not cleaned or cleaned == "1":
        return factors
    for term in cleaned.split("*"):
        term = term.strip().strip("()")
        if not term:
            continue
        if "^" in term:
            prime_s, exp_s = term.split("^", 1)
            factors.append({"prime": int(prime_s.strip()), "exponent": int(exp_s.strip())})
        else:
            factors.append({"prime": int(term), "exponent": 1})
    return factors


def sage_op(operation: str, params: dict):
    binary = _sage_binary()
    if binary is None:
        return {"engine": "SageMath", "available": False, "status": "unavailable",
                "detail": "sage binary not found (install SageMath via conda-forge; see Dockerfile.full INSTALL_SAGE)"}
    if operation == "factorint":
        n = _valid_int(params.get("n"), "n")
        if n == 0 or abs(n) > 10**18:
            raise ExpressionError("n must be nonzero with at most 10^18 magnitude")
        proc = subprocess.run([binary, "-c", f"print(factor({n}))"],
                              capture_output=True, text=True, timeout=300, check=False)
        if proc.returncode != 0:
            raise ExpressionError(f"sage failed: {(proc.stderr or proc.stdout)[-500:]}")
        lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
        factors = _parse_sage_factors(lines[-1] if lines else "")
        product = 1
        for f in factors:
            product *= f["prime"] ** f["exponent"]
        ok = product == abs(n)
        return {"engine": "SageMath", "available": True, "operation": operation, "n": n,
                "factors": factors,
                "verification_status": "exact_symbolic_verified" if ok else "unverified",
                "evidence": "product of prime powers equals |n|" if ok else "product does not equal |n|"}
    if operation == "ellrank":
        a = _valid_int(params.get("a"), "a", -100, 100)
        b = _valid_int(params.get("b"), "b", -100, 100)
        if 4 * a**3 + 27 * b**2 == 0:
            raise ExpressionError("singular curve: 4a^3 + 27b^2 = 0")
        proc = subprocess.run([binary, "-c", f"print(EllipticCurve([{a},{b}]).rank())"],
                              capture_output=True, text=True, timeout=600, check=False)
        if proc.returncode != 0:
            raise ExpressionError(f"sage failed: {(proc.stderr or proc.stdout)[-500:]}")
        lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
        rank = int(lines[-1]) if lines else None
        return {"engine": "SageMath", "available": True, "operation": operation,
                "curve": f"y^2 = x^3 + ({a})x + ({b})", "rank": rank,
                "verification_status": "unverified",
                "evidence": "single-engine result from SageMath; no independent check is implemented"}
    raise ExpressionError(f"unsupported SageMath operation: {operation}")
