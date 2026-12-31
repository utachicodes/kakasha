# kakasha — agent rules (workspace stub, 2026-12-13; replace as repo grows its own)

Math workspace. **No LLM does arithmetic** — deterministic engines only
(SymPy, exact rationals, PARI/GP, GAP, Lean). Numerical agreement is
labelled evidence, never proof. See `README.md`, `docs/ARCHITECTURE.md`.

## Verify
- Backend (Python 3.12): install `pip install -e "backend[dev]"` in a venv,
  then from repo root run `ruff check backend/app backend/tests` and
  `cd backend && python -m pytest tests -q` (activate the venv first).
- Frontend (Node 22 / Bun): `cd frontend && bun install --frozen-lockfile`,
  then `bun run lint`, `bunx tsc --noEmit`, `bun run test`, and `bun run build`.
- Full stack: `docker compose up --build` (slim) — external engines absent there.

## Rules
- Branch + PR; never push `main`. Keep solver logic engine-pure; label every
  result with its verification evidence. Add tests with behavior changes. No secrets in repo; DB via `DATABASE_URL`,
  SQLite fallback via `KAKASHA_DB`.
