# Karfansa Control Center deployment and recovery

The official administrative interface is native Django Admin at `/admin/`,
styled with Django Unfold. There is no separate React admin SPA. PostgreSQL
holds users, grants, sessions and audit events; Redis supplies login throttling,
dashboard caches and Celery health counters.

## Local development

1. Create a local `.env` with `scripts/setup.ps1` if one does not exist. This
   generates new development secrets. Never run the script with `-Force`
   against an existing database because that changes its configured password.
2. Start the Compose project with `docker compose up --build -d`.
   The public site is on `http://localhost:5173` and Django Admin (Control
   Center) on `http://127.0.0.1:8000/admin/`.
3. Run `docker compose exec backend python manage.py migrate` without resetting
   the database. Existing application tables and records are preserved.
4. Bootstrap an existing trusted Django superuser using
   `docker compose exec backend python manage.py bootstrap_management_admin --email <address>`.
   The command provisions the management profile for password-only
   authentication, clears any prior TOTP/recovery material, and seeds default
   role templates. It does not change the administrator password.
5. Open `/admin/` and sign in with email and password only. MFA/TOTP is not
   part of Control Center login.

Run `scripts/check.ps1` for the full container quality gates.

## Production boundary

Use `config.settings.production` and a unique, long production
`DJANGO_SECRET_KEY`. Set `DJANGO_ALLOWED_HOSTS` to the actual public hosts.
Control Center authentication is always password-only; leftover
`MANAGEMENT_MFA_REQUIRED` environment values are ignored.
Set `DJANGO_CSRF_TRUSTED_ORIGINS` to exact HTTPS origins. Set
`MANAGEMENT_TRUSTED_PROXY_IPS` only to the immediate proxies allowed to supply
client IPs. Keep the database, Redis and Django ports private.

Serve Django Admin on the same trusted HTTPS origin as the API (or a dedicated
admin host that proxies only `/admin/` and required static/media). Do not
expose private verification media without authenticated staff sessions.

The public frontend Control Center button uses `VITE_DJANGO_ADMIN_URL`
(defaults to `/admin/` on the Django host). Ordinary users never see the
button; server-side `is_staff` / permission checks remain authoritative.

## Release, data integrity and rollback

Before each release, take a consistent PostgreSQL backup and a backup of
private media. Verify a restore into a separate database. Run
`python manage.py migrate --plan`, then apply only reviewed, non-destructive
migrations. Deploy the backend together with the public frontend, then check
admin login, permission enforcement, CRUD, uploads, audit records and the
dashboard.

If the release fails, switch the reverse proxy back to the previous backend
image. Do not blindly reverse migrations containing irreversible data moves.
Never run `docker compose down -v` against production or shared development
data volumes.

## Recovery

Use `recover_management_admin` / `bootstrap_management_admin` for staff profile
recovery. Django Admin password resets follow standard Django staff procedures
(`changepassword` or the admin user change form). Audit events remain
append-only.
