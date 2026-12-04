# Full-system stability audit progress

## Phase 0 — Continuation inventory (2026-12-03)

### Completed

- Inspected the worktree and confirmed substantial, uncommitted changes from the
  interrupted audit across account/authentication, business registration,
  transportation registration, APIs, frontend wizards, and regression tests.
- Read the existing business and transportation registration documentation,
  new `backend/tests/test_business_stability.py`, and the account Admin and
  admin-security files the previous agent was inspecting.
- Confirmed Docker 29.9.1 and Compose v5.6.0 are available, the Compose
  configuration validates, and all six application services are running and
  healthy (database, Redis, backend, worker, beat, frontend).
- Confirmed the source tree did not contain a prior full-system audit report
  or progress/handoff document.

### Prior work status

- **Partially implemented, not yet validated end-to-end:** uncommitted changes
  touch 45 tracked files, with new account normalization/OTP modules and
  stability tests. They cover authentication, ownership/identity recovery,
  registration flows, suspension, API permissions, frontend persistence, and
  regression cases. Do not treat these changes or tests as completed until
  reviewed and run.
- **Still to inspect:** the account/admin/security changes and the rest of the
  modified code, especially transaction boundaries, object-level access,
  database constraints, frontend/API contract parity, and administrative
  review workflows.
- **No full audit report existed** at continuation start; this document is the
  persistent handoff for subsequent phases.
- **Media preservation:** the initial `git status --short` showed three
  untracked media paths and no tracked media deletions. Preserve all media and
  any later-observed tracked deletions; never clean up generated/test media as
  part of this audit.
- **Docker blocker:** none for Compose availability. Browser-runner availability
  has not yet been established.

### Initial test evidence

- No full-system tests have been run in this continuation yet.
- Existing Compose services report healthy, but that is not a substitute for
  running tests against the current worktree.

### Remaining tasks

- Review every relevant existing diff and the account Admin/security behavior.
- Run backend unit/integration suites against Compose PostgreSQL and Redis;
  investigate and fix failures caused by the current changes.
- Run frontend tests, typecheck, lint, and production build; review relevant
  failures and fix regressions without unrelated changes.
- Run the repository's actual Compose/browser integration tests if present and
  the required browser runtime is available.
- Verify account authentication and account management, organization ownership
  and identity switching, company/individual/transport registration and wizard
  persistence/validation, suspended-account restrictions, rate limiting,
  moderation actions, object permissions, database integrity, and API/client
  integration.
- Update this document after each completed phase, then publish
  `docs/full-system-stability-audit.md` with findings, fixes, evidence, and
  explicit blockers.

### Exact next steps

1. Finish reviewing changes in the account/authentication, organization,
   individual-business, transportation, shared API, and frontend modules.
2. Discover the intended Compose/browser test commands and browser availability.
3. Execute focused regression tests first, then the complete supported suites;
   record exact outcomes and fix verified regressions.
4. Perform end-to-end checks for the listed registration and ownership flows.
5. Record each phase's results here and write the final audit report.

### Current blockers

- None established for Docker/Compose testing.
- The database contents are persistent; tests must use an isolated test
  database and must not reset or delete application data.
- Browser test availability is not yet established.

## Phase 1 — Review and security fixes (2026-12-03)

### Completed

- Reviewed account/OTP and password flows, account and group administration,
  organization access and moderation, individual/company/transport registration,
  API scope checks, and frontend identity/wizard persistence.
- Confirmed business drafts and identity data persist through authenticated
  APIs rather than browser storage; verified wizard step validation and server
  submission gates against current tests.
- Fixed an OTP brute-force race in `apps/accounts/otp.py`: the attempt counter
  was incremented only after a failed comparison, allowing concurrent guesses
  to pass the pre-check together. Verification now atomically reserves each
  attempt before comparing the code. Added a 32-thread regression test proving
  only the configured maximum reaches the constant-time comparison.
- Preserved the existing security changes that restrict delegated Django Admin
  privilege assignment and serialize admin login rate counting. Existing
  targeted admin-security tests are included in the passing backend suite.
- Updated existing test fixtures/expectations for hashed OTP challenges,
  membership revocation, and verified-company inquiry scope; kept the
  application behavior and security controls intact.

### Modified in this phase

- `backend/apps/accounts/otp.py`
- `backend/tests/test_auth_concurrency.py`
- `backend/apps/accounts/models.py` (removed a trailing blank line)
- `docs/full-system-audit-progress.md`
- `docs/full-system-stability-audit.md`

### Validation

- Full backend suite: **245 passed**, 40 warnings, isolated PostgreSQL test DB,
  test-mode in-memory cache/email backends, and temporary `MEDIA_ROOT`.
- Full frontend suite, single worker: **157 passed** across 33 files. Two
  intermittent failures seen under default parallel execution passed when
  rerun individually; the serialized full run passed.
- Focused account/OTP concurrency tests: **8 passed**; the final isolated
  concurrency regression test also passed.
- Focused account/business wizard integration tests: **24 passed**.
- Frontend production build (including TypeScript build): passed.
- Django system check: passed; migration check: **no changes detected**.
- Targeted ESLint on changed frontend account/business/API files: passed.
- `git diff --check`: passed; no tracked deletions were present or restored.
- Full ESLint remains blocked by **7 errors in untouched files**:
  `ContactPage.tsx`, `directory/shared.tsx`,
  `EconomicStatistics.tsx`, and `IndustriesPage.tsx`. Their warnings/errors
  were not changed as unrelated to this audit.
- Targeted Ruff found four `RUF001` ambiguous-character warnings in existing
  Persian Admin labels and one test-style warning; the test warning was fixed.
  The Admin label findings are Unicode false positives and were not altered.
- Compose backend, frontend, database, and Redis report healthy; worker and
  beat are running. No Playwright/Cypress/WebDriver test files or frontend
  browser-runner dependency were found, so real-browser workflows could not
  be executed. Component tests use Vitest/jsdom only.

### Preservation and handoff

- Existing uncommitted changes and media remain in place; no database,
  tracked deletion, or media file was removed. The test run left the current
  media paths visible in `git status`; their provenance was not assumed.
- No commit or push was made.

### Remaining tasks / exact next steps

1. If a browser runner is introduced or made available, exercise real-browser
   login/OTP, identity switching, company/individual/transport draft recovery,
   upload, submission, and suspended-company restrictions.
2. Resolve or formally accept the unrelated full-ESLint baseline errors in
   the four files above; do not broaden this audit by changing them silently.
3. Before any media cleanup, identify the origin and ownership of each
   untracked media path; preserve them unless the owner explicitly approves
   removal.

### Current blockers

- No browser-test harness or browser integration tests are present in the
  repository/container. Browser UX and responsive behavior remain unverified.
- Full ESLint does not pass due to the pre-existing, untouched errors listed
  above; the changed frontend scope passes targeted lint.
