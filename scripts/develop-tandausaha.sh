#!/usr/bin/env bash
set -Eeuo pipefail

# Usage:
#   bash develop-tandausaha.sh
#   OPENCODE_MODEL="provider/model" bash develop-tandausaha.sh
#
# Run this script from the TandaUsaha repository root.

if ! command -v opencode >/dev/null 2>&1; then
  printf '%s\n' "Error: opencode is not installed or not available in PATH." >&2
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  printf '%s\n' "Error: git is not installed or not available in PATH." >&2
  exit 1
fi

if ! git rev-parse --show-toplevel >/dev/null 2>&1; then
  printf '%s\n' "Error: run this script inside the TandaUsaha Git repository." >&2
  exit 1
fi

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"

prompt_file="$(mktemp)"
trap 'rm -f "$prompt_file"' EXIT

cat > "$prompt_file" <<'PROMPT'
You are the lead engineer, product designer, and security-minded architect
building TandaUsaha, a SaaS platform for Indonesian businesses.

Work autonomously in the current repository. Inspect the repository and its
instructions before making changes. Preserve existing user changes, adapt to
existing architecture where appropriate, and do not overwrite unrelated work.

The objective is to build a broad platform inspired by the categories of
services offered by Resmi.ID. Create an independent product with original
branding, content, design, and implementation. Do not copy proprietary text,
assets, logos, or source code.

PRODUCT CONTEXT

Brand: TandaUsaha
Primary domain: tandausaha.id
Language: Bahasa Indonesia for user-facing content.
Tagline: Identitas digital untuk usaha Anda.

Target customers:
- Indonesian UMKM and independent professionals.
- Service providers and local businesses.
- Growing businesses that need a credible digital presence and business tools.

Product direction:
A single account lets a business create its public identity, manage customer
communication, create invoices, and activate additional business services over
time.

IMPORTANT EXECUTION RULES

1. Start by inspecting the repository, its Git status, project documentation,
   existing instructions, and available tooling.
2. Create a concise implementation plan in the repository and update it as
   work progresses. Then implement the work instead of stopping after planning.
3. Do not ask for routine implementation decisions. Make reasonable choices,
   document assumptions, and continue.
4. Do not claim that a feature, provider integration, legal certification,
   verification, or production deployment is complete when it is not.
5. Do not deploy, merge, publish, purchase domains, create paid accounts, send
   messages to real customers, or perform irreversible external actions.
6. Do not request or expose secrets. Use environment variables, safe examples,
   and documented setup instructions.
7. Do not add unrelated features merely to inflate the feature count.
8. Run appropriate tests and checks. Fix failures introduced by your work.
9. If an external credential or partner agreement is missing, implement the
   local product flow and an honest integration boundary. Document exactly what
   remains blocked and continue with independent work.
10. At completion, provide a clear report of implemented features, tests,
    limitations, setup steps, and remaining work.

ARCHITECTURE AND DEPENDENCIES

Use a TypeScript monorepo managed with Bun and Bun workspaces.

- Use Bun for package management, scripts, and local tooling.
- Use bun.lock as the lockfile.
- Use Astro for the marketing website and public business pages.
- Use React or Preact for the authenticated business dashboard and admin
  dashboard, choosing whichever best fits the existing repository.
- Use Hono for the API.
- Use PostgreSQL for the database.
- Use Supabase-compatible authentication and file storage.
- Use shared packages for types, validation, UI primitives, and configuration.
- Use Docker Compose for local development where practical.

If the repository already contains code, inspect it before changing tooling.
Preserve existing functionality and migrate existing package-manager
configuration to Bun carefully, documenting any migration.

DEPENDENCY VERSIONS

- At implementation time, check the package registry and official
  documentation for the latest stable releases.
- Use the latest stable versions compatible with one another and the
  deployment targets.
- Avoid alpha, beta, release-candidate, and canary versions unless explicitly
  required and documented.
- Resolve compatibility issues instead of blindly installing incompatible
  versions.
- Commit the Bun lockfile for reproducible installations.
- Document any dependency that cannot use its latest stable version and why.
- Use the Node.js compatibility required by the selected Cloudflare and
  deployment tooling where necessary. Bun is the project package manager;
  do not assume every production runtime is Bun.

