# Karfansa Django Admin Modernization Report

Date: 2026-11-29  
Status: Implemented locally; **not committed / not pushed** (awaiting manual review)

## Summary

The standalone React Control Center (`admin-frontend`) has been permanently retired.
Native Django Admin at `http://127.0.0.1:8000/admin/`, styled with Django Unfold
`0.110.1` on Django `5.2.x`, is now the sole official Karfansa Control Center.

## Deleted files and directories

- Entire directory: `admin-frontend/` (Vite SPA, Dockerfile, Playwright e2e, Vitest suite, `dist/`)
- Compose service removed: `admin_frontend` (port `5174`)
- Compose volume removed: `admin_frontend_node_modules`
- Obsolete nginx example rewritten: `deploy/nginx/control-center.conf.example`

No `docker compose down -v` was run. PostgreSQL volume `pgdata`, media files, and
historical migrations were preserved.

## Modified / added files (high level)

### Removal & wiring

- `docker-compose.yml` — dropped `admin_frontend`; frontend env now uses `VITE_DJANGO_ADMIN_URL`
- `.env.example`, `frontend/.env.example` — replaced `VITE_ADMIN_FRONTEND_URL`
- `scripts/check.ps1` — removed console SPA quality gates; added Django `check`
- `scripts/up.ps1` — prints Control Center URL
- `frontend/src/lib/control-center.ts` — opens native `/admin/`
- `frontend/src/vite-env.d.ts`, `frontend/src/features/account/AccountPage.test.tsx`
- `backend/config/settings/development.py` — CSRF origins no longer include `:5174`
- `docs/control-center-deployment.md`, `docs/control-center-handoff.md`, `README.md`

### Unfold Control Center

- `backend/config/settings/base.py` — Karfansa blue palette, light/dark toggle, Persian sidebar navigation callback, admin login throttle middleware
- `backend/apps/core/admin_navigation.py` — Persian grouped sidebar (permission-aware)
- `backend/apps/core/admin_dashboard.py` — real ORM metrics, trends, verification distribution, activity timeline, health probes, quick actions
- `backend/templates/admin/index.html` — dashboard layout
- `backend/apps/core/static/core/admin/karfansa-admin.css` — enterprise blue/navy RTL theme
- `backend/apps/core/static/core/admin/dashboard.js` — Chart.js series for expanded dashboard
- `backend/apps/management/admin.py` — ModelAdmins for profiles, roles, grants, sessions, immutable audit
- `backend/apps/management/admin_security.py` — admin login rate limit + privilege-escalation guards
- `backend/apps/core/admin.py` — audit events on create/update/delete
- `backend/apps/accounts/admin.py` — delegated-admin superuser protection
- `backend/apps/transportation/admin.py` — image previews + editable gallery inline
- `backend/apps/advertising/admin.py`, `backend/apps/analysis/admin.py` — image previews
- App `verbose_name` Persian labels for major apps
- `backend/tests/test_admin_console.py` — updated for expanded dashboard cards

## Removed dependencies and services

| Item | Status |
|---|---|
| React `admin-frontend` package / Node service | Deleted |
| Port `5174` mapping | Removed |
| `VITE_ADMIN_FRONTEND_URL` | Replaced by `VITE_DJANGO_ADMIN_URL` |
| Compose healthcheck for admin SPA | Removed |

## Preserved backend functionality

Kept intentionally (not React-only UI glue):

- `apps.management` models: `AdminProfile`, `AdminRole`, assignments, object grants, sessions, append-only `AdminAuditEvent`
- Management auth/security/health/resource APIs under `/api/v1/management/` (still available for secured tooling and existing RBAC tests)
- Password-only administrator authentication (no mandatory MFA/TOTP)
- Argon2 password hashing
- Management host middleware, CSRF enforcement on management mutations
- Bootstrap / recover management admin commands
- Role templates and permission helpers
- Private verification document storage and existing ModelAdmin document access controls
- All business apps, public APIs, Celery tasks, Redis caching, PostgreSQL data

The Market module remains retired (prior work); it was not restored.

## Security and RBAC integration

