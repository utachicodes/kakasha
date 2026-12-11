# Kakasha

Kakasha is a mathematical intelligence workspace. You enter a problem, get a solution with a step by step derivation, and see how the result was verified. The same workspace covers tutoring, checking your own work, exploration graphs, generated exams, formal proofs in Lean, and a research laboratory for computational experiments.

The design rule is simple: a language model is never the source of mathematical truth. Computation is done by deterministic engines (SymPy and exact rational arithmetic in this release). Verification is done by an independent check whenever the operation allows one. Numerical agreement is labelled as numerical evidence, not as a proof. Formal proof status comes only from the Lean kernel.

## What it does

Solve mode handles symbolic simplification, expansion, factoring, differentiation (including second derivatives), indefinite and definite integrals, limits, equation solving (including equations typed with an equals sign), summations, first-order differential equations of the form dy/dx = f(x, y) with an optional initial condition, and matrix operations (determinant, inverse, rank, eigenvalues). Product rule differentiation and integration by parts produce traced derivations. Every antiderivative is checked by differentiating it. Definite integrals are cross-checked by independent numeric quadrature and labelled as numerical evidence. Finite sums are checked term by term exactly. ODE solutions are verified by substituting back into the equation. Every equation solution is checked by substitution. Every eigenpair is checked with the residual A v - lambda v.

The workspace input is a MathLive math editor with a symbol palette. Palette buttons insert fractions, roots, powers, subscripts, absolute values, factorials, Greek letters, constants, functions, and ready-made calculus templates (indefinite and definite integrals, derivative operators, summation, limit) at the cursor. An on-screen symbol keyboard is available, and the plain text mirror under the editor shows exactly what the engine receives. Editor LaTeX is converted on the backend (POST /api/convert-latex), so templates like a definite integral carry their bounds into the solver. Plain text input also accepts unicode symbols such as pi, theta, radical signs, superscript digits, factorial notation, and absolute value bars.

Learn mode shows the same derivation one step at a time.

Check my work compares your differentiation steps against the engine result and reports the first incorrect step. For a product, it identifies a missing product rule term by computing the exact difference between your answer and the correct derivative.

Explore samples an expression over an interval on the backend and draws the graph in the browser.

The exam generator builds multiple choice questions from parameters, computes the answer key with the engine, and uses computed wrong values as distractors. Grading returns the key and the verification evidence for each question, records attempts per topic, and suggests review topics from your mastery record.

The Prove mode lists Lean 4 theorems with candidate proofs. Asking Lean to check a proof returns `formal_proof_verified` only when a configured Mathlib project compiles the file with no errors and no `sorry`. When Lean is not installed on the server, the status is `unavailable` and nothing is claimed.

The research laboratory runs two labelled searches: abc triples with quality above 1 inside a bound, and Diophantine solutions of x^p + y^p = z^p inside a bound. Results are labelled as computational observations. A finite search is never presented as a proof or a disproof of a conjecture. The same panel also runs the installed PARI/GP binary (primality, exact factorization, polynomial discriminants, elliptic curve rank for y^2 = x^3 + ax + b) and the installed GAP binary (order and structure of symmetric, alternating, cyclic, and dihedral groups). Factorizations and discriminants are cross-checked in Python; elliptic curve rank is reported as single-engine output.

The curriculum panel lists topics from foundations to research level with prerequisites and an honest support level per topic: `supported`, `experimental`, or `unavailable`. Topics without a shipped solver say so.

## Verification statuses

| Status | Meaning |
| --- | --- |
| `exact_symbolic_verified` | An exact symbolic check passed, such as differentiating an antiderivative back to the integrand. |
| `numerically_checked` | Numeric samples agree within tolerance. Evidence, not a proof. |
| `formal_proof_verified` | The Lean kernel accepted the proof. |
| `unverified` | The engine could not establish the result. |
| `unavailable` | The required external engine is not installed. |

## Repository layout

```
backend/    FastAPI service: safe expression parser, SymPy solver, derivation builder, verifier, curriculum graph, assessment generator, check-my-work tutor, research searches, Lean adapter, SQLite store, tests
frontend/   Next.js and TypeScript workspace: sidebar layout with light/dark themes, MathLive math editor with symbol palette and on-screen keyboard, Solve, Learn, Check my work, Explore, Exam, Prove, Research modes (including PARI/GP and GAP panels), KaTeX rendering, SVG graphs from backend samples
lean/       Lean 4 plus Mathlib project skeleton with proved examples
docs/       Architecture notes
examples/   The five demonstration problems described in examples/killer_demo.json
docker-compose.yml
```

## Run it locally

Backend (Python 3.11 or newer):

```
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload --port 8000
```

With uv, from the repository root:

```
uv venv --python 3.12 .venv
uv pip install -p .venv/bin/python -e "backend[dev]"
```

Frontend (Node 20 or newer), in a second terminal:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. The frontend talks to http://localhost:8000 by default. Set NEXT_PUBLIC_API_URL if the backend runs elsewhere. CORS allows localhost:3000.

Docker, from the repository root:

```
docker compose up --build
```