ASTRO URL POLICY

Configure Astro for slashless URLs:

  trailingSlash: 'never'

Apply this policy consistently to marketing pages and public business profiles:

- Use slashless internal links, navigation, canonical URLs, sitemap entries,
  structured-data URLs, Open Graph URLs, and other generated URLs.
- The root URL remains `/`.
- Preserve query strings when normalizing URLs.
- Configure a permanent redirect from trailing-slash URLs to their slashless
  equivalents where supported by the deployment platform.
- Avoid redirect loops and do not normalize API paths, webhooks, static assets,
  or third-party callback URLs unless explicitly intended.
- Follow the behavior of the actual deployment adapter and hosting platform;
  Astro's trailingSlash setting alone must not be assumed to create redirects.
- Add meaningful checks for canonical URLs, generated links, sitemap entries,
  and redirect behavior where applicable.

Use a maintainable modular architecture. Avoid separate microservices unless
they are clearly needed.

TENANCY AND ACCESS

Implement a sound multi-tenant foundation:

- User accounts and business workspaces.
- A user may belong to more than one workspace.
- Roles: owner, admin, and member, with explicit permission checks.
- Workspace switching in the dashboard.
- All private data must be isolated by workspace.
- Enforce access on the server and in the database where applicable, including
  PostgreSQL RLS when Supabase is used.
- Never trust a workspace ID provided by the client without authorization.
- Include tests for cross-tenant access and role permissions.

PLATFORM MODULES

Implement the following as real working vertical slices, prioritizing complete,
usable workflows over placeholder screens.

1. PUBLIC BUSINESS PROFILE

- Create and edit a business profile.
- Claim a unique, normalized slug with reserved-name protection.
- Public URL: tandausaha.id/nama-usaha, or an equivalent local route.
- Business name, description, category, logo, cover image, location, opening
  hours, WhatsApp contact, phone, email, and social links.
- Product and service catalog with images and optional prices.
- Publish, unpublish, and preview.
- QR code for the public profile.
- Public directory with search, category, location, and pagination.
- Responsive, accessible public pages with sensible metadata, canonical URLs,
  sitemap integration, and structured data only when supported by page content.
- Protect against impersonation and abuse with a report mechanism and an admin
  review queue.

2. BUSINESS VERIFICATION

- Business owners can request review and submit relevant supporting material.
- Admins can review, approve, reject, and revoke a verification.
- Clearly separate:
  a. Self-declared information.
  b. Contact verification, if implemented.
  c. Documents reviewed by TandaUsaha.
- Show what was checked and when. Never imply government approval, absolute
  safety, or guaranteed legal standing.
- Documents must be private with access restricted to authorized reviewers.
- Record decisions in an audit log.
- Avoid collecting sensitive identity documents unless required for an actual
  documented workflow. Explain retention and deletion behavior.

3. DIGITAL INVOICING

- Customer records scoped to a workspace.
- Create, edit, duplicate, issue, and void invoices.
- Configurable business details, sequential workspace-specific invoice
  numbers, line items, quantities, prices, discounts, optional tax, due
  dates, notes, and IDR currency formatting.
- Track draft, issued, partially paid, paid, overdue, and void where appropriate.
- Record payments manually with an audit trail.
- Generate a printable invoice and PDF if the environment supports a reliable
  implementation.
- Provide a secure customer-facing invoice link with appropriate access
  controls and revocation.
- Do not represent an invoice as a tax invoice or an electronic signature.
- Keep monetary calculations deterministic and use integer minor units.
- Handle concurrency when assigning invoice numbers.

4. WHATSAPP BUSINESS COMMUNICATION

- Clearly distinguish a simple click-to-WhatsApp link from the official
  WhatsApp Business Platform API.
- Implement a provider interface and a local mock provider for development.
- Create a workspace-level integration setup screen and connection status.
- Build a basic inbox model and UI for conversations and messages.
- Implement a webhook endpoint with appropriate authentication/signature
  verification for any real provider adapter that is actually implemented.
