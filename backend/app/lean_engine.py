"""Lean 4 adapter.

Formal verification status is only ever reported after the Lean kernel
accepts a file with no errors and no ``sorry``. When Lean or a Mathlib
project is unavailable, the adapter says so plainly.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile

CATALOG = {
    "sum_first_naturals": {
        "statement": "For all n : Nat, sum of 1..n = n * (n + 1) / 2 as naturals via 2 * sum = n * (n+1).",
        "lean_code": """import Mathlib

theorem kakasha_sum_identity (n : Nat) :
    2 * (Finset.range (n + 1)).sum id = n * (n + 1) := by
  induction n with
  | zero => simp
  | succ k ih =>
      rw [Finset.sum_range_succ]
      have h : (k + 1) * (k + 1 + 1) = k * (k + 1) + 2 * (k + 1) := by ring
      omega
""",
    },
    "add_comm_nat": {
        "statement": "For all a b : Nat, a + b = b + a.",
        "lean_code": """import Mathlib

theorem kakasha_add_comm (a b : Nat) : a + b = b + a := by omega
""",
    },
    "square_nonneg_real": {
        "statement": "For all x : Real, 0 <= x * x.",
        "lean_code": """import Mathlib

theorem kakasha_square_nonneg (x : Real) : 0 <= x * x := by
  exact mul_self_nonneg x
""",
    },
}


def lean_binary() -> str | None:
    return shutil.which("lean")


def catalog():
    return [
        {"id": key, "statement": v["statement"], "lean_code": v["lean_code"]}
        for key, v in CATALOG.items()
    ]


def attempt_proof(theorem_id: str):
    entry = CATALOG.get(theorem_id)
    if entry is None:
        raise ValueError(f"unknown theorem id: {theorem_id}")
    code = entry["lean_code"]
    lean = lean_binary()
    project = os.environ.get("KAKASHA_LEAN_PROJECT", "")
    if lean is None:
        return {
            "theorem_id": theorem_id,
            "status": "unavailable",
            "detail": "lean binary not found on PATH; no formal verification was attempted.",
            "lean_code": code,
            "engine": "Lean 4 + Mathlib (adapter)",
        }
    if not project or not os.path.isdir(project):
        return {
            "theorem_id": theorem_id,
            "status": "unavailable",
            "detail": "KAKASHA_LEAN_PROJECT does not point at a Mathlib project; no formal verification was attempted.",
            "lean_code": code,
            "engine": "Lean 4 + Mathlib (adapter)",
        }
    if "sorry" in code:
        return {
            "theorem_id": theorem_id,
            "status": "unverified",
            "detail": "candidate proof contains sorry and was rejected before compilation.",
            "lean_code": code,
            "engine": "Lean 4 + Mathlib (adapter)",
        }
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "Candidate.lean")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(code)
        try:
            proc = subprocess.run(
                [lean, path],
                cwd=project,
                capture_output=True,
                text=True,
                timeout=300,
            )
        except subprocess.TimeoutExpired:
            return {
                "theorem_id": theorem_id,
                "status": "unverified",
                "detail": "Lean compilation timed out after 300 seconds.",
                "lean_code": code,
                "engine": "Lean 4 + Mathlib (adapter)",
            }
    output = (proc.stdout or "") + (proc.stderr or "")
    if proc.returncode == 0 and "error" not in output.lower():
        return {
            "theorem_id": theorem_id,
            "status": "formal_proof_verified",
            "detail": "Lean kernel accepted the proof (exit code 0, no errors, no sorry).",
            "lean_code": code,
            "engine": "Lean 4 + Mathlib (adapter)",
            "compiler_output": output[-4000:],
        }
    return {
        "theorem_id": theorem_id,
        "status": "unverified",
        "detail": "Lean rejected the candidate proof.",
        "lean_code": code,
        "engine": "Lean 4 + Mathlib (adapter)",
        "compiler_output": output[-4000:],
    }