This starts the backend on port 8000, the frontend on port 3000, PostgreSQL on port 5432, and Redis on port 6379. Inside Docker the backend uses PostgreSQL via DATABASE_URL. Outside Docker it falls back to SQLite (KAKASHA_DB path, default ./kakasha.db). Both stores keep the same tables and mastery queries.

## Try these

Integration by parts, verified by differentiation:

```
curl -s -X POST http://localhost:8000/api/solve -H "Content-Type: application/json" -d '{"expression":"x*exp(x)","operation":"integrate","variable":"x"}'
```

Eigenvalues with residual checks:

```
curl -s -X POST http://localhost:8000/api/solve -H "Content-Type: application/json" -d '{"operation":"matrix","matrix":[[2,1],[0,3]],"matrix_operation":"eigen"}'
```

Check a wrong product rule answer:

```
curl -s -X POST http://localhost:8000/api/check-work -H "Content-Type: application/json" -d '{"operation":"differentiate","expression":"x**2*sin(x)","variable":"x","steps":["2*x*cos(x)"]}'
```

Generate and grade an exam:

```
curl -s -X POST http://localhost:8000/api/generate -H "Content-Type: application/json" -d '{"topic":"calculus-1","difficulty":"easy","count":3,"seed":42}'
```

Definite integral from editor LaTeX, and a PARI/GP factorization:

```
curl -s -X POST http://localhost:8000/api/solve -H "Content-Type: application/json" -d '{"latex":"\\int_{0}^{1} x^{2} \\,dx","operation":"integrate","variable":"x"}'
curl -s -X POST http://localhost:8000/api/pari -H "Content-Type: application/json" -d '{"operation":"factorint","params":{"n":360}}'
```

Run the built in demonstration set:

```
curl -s http://localhost:8000/api/killer-demo
```

## Tests

Backend:

```
cd backend
python -m pytest tests -q
```

The suite covers integration by parts verification, product rule tracing, limit numerics, matrix inverse and eigenvalue residuals, rejection of unsafe input, check-my-work diagnosis, exam generation and grading, research search labelling, honesty of the Lean status, and curriculum support levels.

Frontend:

```
cd frontend
npm run build
```

## Lean setup (optional)

Install a Lean 4 toolchain (for example with elan). Core theorems in the catalog (commutativity of addition and multiplication on Nat, and the recursive sum identity) compile with the plain lean binary and need no Mathlib project; the adapter looks for a real toolchain binary under ~/.elan/toolchains/*/bin/lean or on PATH (the elan shim in ~/.elan/bin is ignored because it downloads on first use).

For the Mathlib theorems, set up the project in `lean/` with `lake build` once (this downloads Mathlib), then start the backend with KAKASHA_LEAN_PROJECT pointing at that project directory. Use the Prove mode or POST /api/prove with a theorem id. Without a lean binary the API reports the engine as unavailable and never marks a proof as verified.

PARI/GP is available with `brew install pari` on macOS (provides gp). GAP can be built from the official source tarball (gap-4.16.1-core.tar.gz from the gap-system GitHub releases): configure with GMP, make, and place the build tree at ~/gap-4.16.1 or put gap on PATH. SageMath is not installed by these steps and remains reported as unavailable; it is the only engine in the registry with no working local binary. None of these engines are bundled in the Docker images in this release: the backend image runs SymPy, and gp/gap/lean are detected on the host when present.

## API summary

| Route | Purpose |
| --- | --- |
| GET /health | Service status and SymPy version |
| GET /api/capabilities | Engine availability and curriculum |
| GET /api/curriculum | Topic graph with prerequisites and support levels |
| GET /api/curriculum/{topic_id} | One topic |
| POST /api/solve | Solve with derivation steps and verification (plain text or editor LaTeX) |
| POST /api/convert-latex | Convert editor LaTeX to plain syntax, with integral/summation/limit structure |
| POST /api/pari | PARI/GP: isprime, factorint, poldisc, ellrank |
| POST /api/gap | GAP: order and structure of standard group families |
| POST /api/check-work | Check student differentiation steps |
| POST /api/explore | Sample an expression for graphing |
| POST /api/generate | Generate an exam with engine computed keys |
| POST /api/grade | Grade answers, update mastery, return recommendations |
| GET /api/prove/catalog | Lean theorem catalog |
| POST /api/prove | Attempt formal verification with Lean |
| POST /api/research/abc | Search abc triples inside a bound |
| POST /api/research/diophantine | Search x^p + y^p = z^p inside a bound |
| GET /api/mastery/{user_id} | Attempts, scores, recent solves, recommendations |
| GET /api/killer-demo | The five demonstration problems |

## Roadmap

Shipped now: the verified SymPy core for calculus, algebra and linear algebra, traced product rule and integration by parts, definite integrals, summations, ODE solving, the MathLive editor with symbol palette and LaTeX conversion, check-my-work, validated exam generation for five generators, mastery tracking, the curriculum graph, labelled research searches, working PARI/GP and GAP adapters when their binaries are installed, the Lean adapter with core and Mathlib theorem catalogs, and PostgreSQL persistence when DATABASE_URL is set (SQLite otherwise).

Next, in order: power series operations, multivariate derivation tracing, statistics beyond exact binomial probabilities, bundling PARI/GP and GAP in the backend image, and a SageMath binary in the deployment image.

## License

MIT. See LICENSE.
