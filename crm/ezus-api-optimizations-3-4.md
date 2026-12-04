# Ezus API optimizations 3–4 — 4 December 2026

Current follow-up: [simple Sync restart and limited point 6](ezus-sync-simple-restart.md).
Background continuation is set aside; the new-start UI supersedes automatic
selection of a compatible pending sync when the user presses Sync again.

## Delivery and authorization boundary

Implemented points 3 and 4 after explicit authorization. Current published CRM
sources were read into memory before editing and reread after publishing. Sources,
backups and full API/function dumps were not saved locally. No Ezus API request,
business synchronization, recovery continuation or existing-record repair was
executed for development or publication validation. No widget ZIP was generated.

Published functions are active, without drafts and with REST disabled:

| Function | ID | Scope |
| --- | --- | --- |
| `sync_ezusdetail` | `616617000181199106` | Operation/source-bound product and supplier detail cache. |
| `sync_ezusread` | `616617000181209099` | Shared guarded GET, durable failure budget and cooldown. |
| `sync_ezusitinerary` | `616617000181261087` | Budgeted live page reads for legacy/retirement checks. |
| `sync_itinerarysnapshot` | `616617000181207087` | Capture uses shared GET policy and retains confirmed pages. |
| `syncservicesfromezuswithtoken` | `616617000144881591` | Detail reuse, explicit read-error propagation and removal of the nested itinerary retry. |
| `wmc_syncprojectfromezus` | `616617000178169016` | Budgeted project checks, error metadata and token availability. |

Final sources matched the prepared code after whitespace normalization. Newly
created helpers were inspected for active state, absence of drafts and REST None.
Existing `helpers_getsuppliercached` was inspected before creating a helper: it
only caches in a caller-supplied map and suppresses fetch errors, so it could not
provide the durable, strict operation-bound contract required here.

## Point 3: reuse successful details across service blocks

Captured-source operations reuse product/supplier details by operation, entity
type and reference. Each reference is fetched on first use and retained for the
same operation. Another operation gets another cache, even for the same project.
The cache follows the source capture's 24-hour validity boundary and fingerprint.

The helper verifies the current claimed service block, live booking/project link,
source manifest, cache identity, expiration and payload checksum. Only fields
already consumed by service mapping are retained: product destination/category
names and supplier names. Prices, quantities, commissions and service status rules
are unchanged. The response must have the matching reference; a supplier must
provide a usable name. Unconfirmed details stop before service writes instead of
being converted to blank successful data. Existing legacy plans retain their old
detail-resolution route rather than being silently converted midway.

Technical records use unique `ezdt_<operation>_<hash>` keys and
`Parent_ID=dtl_<operation>` with `Phase=source_detail`, outside the business child
listing. Saves are immutable and directly reread. A saved cache whose response
was lost is reused on the same operation; corrupt data stops without a silent
refetch. Tokens and credentials are never stored. Existing module permissions
apply. Retention/cleanup remains a separate policy; nothing was bulk deleted.

Without failures, detail GETs fall from the sum of unique references per item
block to the unique references in the operation. Example: the same product and
supplier repeated across ten item blocks: 20 detail GETs become 2, saving 18.
References used only once yield no Ezus saving. Additional CRM storage/readback
is the tradeoff; production CRM cost and runtime latency are not measured.

## Point 4: a persisted GET policy, without nested retry multiplication

The shared read helper makes at most one HTTP GET per invocation. Supported
operation-bound project, itinerary, product and supplier routes use it. Budget
records are keyed by operation, endpoint/entity, reference and cursor, with
`Parent_ID=api_<operation>` and `Phase=read_budget`; they do not consume the
business journal's phase capacity. A unique current operation guard is acquired
or verified from the caller. A reservation is saved and reread before HTTP, and
the outcome budget is saved and reread afterwards.

