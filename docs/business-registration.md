# Business registration in the authenticated dashboard

Company, individual, and transportation registration live under the authenticated
business workspace:

| Registration | Route |
| --- | --- |
| Company | `/business/company/register?step=1` |
| Individual activity | `/business/individual/register?step=1` |
| Transportation company | `/business/transportation/register?step=1` |

The dashboard links to all three workflows. `/join`, `/register-company`,
`/register-individual`, and `/transport/register` are compatibility routes that
redirect to the corresponding dashboard workflow; the old join form is not a
registration dependency.

## Drafts and access

Company drafts are `Organization` records with an active owner membership;
individual drafts are the account's unique `SellerProfile`. The authenticated
business API is the persistence layer, and the wizard resumes the user's own
draft from that API. No legal identity values or documents are stored in browser
storage. Mutating API requests retain the normal session and CSRF protections.

Organization reads, edits, document uploads, and submissions are scoped to an
active membership and the appropriate owner/admin role. Individual records are
scoped to the authenticated user. Documents use private storage and are
downloadable only by an authorized owner or reviewer. Upload validation checks
the file type, content, and size server-side. Company registry identifiers and
the representative's personal identity and phone fields are returned only to
owners and admins, not ordinary members.

## Required information and documents

| Area | Company | Individual activity |
| --- | --- | --- |
| Identity | Official name, legal entity type, national ID, registration number, establishment year | First and last name, national ID or foreign identity number, display name |
| Business | Description, published industry, organization type, products/services | Professional title, biography, published industry, products/services |
| Representative/contact | Representative name, identity number, position, relationship, verified account mobile; company phone and email | Account names and verified mobile; activity address |
| Location | Country, province, city, full address; 10-digit postal code for Iran | Country, province, city, activity address; 10-digit postal code for Iran |
| Required document | Registration certificate and representative identity | Identity document |
| Conditional document | Authorization letter when the representative is not the owner; activity license only when a license number is supplied | Activity license only when a license number is supplied |

The company and individual endpoints enforce these requirements at submission
and again during staff approval. Iranian personal identifiers use checksum
validation; non-Iranian identity identifiers use bounded alphanumeric rules.
The representative's mobile must match the authenticated account phone.
Duplicate company registry identifiers and individual national IDs are
protected by database uniqueness constraints. Non-Iranian postal codes and
activity licenses are not required when they are not applicable.

## API and review lifecycle

The registration screens use the existing `/api/v1/business` endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/individual` | Restore or create the user's individual draft |
| `PATCH` | `/individual` | Save individual draft corrections |
| `GET` | `/individual/completion` | Authoritative completion and submission eligibility |
| `POST` | `/individual/submit` | Submit or resubmit for staff review |
| `POST` | `/organizations` | Create a company draft and owner membership |
| `GET` | `/organizations`, `/organizations/{id}` | Restore owned company records |
| `PATCH` | `/organizations/{id}` | Save company draft corrections |
| `GET` | `/organizations/{id}/completion` | Authoritative completion and submission eligibility |
| `POST` | `/organizations/{id}/submit` | Submit or resubmit for staff review |
| `POST`, `GET` | `/documents` | Upload or list private verification documents |
| `GET` | `/documents/{id}/file` | Authorized private document download |

Drafts remain editable; pending applications are locked. Staff review company
and individual submissions in Django Admin. Approval requires complete
information and approved required documents. Rejection requires a reason; the
owner can correct the draft and submit it again. Suspended identities cannot
self-reactivate or resubmit. Existing memberships and legacy records are not
reassigned by these flows.

The additive migrations are
`organizations.0007_company_individual_registration_fields` and
`services.0007_company_individual_registration_fields`. They add fields needed
for company and individual completeness without deleting or rewriting existing
records.
