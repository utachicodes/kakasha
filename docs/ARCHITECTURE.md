# Architecture

Kakasha is split into a frontend workspace and a computation backend. The
backend never asks a language model to do arithmetic. Every numeric or
symbolic result comes from SymPy or from exact rational arithmetic in
Python, and every result carries verification evidence.

## Request flow

1. The user types an expression such as `x*exp(x)` or `x^2*sin(x)`, or
   builds one in the MathLive editor with the symbol palette.
2. Editor LaTeX is converted by `backend/app/latex.py` (fractions, roots,
   log bases, Greek letters, subscripts, integral/summation/limit
   structure, derivative operators) into the plain syntax below. The
   frontend shows the converted form live via `POST /api/convert-latex`
   so the user sees exactly what the engine receives. Plain text input
   also accepts unicode symbols (Greek letters, radical sign,
   superscript digits, factorial postfix, absolute value bars).
3. `backend/app/expr.py` normalizes caret powers and implicit
   multiplication, validates the syntax tree against an allowlist, and
   parses it with SymPy. Attribute access, imports, subscripts and calls
   outside the allowlist are rejected.
3. `backend/app/solver.py` classifies the problem, runs the operation, and
   builds a derivation: a list of steps, each with the rule used, the
   transformed expression, and a verification status.
4. Verification is independent of the computation where the operation
   allows it:
   antiderivatives are checked by differentiation, equation solutions by
   substitution, matrix inverses by multiplying back to the identity,
   eigenpairs by the residual `A v - lambda v`, ODE solutions by
   substituting back into the differential equation (residual zero),
   and finite summations by a direct term-by-term exact sum.
5. Limits, derivatives and definite integrals get numeric cross-checks
   (sampled values, central differences, composite Simpson/SciPy
   quadrature) and are labelled `numerically_checked`, never as proofs.
6. Assessments are generated from parameters; the key is computed from
   those parameters by the engine, and distractors are computed wrong
   values (for example a derivative term dropped on purpose).
7. Formal proof status comes only from the Lean adapter in
   `backend/app/lean_engine.py`, which reports
   `formal_proof_verified` only after the Lean kernel accepts a file with
   no errors and no `sorry`. Core theorems compile with a plain lean
   binary (the adapter finds real toolchains under
   `~/.elan/toolchains/*/bin/lean` and ignores the elan downloader shim);
   Mathlib theorems additionally require `KAKASHA_LEAN_PROJECT`.
8. PARI/GP and GAP adapters (`backend/app/engines.py`) build GP/GAP
   scripts only from validated integer and enum parameters, run them
   without a shell and with a timeout, and cross-check what Python can
   check independently (factorization products, discriminants, group
   orders against closed forms). GAP is invoked `--bare` over stdin
   because a core-only GAP build does not ship its suggested gapdoc
   package. Elliptic curve rank from `ellrank` is reported as
   single-engine `unverified` output.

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
| Frontend | Next.js, TypeScript, React, MathLive (math editor), KaTeX (rendering) |
| Backend | Python, FastAPI, Pydantic |
| Symbolic computation | SymPy |
| Exact arithmetic | Python `fractions`, SymPy rationals |
| Number theory | PARI/GP (`gp`) when installed (brew install pari on macOS) |
| Group theory | GAP when installed (built from the official source tarball) |
| Formal proofs | Lean 4 core (plain binary) and Lean 4 with Mathlib (external project) |
| Persistence | PostgreSQL via `DATABASE_URL` (docker-compose), SQLite fallback locally |
| Deployment | Docker images for backend and frontend |

Every engine is reported in the capability registry as available only
when its binary actually runs on the server. SageMath has no bundled
binary in this release and is reported unavailable. Nothing in the UI
claims a result from an engine that did not run.

## Data model

- `solves` stores user, operation, classification, input, result,
  verification status and timestamp.
- `attempts` stores user, topic, correct flag and timestamp. Mastery per
  topic is the correct rate over attempts, and recommendations are topics
  below 80 percent whose prerequisites are not themselves blocking.
- The store (`backend/app/store.py`) uses PostgreSQL when `DATABASE_URL`
  starts with `postgres://`/`postgresql://` and SQLite
  (`KAKASHA_DB`, default `./kakasha.db`) otherwise. Docker Compose sets
  `DATABASE_URL` for the backend service.

## Authentication

There is no authentication and no server-side account. Accounts were
removed; the frontend generates an opaque anonymous id in the browser and
sends it as `user_id`, and the backend keys solve history and attempts by
that value. It is an identifier, not a credential, so treat it as
unauthenticated. No secret such as `AUTH_SECRET` is read by the code.

## Curriculum graph

`backend/app/knowledge.py` defines topics with additive level, prerequisite
ids, a support level (`supported`, `experimental`, `unavailable`) and a
description. Support levels are updated only when a tested solver path
ships.
