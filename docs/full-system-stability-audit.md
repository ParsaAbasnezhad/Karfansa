# Full-system stability audit

**Status:** Completed for available automated test coverage; real-browser
validation remains unavailable. No commit or push was made.

## Scope

Reviewed authentication and account management, ownership and switching of
business identities, company and individual registration, transportation
registration, wizard draft persistence and validation, suspended-company
restrictions, rate limiting, administrative approval/moderation, object-level
permissions, database/migration integrity, and frontend/backend integration.
The audit continued the existing uncommitted work and did not revert or clean
up prior changes.

## Findings and fixes

- **Concurrent OTP guesses could exceed the configured verification-attempt
  limit.** The attempt counter previously incremented after the code comparison,
  so simultaneous wrong guesses could all pass the initial limit check.
  Verification now atomically increments/reserves an attempt before comparing
  the code. Added a concurrent regression test that confirms only the configured
  maximum reaches the constant-time comparison.
- **Delegated Django Admin privilege changes and login throttling** were
  reviewed alongside the existing audit changes. Non-superuser access to
  privileged user/group controls is restricted, privilege elevation is
  guarded, and admin login counting uses atomic cache operations.
- **Registration, identity scope, moderation, and client/server parity** were
  exercised through backend and wizard tests. Existing audit changes enforce
  ownership-scoped access, prevent editing pending/suspended registrations,
  require valid identifiers and verified contact details, and block submission
  until required information/documents are complete.
- Test fixtures were aligned with hashed OTP challenges, revoked membership
  behavior, and verified-organization prerequisites. No application behavior
  was weakened to make the tests pass.

## Verification

| Check | Result |
|---|---|
| Full backend suite, isolated PostgreSQL test database | **245 passed** |
| Full frontend Vitest suite, serialized | **157 passed** (33 files) |
| Focused account/OTP concurrency suite | **8 passed**; final concurrency test **1 passed** |
| Focused account and business wizard tests | **24 passed** |
| Django system check | Passed; no issues |
| Migration consistency | No changes detected |
| Frontend typecheck and production build | Passed |
| ESLint on changed frontend account/business/API files | Passed |
| Full frontend ESLint | **Blocked by 7 errors in untouched files** |
| Compose runtime | Backend, frontend, DB, Redis healthy; worker and beat running |
| Browser end-to-end | **Not run**; no browser test files or browser runner dependency found |
| Whitespace / tracked deletion check | `git diff --check` passed; no tracked deletions |

The full backend run emitted 40 existing Django/Ninja deprecation warnings.
The test settings use in-memory cache and email backends; Redis was available
as a healthy Compose service but was not the cache backend for this run.
Default-parallel Vitest runs produced different single-test timing/selector
failures on successive runs; the affected tests passed in isolation and the
complete serialized run passed. Full ESLint failures are in
`frontend/src/features/about/ContactPage.tsx`,
`frontend/src/features/directory/shared.tsx`,
`frontend/src/features/provinces/EconomicStatistics.tsx`, and
`frontend/src/features/provinces/IndustriesPage.tsx`; these files are outside
the current modified frontend scope and were not changed.
Targeted Ruff also reported four `RUF001` ambiguous-Unicode false positives in
Persian Admin labels; a separate test-style finding was corrected.

## Limitations and follow-up

- No Playwright, Cypress, or WebDriver test harness was present. Vitest uses
  jsdom, so real-browser rendering, keyboard/screen-reader behavior, and
  responsive layouts remain unverified. When a browser runner is available,
  exercise login/OTP, identity switching, all three registration flows,
  persistent draft recovery, document/image upload, submission, and suspended
  company restrictions.
- Resolve or explicitly accept the unrelated full-ESLint failures before
  treating repository-wide lint as green.
- Untracked media paths and all existing worktree changes were preserved.
  Establish provenance and ownership before considering any cleanup.
- No commit or push was made.
