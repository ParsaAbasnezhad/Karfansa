# Control Center handoff

## Current architecture

- Official admin UI: native Django Admin at `/admin/` with Django Unfold
- Public site: `frontend/` on port `5173`
- Compose services: backend, frontend, db, redis, worker, beat
- Management app retained for RBAC profiles, roles, sessions, audit, and secured APIs
- Standalone React `admin-frontend` has been permanently retired

## Account entry

Authorized staff see a Control Center button on the account page. It opens
`VITE_DJANGO_ADMIN_URL` (default `http://127.0.0.1:8000/admin/`). Ordinary
users never see the control. Django staff authentication remains authoritative.

## Key files

1. `backend/config/settings/base.py` — Unfold theme and sidebar
2. `backend/apps/core/admin_dashboard.py` — real-data dashboard
3. `backend/apps/core/admin_navigation.py` — Persian sidebar groups
4. `backend/apps/management/` — security models, audit, RBAC helpers
5. `frontend/src/lib/control-center.ts` — public entry URL helper

See also `docs/django-admin-modernization-report.md` and
`docs/control-center-deployment.md`.
