# kakasha — agent rules (workspace stub, 2026-12-13; replace as repo grows its own)

Math workspace. **No LLM does arithmetic** — deterministic engines only
(SymPy, exact rationals, PARI/GP, GAP, Lean). Numerical agreement is
labelled evidence, never proof. See `README.md`, `docs/ARCHITECTURE.md`.

## Verify
- Backend: `cd backend && python3 -m pytest tests -q` (locally need the venv:
  from repo root `.venv/bin/python -m pytest backend/tests -q` — system
  python3 lacks the deps and fails collection)
- Frontend: `cd frontend && npm run build` · lint: `cd frontend && npm run lint`
- Full stack: `docker compose up --build` (slim) — external engines absent there.

## Rules
- Branch + PR; never push `main`. Keep solver logic engine-pure; label every
  result with its verification evidence. No frontend tests exist yet — add
  tests with behavior changes. No secrets in repo; DB via `DATABASE_URL`,
  SQLite fallback via `KAKASHA_DB`.
