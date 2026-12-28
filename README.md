# Kakasha

A mathematical intelligence workspace. Enter a problem, get a solution with a step by step derivation, and see how the result was verified.

The rule behind everything: no language model does arithmetic here. Results are computed by deterministic engines (SymPy, exact rational arithmetic, PARI/GP, GAP, Lean when installed), and each result carries verification evidence. Numerical agreement is labelled as evidence, never as proof.

## Quick start

Backend (Python 3.11 or newer):

```
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --port 8000
```

Frontend (Node 20 or newer), in a second terminal:

```
cd frontend
bun install
bun run dev
```

Open http://localhost:3000. The frontend uses http://localhost:8000 by default (override with NEXT_PUBLIC_API_URL).

Docker, from the repository root:

```
docker compose up --build
```

This starts the frontend on port 3000, the backend on port 8000, PostgreSQL on port 5432, and Redis on port 6379. Inside Docker the backend stores history in PostgreSQL. Locally it falls back to SQLite.

## Input

Problems are typed in a MathLive math editor. A symbol palette inserts fractions, roots, powers, subscripts, Greek letters, functions, and calculus templates (integrals with bounds, derivative operators, summations, limits) at the cursor. An on-screen symbol keyboard is available too. The line under the editor shows the plain text the engine receives.

Plain text works as well, including unicode symbols: `2x`, `x^2`, `sin(x)/x`, `2θ`, `x²`, `5!`, `|x-1|`, `√(x+1)`.

## Modes

| Mode | What it does |
| --- | --- |
| Solve | Exact or numeric solution with a traced derivation, a scrubbable step timeline, and an auto graph. |
| Learn | Same derivation, but you predict the rule for each next step before it is revealed. |
| Check my work | Submit your differentiation steps; the tutor finds the first incorrect step and computes the missing term. |
| Explore | Plot your expression (hover or arrow keys trace points and the tangent), or use the playgrounds: Riemann sums, modular multiplication circle, binomial shape, matrix transformations. |
| Exam | Generated questions with engine-computed answer keys, grading with evidence, and per-topic mastery. Includes a deterministic daily challenge. |
| Prove | Lean 4 candidate proofs. Only the Lean kernel decides the verified status. |
| Research | Labelled computational searches (abc triples, Diophantine equations), plus PARI/GP and GAP panels. |

Shortcuts: keys 1 to 7 switch modes, Cmd/Ctrl+Enter runs the current mode, arrow keys scrub derivation steps and trace graphs.

## Verification

| Status | Meaning |
| --- | --- |
| `exact_symbolic_verified` | An exact check passed: differentiating an antiderivative, substituting a solution back in, a matrix residual, a term by term sum, a factorization product. |
| `numerically_checked` | Numeric samples agree within tolerance. Evidence, not a proof. Used for limits, derivatives, definite integrals, and Taylor series (with the truncation error shown). |
| `formal_proof_verified` | The Lean kernel accepted the proof. |
| `unverified` | The engine could not establish the result. |
| `unavailable` | The required external engine is not installed. |

## Examples

Definite integral typed as editor LaTeX:

```
curl -s -X POST http://localhost:8000/api/solve -H "Content-Type: application/json" -d '{"latex":"\\int_{0}^{1} x^{2} \\,dx","operation":"integrate","variable":"x"}'
```

Eigenvalues with residual checks:

```
curl -s -X POST http://localhost:8000/api/solve -H "Content-Type: application/json" -d '{"operation":"matrix","matrix":[[2,1],[0,3]],"matrix_operation":"eigen"}'
```

Check a wrong product rule answer:

```
curl -s -X POST http://localhost:8000/api/check-work -H "Content-Type: application/json" -d '{"operation":"differentiate","expression":"x**2*sin(x)","variable":"x","steps":["2*x*cos(x)"]}'
```

Try the built in demonstration set:

```
curl -s http://localhost:8000/api/killer-demo
```

## Engines

SymPy is always available. The rest are detected at runtime (`GET /api/capabilities` reports what actually runs):

