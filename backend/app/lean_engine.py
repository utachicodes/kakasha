"""Lean 4 adapter.

Formal verification status is only ever reported after the Lean kernel
accepts a file with no errors and no ``sorry``. Core-only theorems (no
Mathlib import) are compiled directly with the lean binary. Mathlib
theorems additionally require KAKASHA_LEAN_PROJECT to point at a set-up
Mathlib project. When neither is available, the adapter says so plainly.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile

CATALOG = {
    "add_comm_nat": {
        "statement": "For all a b : Nat, a + b = b + a.",
        "requires_mathlib": False,
        "lean_code": """theorem kakasha_add_comm (a b : Nat) : a + b = b + a :=
  Nat.add_comm a b
""",
    },
    "mul_comm_nat": {
        "statement": "For all a b : Nat, a * b = b * a.",
        "requires_mathlib": False,
        "lean_code": """theorem kakasha_mul_comm (a b : Nat) : a * b = b * a :=
  Nat.mul_comm a b
""",
    },
    "sum_first_naturals": {
        "statement": "For all n : Nat, twice the sum of 0..n defined recursively equals n * (n + 1).",
        "requires_mathlib": False,
        "lean_code": """def sumTo : Nat -> Nat
  | 0 => 0
  | n + 1 => sumTo n + (n + 1)

theorem kakasha_sum_identity (n : Nat) : 2 * sumTo n = n * (n + 1) := by
  induction n with
  | zero => rfl
  | succ k ih =>
      have expand : (k + 1) * (k + 1 + 1) = k * (k + 1) + 2 * (k + 1) := by
        rw [Nat.mul_succ, Nat.succ_mul]
        omega
      simp only [sumTo]
      omega
""",
    },
    "sum_first_naturals_mathlib": {
        "statement": "Finset form of the sum identity (requires Mathlib).",
        "requires_mathlib": True,
        "lean_code": """import Mathlib

theorem kakasha_sum_identity_finset (n : Nat) :
    2 * (Finset.range (n + 1)).sum id = n * (n + 1) := by
  induction n with
  | zero => simp
  | succ k ih =>
      rw [Finset.sum_range_succ]
      have h : (k + 1) * (k + 1 + 1) = k * (k + 1) + 2 * (k + 1) := by ring
      omega
""",
    },
    "square_nonneg_real": {
        "statement": "For all x : Real, 0 <= x * x (requires Mathlib).",
        "requires_mathlib": True,
        "lean_code": """import Mathlib

theorem kakasha_square_nonneg (x : Real) : 0 <= x * x := by
  exact mul_self_nonneg x
""",
    },
}


def lean_binary() -> str | None:
    # A real toolchain binary, not the elan shim in ~/.elan/bin (the shim
    # downloads the toolchain on first use and would stall compilation).
    import glob

    for candidate in sorted(glob.glob(os.path.expanduser("~/.elan/toolchains/*/bin/lean"))):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    found = shutil.which("lean")
    if found and ".elan" not in found:
        return found
    return None


def catalog():
    return [
        {
            "id": key,
            "statement": v["statement"],
            "lean_code": v["lean_code"],
            "requires_mathlib": v["requires_mathlib"],
        }
        for key, v in CATALOG.items()
    ]


def _compile(code: str, lean: str, cwd: str, timeout: int = 180):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "Candidate.lean")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(code)
        try:
            proc = subprocess.run(
                [lean, path], cwd=cwd, capture_output=True, text=True, timeout=timeout, check=False
            )
        except subprocess.TimeoutExpired:
            return None, "Lean compilation timed out."
    output = (proc.stdout or "") + (proc.stderr or "")
    return (proc.returncode == 0 and "error" not in output.lower()), output


def attempt_proof(theorem_id: str):
    entry = CATALOG.get(theorem_id)
    if entry is None:
        raise ValueError(f"unknown theorem id: {theorem_id}")
    code = entry["lean_code"]
    base = {
        "theorem_id": theorem_id,
        "lean_code": code,
        "engine": "Lean 4 + Mathlib (adapter)" if entry["requires_mathlib"] else "Lean 4 core (adapter)",
    }
    if "sorry" in code:
        return {**base, "status": "unverified",
                "detail": "candidate proof contains sorry and was rejected before compilation."}
    lean = lean_binary()
    if lean is None:
        return {**base, "status": "unavailable",
                "detail": "lean binary not found on PATH (or ~/.elan/bin); no formal verification was attempted."}
    if entry["requires_mathlib"]:
        project = os.environ.get("KAKASHA_LEAN_PROJECT", "")
        if not project or not os.path.isdir(project):
            return {**base, "status": "unavailable",
                    "detail": "This theorem needs Mathlib, but KAKASHA_LEAN_PROJECT does not point at a Mathlib project."}
        cwd = project
    else:
        cwd = tempfile.gettempdir()
    ok, output = _compile(code, lean, cwd)
    if ok is None:
        return {**base, "status": "unverified", "detail": output}
    if ok:
        return {**base, "status": "formal_proof_verified",
                "detail": "Lean kernel accepted the proof (exit code 0, no errors, no sorry).",
                "compiler_output": output[-4000:]}
    return {**base, "status": "unverified",
            "detail": "Lean rejected the candidate proof.",
            "compiler_output": output[-4000:]}
