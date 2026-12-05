# SEO production checklist

## Docker validation on the host

Run these from the repository root with Docker available. The current Compose file uses the development backend stage; pytest selects `config.settings.test` and creates its own PostgreSQL test database. Leave `KARFANSA_TEST_SQLITE` unset for this verification.

```sh
docker compose up -d --build
docker compose ps
docker compose exec backend python manage.py check
docker compose exec backend python manage.py makemigrations --check --dry-run
docker compose exec backend python -m pytest tests/test_seo.py -q
docker compose exec backend python -m pytest -q
```

## Build and deploy

- [ ] Build from the repository root with `docker build --build-context frontend=./frontend -f backend/Dockerfile --target prod -t karfansa-backend:seo ./backend`. Supply `--build-arg VITE_GTM_ID=...` or `--build-arg VITE_GA_MEASUREMENT_ID=...` only when analytics is wanted. No identifier is included by default.
- [ ] Deploy that `prod` backend image as one unit. Its `/app/frontend_dist/index.html` and `/app/frontend_dist/assets/` come from the same Vite build. Do not mount a different frontend `dist` or an old `/assets/` directory over the image. The development Compose backend uses the `dev` stage and intentionally has no bundled Vite index.
- [ ] Set production `DJANGO_SETTINGS_MODULE`, long `DJANGO_SECRET_KEY`, database/Redis variables, `DJANGO_ALLOWED_HOSTS`, trusted CSRF origins, `SITE_URL=https://karfansa.ir`, and `SEO_INDEXING_ENABLED=true`. Do not commit actual values. The image's default `SEO_FRONTEND_INDEX_PATH` is `/app/frontend_dist/index.html`.
- [ ] Run `python manage.py check --deploy --fail-level WARNING` inside the deployed production image. A missing or inconsistent Vite bundle must fail with `seo.E001`. Check `/api/v1/health/ready/`: it must return 200 with `seo_frontend_bundle: ok`; a missing index or referenced asset must return 503. The production container health probe uses this readiness endpoint.
- [ ] Route the apex HTTPS host through the supplied Nginx pattern. Verify `www` and HTTP redirect to `https://karfansa.ir` without loops. Confirm media and Django static directories are exposed by the production host and served with correct access rules.
- [ ] Run `python manage.py collectstatic --noinput` and mount its `STATIC_ROOT` at `/srv/karfansa/staticfiles/` for Nginx. Mount the existing public `MEDIA_ROOT` at `/srv/karfansa/media/`; keep `PRIVATE_MEDIA_ROOT` separate. Check backend, database, Redis and worker health. The current repository has no production Compose file; adapt the existing production deployment without replacing volumes or changing authentication.
- [ ] Confirm `/assets/...`, `/sw.js`, `/manifest.webmanifest`, `/icons/...` and `/img/hero.jpg` return 200. The branded root SVG is served by Django too.
- [ ] Confirm every module script, module preload and stylesheet URL in the returned page loads with HTTP 200 from the same build. The supplied Nginx configuration proxies page HTML and `/assets/` to the backend; do not route public pages to an SPA fallback.

## Crawl and indexing

- [ ] `curl -i https://karfansa.ir/robots.txt` returns `text/plain` with the sitemap line.
- [ ] `curl -i https://karfansa.ir/sitemap.xml` returns `application/xml`; inspect each referenced chunk and validate XML. Check that expired, suspended, draft and private content is absent.
- [ ] Request public details with JavaScript disabled. Confirm a unique title, description and canonical, Persian main content, JSON-LD, relevant links and HTTP 200. Request missing or removed details and confirm HTTP 404.
- [ ] Check filtered/search URLs, private pages and staging for `noindex`; confirm protected API/Admin routes still enforce their existing authorization.
- [ ] Complete one Google verification method and submit the sitemap in Search Console. Request indexing for important published URLs.

## Privacy and performance

- [ ] Check analytics scripts do not load before consent, in development, or without a valid ID. Use one delivery path (GTM or direct GA4) and disable duplicate automatic SPA page views in Google settings.
- [ ] Check CSP at the edge for selected Google domains. Verify no query string, email, phone or inquiry message appears in analytics payloads.
- [ ] Run Lighthouse and field monitoring on the deployed home, listing and detail pages. Record LCP, INP and CLS against the targets of 2.5 s, 200 ms and 0.1. Build sizes alone do not establish these results.
- [ ] Inspect real image sizes and consider responsive variants/AVIF in the media pipeline after measuring LCP and bandwidth.