Up to three consecutive failed transport/response attempts are allowed per slot.
Transient failures use 5- and 15-second cooldowns. A successful valid transport
response clears that consecutive-failure counter; this is not a lifetime cap on
legitimate repeated project or live retirement checks. A depleted failure budget
stops that operation/read slot for review. Reloading the widget or manually
resuming cannot reset the stored failure counter or shorten a stored cooldown.

HTTP 429 stops automatic retries and pauses that read slot for at least 15 minutes
or a longer Retry-After. Numeric and HTTP-date Retry-After values are supported,
with a one-day ceiling; malformed values use the default. Transient waits longer
than 60 seconds are preserved in CRM but not automatically waited/replayed by the
widget. Authentication, missing/invalid responses, exhausted budgets, unconfirmed
reservations/outcomes and uncertain business writes do not authorize client replay.
This is a per-operation/read-slot pause, not an organization-wide quota circuit.

The snapshot reader resumes its missing page without re-fetching confirmed pages.
The live itinerary reader retains complete pagination, duplicate-reference and
item-count checks. It no longer has the service function's two-pass timeout loop.
If a later live page fails, automatic retry is disabled so the widget cannot
automatically refetch the already-read prefix. A deliberate later live check still
reads current data, which is required for protected retirements.

The local widget only retries authenticated resume requests carrying explicit
`retry_policy_version=1`, `retry_scope=ezus_read`, an allowed code, a true retry
flag, bounded remaining budget/wait, and matching booking/operation identities.
It checks the current journal before waiting and requires no running, uncertain,
obsolete or unsafe phase. At most two client retries are permitted, coordinated
with the persisted server budget; each server GET invocation has no inner retry.
Generic runtime timeout text, the former itinerary-timeout code, network loss and
browser timeout no longer authorize an automatic retry. Initial-start failures
remain saved operations requiring the existing recovery path.

Traveler reads and login retain their existing single-request helpers without
an automatic retry loop; they were not converted to a new passenger protocol.
Completed writers, notifications and external jobs are never replayed to test
publication. Background continuation and passenger chunking remain later points.

## Necessary correction from points 1–2

The previous coordinator token gate only considered project/traveler work. With
project reads skipped, subsequent source pages or cold detail reads could receive
an empty token. It now also considers pending service work. The cached token is
made available without restoring the redundant project GET. The exact published
gate passed all eight combinations of pending project/traveler/service work.

## Validation and deployment state

CRM compilation succeeded, and published code/readback and metadata were checked.
No real Ezus call was made to validate compilation/publication. One transport
declaration required replacing inline list-membership expressions with named
lists before Zoho accepted compilation. There is no unresolved function draft.

Against freshly reread source held only in memory:

- 21 read-policy cases: cooldown, persistent exhaustion, 429/Retry-After, malformed
  responses, lost reservation/outcome acknowledgements and borrowed guards.
- 12 detail-cache cases: reuse, scope, invalid response, expiry, corrupt payload,
  lost acknowledgement and source relink.
- 19 source-capture cases, including 100 pages and interrupted persistence.
- 5 composition cases connecting actual supplied transport, capture/detail helpers
  and the service error branch, with mocked CRM/HTTP.
- 8 cases for the exact published token selector.

All 65 server-side checks are restricted translated JavaScript simulations, not
Deluge runtime or production performance tests. Reusable contract runners accept
fresh source strings in memory; do not create local Deluge source fixtures.

84 local widget tests passed for recovery, timeout policy, restart and sync
refresh. Syntax checks and git diff whitespace validation passed. Existing
unrelated working-tree changes were preserved.

Server changes are published. The new widget policy remains local in
`app/js/workflow-operation-api.js`, together with the prior 400-response ceiling,
and requires widget upload. Older widgets cannot use the new explicit automatic
retry policy; server-side cache and budget protections already apply. Live
business acceptance, actual API savings and CRM/runtime cost remain unmeasured.
Any controlled real validation must declare its Ezus request budget beforehand.