- Django Admin uses staff session auth + CSRF; password hashing unchanged (Argon2)
- `AdminLoginThrottleMiddleware` rate-limits `POST /admin/login/`
- `KarfansaModelAdmin` writes `AdminAuditEvent` rows for create/save/delete
- Delegated staff cannot view/change/delete superusers or grant `is_superuser`
- Superuser privilege fields are readonly for non-superusers
- Sidebar items are permission-gated; dashboard analytics require view perms (or superuser)
- Management audit events remain immutable in admin (no add/change/delete)
- Public Control Center button remains gated by `control_center_access` from `/auth/me`; server-side staff checks remain authoritative

## Django Admin customization details

- Unfold theme colors: primary `#2563EB` / `#1D4ED8`, navy `#0F172A`, soft `#EFF6FF`, muted `#64748B`
- Persian UI (`LANGUAGE_CODE=fa`) with RTL layout and Vazirmatn
- Collapsible Persian sidebar groups matching the requested IA
- Dashboard: live counts, registration/publication trends, verification distribution, review trends, province distribution, quick actions, recent audit timeline, Backend/PostgreSQL/Redis/Celery health
- ModelAdmins retain list/filter/search/autocomplete/inlines/actions; image previews for transport, ads, analysis, organizations/services (existing + extended)

## Database migration status

- `manage.py check` — no issues
- `makemigrations --check --dry-run` — no changes detected
- No new schema migrations required for this retirement
- Existing PostgreSQL data and `pgdata` volume preserved

## Actual test results

| Gate | Result |
|---|---|
| Django system check | Pass (0 issues) |
| Migration consistency | Pass (no pending) |
| Backend pytest | **203 passed** |
| Frontend AccountPage + provinces vitest | Pass (19) |
| Full frontend vitest (earlier run) | 114 passed / 1 flaky provinces (re-run pass) |
| Frontend production build | Pass (`vite build`) |
| Docker Compose config | Pass (`docker compose config`) |
| Stack without admin SPA | Healthy: db, redis, backend, worker, beat, frontend |

## Browser verification results

Performed against the live Compose environment:

1. `/admin/login/` — Unfold branded Persian login (مرکز کنترل کارفنسا)
2. Staff login with `e2e-admin@example.test` — succeeded
3. Dashboard — real metric cards, health indicators (Backend/PostgreSQL/Redis/Celery سالم), charts, quick actions, Persian RTL sidebar groups
4. `/admin/transportation/transportcompany/` — changelist with filters, search, add action, existing record visible
5. Unauthorized anonymous access redirects to login (Django Admin default)

## Remaining limitations

- Management JSON APIs under `/api/v1/management/` remain for RBAC/tooling/tests; they are no longer backed by a React SPA. A future cleanup can prune purely resource-CRUD routes after consumers are confirmed gone.
- Some admin column labels still fall back to English model `verbose_name`s where models were not fully localized.
- Login form still shows Django’s English “Email” label for `USERNAME_FIELD` while password is Persian.
- Dashboard health for Celery reports “configured” via broker settings rather than a live worker ping (avoids expensive inspect on every dashboard load).
- Historical docs such as `docs/market-removal-report.md` still mention the retired SPA in past-tense change logs; active runbooks were updated.
- README historically described phase-1 scaffolding; it was patched to point at the Control Center, but broader README refresh remains optional.

## Exact Docker commands to start the updated platform

```powershell
cd c:\karfansa
.\scripts\setup.ps1          # only if .env is missing; do not -Force against existing DB
docker compose up --build -d --remove-orphans
docker compose exec backend python manage.py migrate --noinput
# optional staff bootstrap (does not reset password):
# docker compose exec backend python manage.py bootstrap_management_admin --email you@example.com
```

URLs:

- Public site: `http://localhost:5173`
- Control Center: `http://127.0.0.1:8000/admin/`
- API docs (dev): `http://localhost:8000/api/v1/docs`

Quality gates:

```powershell
.\scripts\check.ps1
```

## Architecture after retirement

```
Public React frontend  →  Django/Ninja API
                       ↘  /admin/ (Unfold Control Center)
Django backend         →  PostgreSQL + Redis + Celery worker/beat
```

No React admin SPA remains in the active runtime or Compose graph.
