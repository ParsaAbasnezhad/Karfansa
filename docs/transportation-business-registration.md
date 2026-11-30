# Transportation business registration

## Architecture audit

The existing business account is a session-selected `Organization` or individual
`SellerProfile`. `OrganizationMember` holds active membership and role; one user
can belong to multiple organizations. The business API and dashboard already
provide identity switching, company creation, profile editing, document upload,
verification review, membership management, and inquiry counts. Transportation
directory entries live in `TransportCompany`, with a nullable one-to-one
`organization` link. Transport modes, vehicle types, service provinces, and
origin/destination countries are relational tables.

`TransportCompany` currently repeats legal name, registry IDs, address,
contacts, logo, and cover from `Organization`. For a linked business,
`Organization` is the legal identity and source of truth for registration and
membership. The transportation row is the specialist public profile; changes to
the repeated fields must be synchronized through one service and reviewed
before publication. Existing unlinked transportation rows retain their IDs,
slugs, images, and URLs. An account match by name, phone, or email never proves
ownership.

The gallery uses `TransportCompanyImage` with three ordered slots, private
filesystem storage, per-image moderation, Pillow content checks, WebP output,
and owner-scoped authenticated downloads. Only approved gallery images have a
public download endpoint. `VerificationDocument` uses private filesystem
storage and a generic owner relation; its access checks and audit trail are
part of the existing business system.

The unified `ProductInquiry` model already accepts a `transport_company`
target. Its create endpoint resolves the public transportation company and
requires an attached organization so there is an authorized inquiry recipient.
The public directory, detail API, Django views, and homepage selector share the
transportation selectors. Publication decisions must therefore be enforced in
those selectors and in inquiry target resolution.

## Registration invariants

1. Account registration does not require company data. A signed-in user creates
   a draft in the existing business dashboard and chooses the active
   organization through the existing identity switcher.
2. An `Organization` owns registry identity, contact and location data,
   verification status, and membership. A linked `TransportCompany` owns
   transportation modes, fleet/equipment types, coverage, capabilities, and
   gallery images.
3. Drafts can be incomplete. Submission and staff approval must invoke the
   same server-side completeness rules under a database transaction.
4. A registrant's membership role does not establish legal ownership.
   Representative identity and proof of authorization are private review data.
5. Only staff change approval state. Approval, rejection, suspension, and
   reactivation require a reviewer, timestamp, reason when rejected, and audit
   record. Suspended and pending companies cannot receive new inquiries.
6. Public serializers must contain only approved business information. Personal
   ID numbers, proof documents, and private review details stay outside public
   schemas and public media storage.

## API contract

