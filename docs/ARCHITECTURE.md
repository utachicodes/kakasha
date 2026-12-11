# Architecture

Kakasha is split into a frontend workspace and a computation backend. The
backend never asks a language model to do arithmetic. Every numeric or
symbolic result comes from SymPy or from exact rational arithmetic in
Python, and every result carries verification evidence.

## Request flow

1. The user types an expression such as `x*exp(x)` or `x^2*sin(x)`.
2. `backend/app/expr.py` normalizes caret powers and implicit
   multiplication, validates the syntax tree against an allowlist, and
   parses it with SymPy. Attribute access, imports, subscripts and calls
   outside the allowlist are rejected.
3. `backend/app/solver.py` classifies the problem, runs the operation, and
   builds a derivation: a list of steps, each with the rule used, the
   transformed expression, and a verification status.
4. Verification is independent of the computation where the operation
   allows it:
   antiderivatives are checked by differentiation, equation solutions by
   substitution, matrix inverses by multiplying back to the identity, and
   eigenpairs by the residual `A v - lambda v`.
5. Limits and derivatives get numeric cross-checks and are labelled
   `numerically_checked`, never as proofs.
6. Assessments are generated from parameters; the key is computed from
   those parameters by the engine, and distractors are computed wrong
   values (for example a derivative term dropped on purpose).
7. Formal proof status comes only from the Lean adapter in
   `backend/app/lean_engine.py`, which reports
   `formal_proof_verified` only after the Lean kernel accepts a file with
   no errors and no `sorry`.

## Verification statuses

| Status | Meaning |
| --- | --- |
| `exact_symbolic_verified` | An exact symbolic check passed (differentiation, substitution, residual, identity product). |
| `numerically_checked` | Numeric samples agree within a stated tolerance. This is evidence, not a proof. |
| `formal_proof_verified` | The Lean kernel accepted a formal proof. |
| `unverified` | The engine could not establish the result. The API returns this instead of guessing. |
| `unavailable` | The required external engine is not installed on the server. |

## Services

| Layer | Choice |
| --- | --- |
| Frontend | Next.js, TypeScript, React, KaTeX |
| Backend | Python, FastAPI, Pydantic |
| Symbolic computation | SymPy |
| Exact arithmetic | Python `fractions`, SymPy rationals |
| Formal proofs | Lean 4 with Mathlib (external project) |
| Persistence | SQLite for solve history and mastery; PostgreSQL and Redis are in `docker-compose.yml` for deployment scaling |
| Deployment | Docker images for backend and frontend |

SageMath, PARI/GP and GAP are specified as adapters in the capability
registry. They are reported as unavailable when their binaries are not on
the server PATH. Nothing in the UI claims a result from an engine that did
not run.

## Data model

- `solves` stores user, operation, classification, input, result,
  verification status and timestamp.
- `attempts` stores user, topic, correct flag and timestamp. Mastery per
  topic is the correct rate over attempts, and recommendations are topics
  below 80 percent whose prerequisites are not themselves blocking.

## Curriculum graph

`backend/app/knowledge.py` defines topics with additive level, prerequisite
ids, a support level (`supported`, `experimental`, `unavailable`) and a
description. Support levels are updated only when a tested solver path
ships.
