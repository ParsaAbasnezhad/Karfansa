# Karfansa SEO implementation report

## Architecture

The public origin is configured by `SITE_URL` and is independent of the request Host header. Django serves `robots.txt`, a database-backed sitemap index, sitemap sections, an exact Google verification file, public HTML, and `/_seo/` metadata for SPA navigation. The HTML contains the page title, description, canonical, robots instruction, Open Graph/Twitter tags, JSON-LD and a visible Persian `<main>` with real page data before JavaScript executes. React replaces that initial content with the interactive view; both come from the same public models. Missing public detail URLs return HTTP 404. Private app routes get `noindex, nofollow` without public content.

The production backend image builds the Vite frontend in a Docker build stage and bundles `frontend_dist`. Django serves hashed assets, icons, the logo, offline assets and the service worker. The supplied Nginx example sends public HTML and SEO endpoints to Django, redirects HTTP/www to the canonical HTTPS host, and enables text compression. Its existing Admin and API locations remain in place. The development Compose stack still uses Vite, with SEO endpoints proxied to Django.

## Frontend shell integration correction

The development Compose backend selects `config.settings.development`, builds the Dockerfile `dev` stage, and bind-mounts `./backend` over `/app`. It therefore has no production Vite `dist/index.html`. pytest's former `DJANGO_SETTINGS_MODULE` entry could not override the Compose environment, so its SEO tests ran with development settings. pytest-django's test-environment setup also sets `DEBUG=False` by default, and the development settings had no `TESTING=True`; that made the old `DEBUG or TESTING` fallback unreachable. pytest now supplies `--ds=config.settings.test` explicitly. The SEO tests use a shared isolated fixture containing a real root element, a module script, a stylesheet, and matching hashed files. They no longer need a frontend build or an empty HTML fallback.

All server-generated public HTML reads the configured Vite index. The bundle loader rejects a missing or malformed index, non-versioned script/style references, and missing referenced assets. The production Docker build copies the entire `dist` directory from one frontend build stage into the backend image, sets `SEO_FRONTEND_INDEX_PATH=/app/frontend_dist/index.html`, and fails its build if the index is absent. Docker ignores any local `frontend_dist` and pytest artifacts in the backend build context, while the frontend context ignores local `dist`, so only the fresh build enters the image. Django's production system check raises `seo.E001` for an invalid bundle. The existing `/api/v1/health/ready/` endpoint adds `seo_frontend_bundle` in production and returns 503 if it is unusable; the production container health probe calls that readiness endpoint. Development keeps its existing liveness probe. Nginx proxies both page HTML and `/assets/` to that same backend image, so no separate frontend volume or independent static build is required.

The optional `KARFANSA_TEST_SQLITE=1` setting is for local tests when Compose is unavailable. Normal Docker tests continue to use PostgreSQL. SQLite cannot verify PostgreSQL JSON lookups, concurrent writes, seed safety, or Redis readiness.

The sitemap uses database queries with the existing publication selectors and explicit approval filters. It creates chunks of at most 10,000 entries (below both protocol limits), uses actual `updated_at`/publication dates when present, and performs no per-row lookup. It is intentionally uncached; publication, edit, expiry and deletion affect the next request without an invalidation race. Sitemap responses use `no-store`.

React's `SeoManager` updates one set of metadata tags on route changes. The transportation page's former separate metadata hook was removed to prevent duplicate canonical and JSON-LD tags. GA4/GTM are optional, mutually exclusive at runtime (GTM takes precedence), disabled in development, and gated by an explicit browser consent choice. Analytics sends only event names and pathnames, without query strings or form contents. The inquiry success path emits `generate_lead` without request text.

## Files

