# Booking email loading

Implemented on 2026-11-30. Widget source changes require the normal widget upload;
no widget package was generated. Live UI timing has not been measured.

## Published CRM contract

`comm_getcommunicationsforbooking` was read from CRM, updated, published and read
back to verify the published code. Its existing authentication remains in place.
The additional arguments are `loadMode` and `communicationId`:

- Omitted/empty `loadMode`: compatible full result for existing widget versions.
- `list`: paginated manual Communication metadata, including legacy records with
  null Execution_Mode. Automatic notifications are excluded in CRM. No native
  draft content or Booking Service records are read. One paginated booking-wide
  relationship metadata scan detects empty service references without loading
  each Communication's relationships. `id` is the Communication ID
  and `content_loaded` is false; the native `draft_id` is not yet known.
- `detail`: requires a Communication ID and exact booking match. Reads only that
  manual Communication, its native drafts and its relationships. Reuses the
  existing paginated `email_getmoduleemaildrafts` reader. Rejects failed or
  potentially truncated draft scans. `id` remains the Communication ID while
  `draft_id` identifies the native draft and `content_loaded` is true.

Detail service reads use bounded batches of up to 100 IDs with the fields needed
for the services summary. Every returned service is checked against its requested
ID and booking. Missing, foreign and damaged links keep their per-Communication
errors and block sending. Missing native drafts also block sending. Pagination
errors and scan limits fail closed. Legacy full mode reuses service reads within
the request rather than reading a shared service again for each Communication.

## Widget behavior

The list request and the current-user SDK verification run concurrently. Missing
search results still require direct SDK reads to accommodate search indexing lag.
Detail access is verified with a fresh current-user SDK read before the integration
function reads HTML. Automatic records and unavailable Execution_Mode access are
rejected. Integration read responses must match the requested Communication.

Concurrent list entries share an in-flight request. Concurrent opens of the same
draft share a detail request; loaded details are cached within the workspace.
Refreshes after create, regenerate, update and send invalidate the detail cache.
Deletes remove the relevant entries. Booking changes clear caches and pending
read references. Request generations prevent late responses from overwriting a
newer refresh or another workspace. Failed detail loads can be retried by selecting
the row again. Editing and single-email send controls are hidden until detail is
available.

Selections and cache keys use the stable list ID, independently of the native
draft ID. Batch sending resolves unread drafts and checks their current status,
sender, native draft and service validation before sending. Existing uncertain-send
protection remains in place. Content-save conflict checks and persisted-content
readback now target only the edited Communication.

## Validation and remaining acceptance

Focused tests cover concurrent requests, lazy loading, cache reuse/invalidation,
access failures, indexing lag, stale responses, stable IDs, send validation,
uncertain delivery, batch operations and content/service saving. These tests
exercise widget behavior; they do not execute deployed Deluge.
The final focused run passed 97 tests. Syntax checks of the four changed widget
modules and whitespace validation of the tracked changes also passed.

Read-only COQL validation confirmed the metadata query and service-summary fields
against current CRM records. For MFSP26101016, the list query returned 17 manual
Communications (7 Draft and 10 Sent), excluding its automatic notification.
For that sample, the list now requires two backend metadata queries instead of the
previous estimated 54 serial data reads, excluding authorization and SDK checks.
This is a query-count comparison, not a measured latency improvement.

The broader local suite has unrelated unavailable fixtures/dependencies: removed
local Deluge sources, the parked document-studio manifest, missing linkedom and
an Ezus-sync test fixture that fails its project-ID prerequisite. No local Deluge
copies were recreated for these tests.

After widget upload, acceptance should check list and selected-body timing,
opening/reopening Draft and Sent rows, refresh/regeneration, editing, batch
selection, and recovery from an unavailable detail. No real emails were sent
during implementation or validation.

## Service review and deletion update

Implemented later on 2026-11-30:

- Every unsent draft retains its selection checkbox, including drafts with
  damaged relationships. Known issues display a warning beside the email.
  Mixed selections keep Delete available but disable Send with a visible reason.
- Before batch delivery, every selected current-format draft is read and checked.
  A failed check stops the entire batch before the first send. Runtime delivery
  failures after sending begins retain the existing explicit partial-result and
  uncertain-delivery behavior.
- Missing-service details open with a Review services action. Service choices
  show date, product and supplier. Repair requires an explicit current service;
  no automatic mapping between deleted and similarly named services is made.
- `wmc_comm_updatecommunicationservices` accepts an empty historical service
  reference only after verifying every explicit replacement belongs to the
  Communication's booking. Before any changed relationships are written, it
  persists and reads back Failed render status and a SERVICE_REBUILD_REQUIRED
  marker. Interrupted repair therefore cannot expose stale content for sending.
- `comm_sendcommunicationdraft` rejects rebuild markers and failed rendering
  before delivery. The existing Regenerate Draft workflow rebuilds the model
  from verified services; successful native draft creation restores Ready status.
  Repair saving instructs the user to regenerate and review before sending.
- `comm_deletecommunication` checks ownership of relationships but no longer
  requires their referenced services to exist. Deleting a Communication never
  deletes Booking Services. Sent and uncertain-delivery guards remain in place.
- The reader exposes rebuild requirements in both metadata and detail results.
  All four changed CRM functions were published and reread to verify publication.

The focused widget suite now passes 109 tests, including mixed selections,
unread batch preflight, confirmed orphan deletion, repair guidance and preserved
access/content-save/delivery protections. This does not assert runtime execution
of the modified Deluge functions.

For MFSP2610972, the user explicitly chose to delete the obsolete Limoutravel
draft, rather than map its old 2027-03-21 request to a different 2027-03-25 service.
Communication 616617000175879405 and its empty relationship 616617000175846382
were deleted through CRM after verifying the booking, Draft status, absence of
pending/confirmed delivery markers and exact relationship ownership. The
remaining list confirmed one Draft (Mainova) and six Sent communications.
No Booking Service was deleted. Widget upload and live UI acceptance remain
separate from this confirmed CRM data correction.