- PARI/GP: install with `brew install pari` on macOS (provides `gp`). Used for primality, exact factorization, polynomial discriminants, and elliptic curve rank. Factorizations and discriminants are cross-checked in Python.
- GAP: build from the official `gap-4.16.1-core.tar.gz` source tarball (configure with GMP, make, put the build tree at `~/gap-4.16.1` or `gap` on PATH). Used for group orders and structure descriptions, cross-checked against closed forms.
- Lean 4: install a toolchain with elan. Core theorems compile with the plain `lean` binary. Mathlib theorems also need the project in `lean/` built once with `lake build`, then set `KAKASHA_LEAN_PROJECT` to that directory.
- SageMath: not bundled in this release; reported as unavailable.

None of these external engines are in the Docker images. The backend image runs SymPy.

## Tests

Backend:

```
cd backend
python -m pytest tests -q
```

Frontend:

```
cd frontend
bun run build
```

## Repository layout

```
backend/     FastAPI service: parser, LaTeX converter, solver, verifier, engines, exams, tutor, research, Lean adapter, store, tests
frontend/    Next.js workspace: editor and palette, seven modes, playgrounds, mastery rail
lean/        Lean 4 plus Mathlib project skeleton
docs/        Architecture notes
examples/    Demonstration problems
docker-compose.yml
```

## API

- `GET /health` service status
- `GET /api/capabilities` engine availability and curriculum
- `GET /api/curriculum` topic graph with prerequisites and support levels
- `POST /api/solve` solve with derivation and verification (plain text or LaTeX)
- `POST /api/convert-latex` editor LaTeX to plain syntax
- `POST /api/check-work` check student steps
- `POST /api/explore` sample an expression for graphing
- `POST /api/generate` and `POST /api/grade` exams with validated keys
- `GET /api/daily-challenge` deterministic daily question set
- `GET /api/prove/catalog` and `POST /api/prove` Lean theorems and checking
- `POST /api/pari` and `POST /api/gap` PARI/GP and GAP operations
- `POST /api/research/abc` and `POST /api/research/diophantine` labelled searches
- `GET /api/mastery/{user_id}` attempts, scores, recommendations
- `GET /api/killer-demo` the five demonstration problems

## Deployment

Production runs on Vercel under the utachi.website zone:

- Frontend: https://kakasha.utachi.website (Vercel project `kakasha`, root directory `frontend/`)
- Backend API: https://kakasha-api.vercel.app (Vercel project `kakasha-api`, root directory `backend/`, Python serverless entry in `backend/api/index.py`)
- Database: Neon Postgres via the `DATABASE_URL` environment variable on the backend project. Without it, the backend falls back to SQLite (locally, or `/tmp` on serverless).

Environment variables:

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | frontend project | Backend base URL baked in at build time |
| `DATABASE_URL` | backend project | Neon Postgres connection string |
| `CORS_ORIGINS` | backend project (optional) | Extra comma separated browser origins |
| `RATE_LIMIT_PER_MINUTE` | backend project (optional) | Per client request limit per minute, default 300, minimum 10. Process local, so each instance keeps its own counters |
| `TRUST_PROXY` | backend project (optional) | Set to `1` to key the rate limiter on the last `X-Forwarded-For` hop instead of the peer address. Only enable it when the backend is reachable solely through a proxy that sets that header, otherwise clients can spoof it. Off by default |

Redeploy after merging to main:

```
cd backend && vercel --prod
cd ../frontend && vercel --prod
```

The deployed API is the slim serverless build (see `backend/requirements.txt`): SymPy computation and Neon persistence work as on the server described above, while PARI/GP, GAP, Lean, and SciPy are not present in the function environment and report unavailable. Run the Docker or local install for the full engine set:

```
docker build -f backend/Dockerfile.full -t kakasha-backend:full backend/
docker compose -f docker-compose.yml -f docker-compose.full.yml up --build
```

`backend/Dockerfile.full` adds PARI/GP, GAP, and tesseract from Debian packages, plus a Lean 4 toolchain via elan (skip the download with `--build-arg INSTALL_LEAN=false`). To host it on a container platform, launch from that Dockerfile and set secrets, for example with Fly.io:

```
fly launch --dockerfile backend/Dockerfile.full --name kakasha-api
fly secrets set DATABASE_URL=... AUTH_SECRET=... CORS_ORIGINS=https://kakasha.utachi.website
fly deploy
```

Then set the frontend project's `NEXT_PUBLIC_API_URL` to the new backend URL and redeploy the frontend. Provisioning needs an account token for the chosen host; none is configured in this repository's development environment, so the Vercel deployment above remains the production path until a token is provided.

## License

MIT. See LICENSE.