The transportation registration API is mounted at
`/api/v1/transport-companies`. It uses the existing authenticated business
session, active organization, CSRF protection on writes, and organization role
checks. The paths below are relative to that prefix.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/my-profile/` | Create a transportation draft for the active organization. |
| `GET`, `PATCH` | `/my-profile/` | Resume or save the active organization's draft and proposed changes. |
| `GET` | `/my-profile/completion/` | Get authoritative percentage, missing field keys, and submit eligibility. |
| `POST` | `/my-profile/submit/` | Submit or resubmit after server validation. |
| `POST` | `/my-profile/media/{logo|cover}/` | Upload optimized company media. |
| `GET` | `/my-profile/media/{logo|cover}/file/` | Authenticated preview of proposed media. |
| `GET`, `POST` | `/my-profile/documents/` | List or upload private verification documents. |
| `GET` | `/my-profile/documents/{id}/file/` | Authenticated document download. |
| `POST` | `/my-profile/verify-mobile/{request|confirm}/` | Verify the representative's mobile by OTP. |
| `POST` | `/my-profile/verify-email/{request|confirm}/` | Verify the official email by a short-lived code. |
| `GET`, `POST` | `/my-gallery/` | Read or upload up to three ordered gallery images. |
| `POST` | `/my-gallery/reorder/` | Reorder gallery slots. |
| `POST`, `PATCH`, `DELETE` | `/my-gallery/{id}/...` | Replace, describe, or delete an owned image. |
| `GET` | `/`, `/{slug}/`, `/homepage/` | Public directory, detail, and homepage data. |
| `GET` | `/transport-types/`, `/vehicle-types/` | Lookup values for the wizard. |

The shared inquiry endpoint accepts approved, active, linked transportation
targets with `target_type=transport_company`. Staff decisions use Django Admin
and the transportation review service, not a separate React admin application.

## Completion rules

The server's transportation completion validator is the source of truth. The
wizard should display the returned `missing` keys and `percentage`; its local
validation improves feedback but does not grant submission. Required groups are:

| Group | Submission data |
| --- | --- |
| Legal identity | Persian and English names, national ID, registration number, legal entity type, activity license number, description, establishment year. |
| Representative | First and last names, identity number, mobile, position, relationship (`owner` or `authorized_representative`), private proof. |
| Location and contact | Country, province, city, physical address, company landline and mobile, official email; postal code for an Iranian company. |
| Operations | Transport modes, service category, domestic/international/both scope, fleet model and capacity, and equipment/vehicle types. |
| Coverage | Service province for domestic or both; origin and destination countries for international or both. |
| Capabilities | Explicit answers for tracking, insurance, customs clearance, international transportation, and warehousing. |
| Media | Logo, cover, and three gallery images. |
| Documents | Registration certificate, transportation license, representative identity, and ownership/authorization proof. |

The approval service additionally checks the representative mobile and official
email verification flags and requires approved documents. Rejected applications
can be corrected and resubmitted. The `registration_status` values are
`draft`, `pending_review`, `approved`, `rejected`, and `suspended`.

## Legacy records

The `organization` link is nullable by design. An administrator must inventory
unlinked rows and assign them only after reviewing legal authorization. Do not
automatically match an account to a legacy company by name or contact details.
Keep the existing transportation slug, public URL, media, and record during
remediation. Missing new registration fields must be collected from the
claimant; no migration should fabricate legal IDs, representative identity,
licenses, or documents.

From `backend/`, run `python manage.py report_legacy_transport_companies` to
produce a CSV inventory on standard output. It reports unlinked row IDs, slugs,
names, registration status, active/verified flags, logo/cover presence, and
gallery counts. The total
is written to standard error. It is read-only and deliberately omits registry
identifiers and private document details. Company names that could be interpreted
as spreadsheet formulas are prefixed with an apostrophe in the CSV. An
administrator should investigate
each row, request and review legal authorization, and only then assign the
organization link using the controlled staff workflow. The command itself never
claims ownership.

The pre-existing directory selector includes active unlinked rows. This is a
legacy compatibility behavior and needs an explicit publication decision during
rollout. Review the unlinked inventory before changing that rule so a deployment
does not silently remove established directory pages. Newly registered linked
companies must be gated by the approved, active organization and transportation
profile state.

## Database migrations

`organizations.0006_organization_legal_entity_type_and_more` adds a legal
entity type, a transportation organization type, and transportation document
types. `transportation.0008_alter_transportcompany_options_and_more` adds the
registration lifecycle, review history, representative and operations fields,
and private proposed media. The transportation data migration sets existing
verified rows to `approved` while preserving existing company IDs and slugs;
unverified legacy rows retain `draft` status and require review. Neither
migration assigns a user to an unlinked transportation row.

The new fields permit blank/null values so existing records can migrate without
invented details. The service enforces completeness at submission and approval
time. Registration IDs remain protected by the existing database uniqueness
constraints.

## Deployment and verification

Use the normal additive Django migration process. Back up the production
database and public/private media before deployment. Apply migrations with
`python manage.py migrate` from `backend/`, then run
`python manage.py check` and `python manage.py makemigrations --check --dry-run`.
The frontend build uses `npm run build` from `frontend/`. Review the pending
application queue in Django Admin and inventory unlinked transportation rows
before inviting ownership claims. Do not reset PostgreSQL or remove the Compose
`pgdata` volume.

### Verification record

The focused PostgreSQL test for the read-only legacy inventory passed:
`tests/transportation/test_legacy_inventory.py` (1 passed). Ruff and Python
compilation checks for the command and test also passed. The full backend and
frontend verification results are recorded in the final delivery report; do
not treat this focused test as evidence for the whole registration workflow.

### Continuation status

The existing implementation was continued rather than replaced. Transportation
drafts and proposed logo/cover images remain private until approval; pending
applications reject edits; the wizard activates the selected organization
through the existing identity switch; and Admin document/media previews are
permission-checked and audited. Verified company fields are read-only in Admin
so direct edits cannot bypass review. Staff can still assign an unlinked legacy
company, but only after an ownership/representation document attached to the
organization is approved. Review actions use the registration service and
require the moderation permission.

The latest backend run used a newly named PostgreSQL test database, with
`POSTGRES_HOST=127.0.0.1`; it did not reuse the stale test database or modify
the application database. Result: **220 passed, 1 failed**. The sole failure is
the readiness test because Redis is unreachable in this environment
(`GET /api/v1/health/ready/` returns 503). Django system checks and
`makemigrations --check --dry-run` passed, as did Ruff on the changed Python
modules (with the repository's existing Persian-script confusable-character
rules excluded).

Frontend type-checking and the production build passed. The latest full unit
run reported **126 passed, 3 failed**: two homepage-slider interaction tests
and a company-registration test timeout. The exact failures varied between
full-suite runs; the focused business registration/dashboard/gallery suite
passed (**23 tests**). Full ESLint reported **7 errors** in existing files
(`ContactPage.tsx`, `directory/shared.tsx`, `HomeSlider.tsx`, and
`EconomicStatistics.tsx`). No browser-based responsive run was available; the
requested viewport widths therefore remain unverified.

This implementation is not yet a complete production sign-off. In particular:

- Document completeness currently uses a fixed four-document set rather than
  an administrator-configurable policy by country, legal entity, and
  transportation regulation.
- Legacy assignment is staff-controlled; there is no user-facing ownership
  claim workflow.
- Gallery replacement/deletion for an already-approved profile does not yet
  preserve every prior approved image until the proposed change is reviewed.
- Responsive browser tests at 320px through 1920px have not been run.
- Full backend/frontend checks remain blocked by the Redis readiness failure,
  intermittent full-suite frontend test failures, and existing ESLint errors
  listed above.

Do not treat these remaining items as implemented or deploy this as a completed
production workflow until they are addressed and verified.