- Backend: `backend/apps/seo/{apps,bundle,catalog,checks,views}.py`, `backend/apps/core/{api,health}.py`, `backend/config/urls.py`, `backend/config/settings/{base,production,test}.py`, `backend/healthcheck.py`, `backend/Dockerfile`, `backend/.dockerignore`, `backend/pyproject.toml`, `backend/tests/{conftest,test_project_integrity,test_seo}.py`.
- Frontend: `frontend/src/seo/*`, `frontend/src/app/App.tsx`, public detail image components in `frontend/src/features/{services,directory,analysis,provinces}`, `frontend/src/features/inquiries/CollaborationRequestDialog.tsx`, `frontend/src/features/transportation/TransportationCompanyDetailPage.tsx`, `frontend/src/features/search/SearchPage.tsx`, `frontend/src/styles/base.css`, `frontend/vite.config.ts`.
- Deployment: `.env.example`, `backend/.env.example`, `frontend/.env.example`, `docker-compose.yml`, `deploy/nginx/control-center.conf.example`.
- No model changes or migrations were needed. The existing analysis report SEO title and description fields are used.

## Verification performed

- Django system check: passed.
- Migration dry run: no changes detected; the local PostgreSQL history check could not authenticate.
- All 11 new SEO tests passed on an isolated SQLite database. The final SEO plus legacy news regression subset passed all 17 tests, including a Persian slug that is encoded once.
- Full backend suite on isolated SQLite: 244 passed, 8 failed. Five failures involve PostgreSQL-specific JSON/concurrency operations or the unavailable Redis/PostgreSQL services. Three legacy route failures exposed by the first catch-all implementation were fixed and rerun successfully in the final 17-test subset. The full suite has not been rerun against PostgreSQL.
- Frontend TypeScript check: passed. New SEO/analytics tests: 3 passed. The first full frontend run in parallel with the backend suite had 142 passes and 23 timeouts under CPU contention; a single-worker rerun passed all 165 tests in 34 files.
- Headless Chrome loaded the built HTML, JavaScript, CSS, logo, icon and fonts from the local Django server. The initial source contained one canonical and one JSON-LD block; HTTP checks returned 200 for home, robots and the service worker, and 404 for a missing company after the temporary SQLite database was migrated. No deployment browser audit or Lighthouse score was collected.
- Production frontend build: passed. The main JavaScript chunk fell from about 632 KB to 141 KB, and the main CSS chunk from about 413 KB to 164 KB, by lazy loading routes. These are build artifact sizes, not LCP/INP/CLS measurements.

### Shell correction verification (2026-12-05)

- Isolated SEO and production-settings tests: 20 passed, including a run with the Compose `DJANGO_SETTINGS_MODULE=config.settings.development` environment, production bundle success/failure, and the production system check.
- Local full backend run with opt-in SQLite: 255 passed, 5 failed, 40 warnings. The failures are the existing PostgreSQL JSON lookup, two PostgreSQL-only seed tests, a concurrent gallery write that SQLite locks, and Redis readiness without a Redis server. Docker CLI and PostgreSQL/Redis were unavailable in this tool environment, so a PostgreSQL full-suite result remains a deployment gate.
- Frontend: TypeScript check passed; all 165 tests passed in 34 files; production Vite build passed.
- `manage.py check` and `makemigrations --check --dry-run` passed under test settings. `manage.py check --deploy --fail-level WARNING` passed under production settings using the actual built Vite `dist/index.html`.
- Django loaded that real Vite index, served all 10 assets referenced by it with HTTP 200, rendered the home page with one title and canonical plus visible main content, and returned 404 for a missing company.
- Headless Chrome loaded the Django-served production HTML and requested 9 JavaScript and 2 CSS assets with HTTP 200. The resulting DOM retained Persian language metadata and a canonical link. This was a local SQLite smoke check, not a deployed VPS or Lighthouse measurement.

## Remaining limits

The repository has a development Compose file and an example Nginx config, but no production Compose deployment or live certificate configuration. End-to-end verification on `karfansa.ir`, a real PostgreSQL/Redis deployment, Google ownership verification, GA4/GTM delivery, Lighthouse field metrics and Docker health checks require the target environment. The backend's asset endpoint is self-contained; a CDN or Nginx static file mount can later reduce load on Gunicorn. Image uploads already accept optimized formats, but automatic AVIF conversion and responsive variants were not introduced because they need storage and migration planning. The current visual React pages remain client rendered; the server HTML provides the same public core content and metadata for crawlers and no-JS visitors.