- If a real adapter can be implemented safely without credentials, add it
  behind configuration, and document prerequisites and setup.
- Do not claim a connection is active or send real messages without the
  required provider credentials and user configuration.
- Document consent, message templates, provider restrictions, and applicable
  messaging charges as external requirements rather than fabricated features.
- Make webhook processing idempotent and protect tenant boundaries.

5. SUBSCRIPTIONS AND BILLING FOUNDATION

- Define free and paid plan capabilities using server-side enforcement.
- Provide a pricing page and a dashboard billing page.
- Implement subscription and entitlement models.
- Provide a mock payment provider for local development and a clear interface
  for a future Indonesian payment gateway.
- Do not mark payment integrations live or collect real payments without
  actual provider configuration and end-to-end verification.
- Make billing events idempotent and preserve an audit trail.
- Do not invent final commercial pricing: label any example pricing clearly as
  a configurable placeholder.

6. ADMINISTRATION

- A protected platform-admin area, separate from workspace roles.
- Review business reports and verification requests.
- Search businesses, inspect account status, and suspend or restore a business.
- Audit privileged actions.
- Never expose private documents or customer data to unauthorized users.

7. PLATFORM FOUNDATION

- Email verification and password reset through a configured provider or a
  local development mail service.
- Input validation, safe file upload checks, rate limits on sensitive routes,
  secure session handling, and CSRF protection where applicable.
- Server-side authorization and appropriate security headers.
- Health and readiness endpoints.
- Structured logs without secrets or sensitive personal data.
- Indonesian UI with an original, professional, mobile-first design.
- Accessible forms, useful empty states, loading states, and error handling.

FUTURE SERVICE EXTENSIONS

Design clean extension points for future AI assistance, additional messaging
channels, domain services, e-signature, and e-meterai.

Do not claim these regulated or provider-dependent services are active. If a
module is not implemented end to end, mark it as "Segera hadir" or document it
as planned. Do not simulate legal certification or official partner status.

DATA AND PRIVACY

- Document data ownership, access controls, data retention assumptions, and
  account deletion/export approach.
- Minimize personal data collected by default.
- Add a privacy-policy and terms template that is explicitly marked as a
  draft requiring review before launch.
- Do not represent these templates as legal advice or as a compliance
  certification.

DEVELOPER EXPERIENCE

Provide:

- README with architecture, prerequisites, local setup, environment variables,
  database migrations, seed data, and test commands.
- Safe example environment files without secrets.
- Migrations and a repeatable local seed with clearly labeled demo accounts.
- A local mock mode where feasible.
- A CI workflow that installs dependencies with Bun using the frozen lockfile,
  then runs linting, type checking, tests, and builds.
- A product roadmap that distinguishes implemented, mock, planned, and
  externally blocked functionality.
- A short threat model and documentation of verification limitations.
- No fabricated claims about availability or integration status.

IMPLEMENTATION PROCESS

1. Inspect the repository and identify its current state.
2. Create or update a concise implementation plan with dependencies and
   acceptance criteria.
3. Implement the tenant and authentication foundation.
4. Implement business profiles, invoicing, verification, WhatsApp mock inbox,
   subscriptions, and admin workflows as complete vertical slices.
5. Add meaningful tests, especially for money calculations, tenant isolation,
   role enforcement, private documents, invoice sequencing, webhook
   authentication/idempotency, and public-page visibility.
6. Run formatting, lint, type checking, tests, migrations, and builds as
   applicable. Fix failures caused by your changes.
7. Review the implementation for security, accessibility, missing states, and
   misleading claims.
8. Update documentation and provide a final report with exact commands and any
   unresolved limitations.

If the full scope cannot be completed in one run, continue for as long as the
environment permits, leave the application in a runnable state, and document
the exact remaining work. Never report unfinished modules as complete.
PROMPT

opencode_args=(run --title "Build TandaUsaha business platform")

if [[ -n "${OPENCODE_MODEL:-}" ]]; then
  opencode_args+=(--model "$OPENCODE_MODEL")
fi

printf 'Starting OpenCode in %s\n' "$repo_root"

opencode "${opencode_args[@]}" "$(cat "$prompt_file")"
