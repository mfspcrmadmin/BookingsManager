# Editing and operation recovery — 24 November 2026

## Delivery status

Local source changes only. Existing working-tree changes were retained. No
function was published, no widget was packaged or deployed, and no business
operation was executed. Tests simulate CRM; they do not validate deployed writers.

Project instructions prohibit storing function source. Published sources were
read into memory only. This document records contracts and the remaining server
implementation, not a deployable Deluge patch or a copy of those sources.

## Confirmed causes

1. Text, notes, task, draft, card-purchase and prepayment editors acquired
   renewable leases on opening. Idle windows renewed every 25 seconds. A closed
   window could leave a lease until expiry if release failed; a still-open
   window could renew indefinitely. `pagehide` is not a reliable delivery guarantee.
2. Editor-close and service-navigation callbacks released by module/record ID.
   They did not have a separate ownership handle for the operation currently
   using that resource. Workspace navigation called `releaseAll`. This could
   interfere with another operation within the same instance.
3. A global lost-lock listener displayed failures from old resources in the new
   workspace. The feedback collector could also adopt that old resource. These
   are concrete routes to an apparent block on a different booking. There is no
   evidence here of CRM actually assigning one booking's key to another.
4. Whole-record Modified_Time comparisons rejected independent field edits.
   Some broad payloads also included unchanged fields. Native draft saving sent
   every field without comparing the editor's initial values to current CRM.
5. Sync used Deals:<bookingId>, whereas service writes used
   Booking_Services:<serviceId>. The local sync flags were not shared across tabs.
6. A sync start did not first inspect the existing persistent operation journal.
   Existing phase recovery was already available; starting again was the wrong
   recovery route after a partial result or reload.
7. Send deadlines and workflow deadlines did not consistently attach the
   underlying pending request to the lease coordinator. Update recovery was
   specialized for services; other SDK updates could be repeated after unknown
   acknowledgements.

## Local behavior now

- Opening/typing/closing ordinary editors performs no lease acquisition,
  renewal or release. Prepayments acquire their related-record set only when
  the user confirms; financial eligibility and version rules remain intact.
- Saves retain the existing server keys and token protocol. Same-record saves
  serialize briefly; separate bookings remain independent. Changed fields are
  compared with the editor baseline; fields omitted from the payload are ignored.
  Unchanged fields are removed before SDK updates.
- Old-workspace lost-lock events are filtered both at notification and feedback
  collection. Navigation no longer releases another operation's reservations.
- Draft editors retain separate initial snapshots for inline/content/full
  editing. Inside a short Communications reservation, current drafts are read,
  changed fields checked, and independent current values merged into the full
  payload required by the legacy endpoint. A no-op does not call the writer.
  This is a compatibility bridge, not a conditional draft write.
- Booking tag assignments use the guarded update adapter with empty triggers.
  Personal tag catalogs in User_Relationships retain their separate existing
  endpoint; that module is not accepted by the current lease function.
- Service saves acquire the same parent booking key as current/legacy widget
  synchronization and recheck the service's current parent. They inspect server
  operation status before writing. Pending full/service syncs and workflows that
  can write services block these writes; a paused traveler-only operation does not.
  Read-only reconciliation does not need a write lease.
- Sync start first reads pending server operations. An unfinished operation
  directs users to Pending operations rather than guessing its original options
  or starting again. Continue uses the persisted operation ID, original options,
  phase receipts and existing server permissions. Confirmed phases are skipped.
- Initial sync and phase requests have bounded waits. A deadline retains the
  underlying request; it does not imply cancellation. Status reads do not become
  uncertain business writes. Unknown/mismatched checkpoints never authorize the
  next phase. Running state takes priority over an old failure badge.
- Unknown SDK updates retain their intended payload in sessionStorage (plus an
  in-memory map); retries read back the intended values before any further write.
  Explicit rejections clear the checkpoint. Service keys remain compatible with
  the existing recovery key. Checkpoints are scoped by module and record ID.
  This is a local safety journal, not a cross-device operation receipt.
- Text and Cost Breakdown conflicts can show current CRM text without discarding
  entered text. Explicit review updates the comparison baseline only; it never
  saves. Their uncertain saves offer Check save status, which performs readback.
- Renew/release still validates the lease identity/token on the server. Recovery
  checks release their own technical reservation instead of creating a new idle
  editor. Invalid local identities are rejected before making any lock request.

## Published server inspected, unchanged

Read published `widget_recordlease`, `widget_recordrequest`,
`widget_workflowrecovery`, `widget_operationcheckpoint`, `widget_operationguard`,
`syncprojectfromezus`, `sync_runprojectfromezus`, `wmc_syncprojectfromezus`, and
`comm_updatecommunicationdraft`. Also read lease field metadata.

- Widget_Record_Leases.Resource_Key is actually configured unique (case
  insensitive), not merely described as unique in a source comment.
- acquire_active creates 90-second leases; renewable clients renew every 25
  seconds. renew refuses a lease with less than 15 seconds remaining. Legacy
  acquire creates fixed 30-minute leases. Ownership checks use token and lease ID.
- The lease function authenticates Zoho context and active User_Relationships;
  it does not trust client-supplied holder identity.
- Widget_Operation_Steps stores operation headers and phase receipts. Its
  execution guard uses busy_<operationId>, not a shared booking/service scope.
  review_after_ms is 16 minutes. That time is a review boundary, not proof that
  a business writer stopped. Started/Uncertain steps must not simply be replayed.
- Current sync status restricts uncertain sync reviews to Administrator, and
  some selective resumes too. The local widget cannot safely bypass this rule.
- widget_recordrequest already applies If-Unmodified-Since for its bounded
  attachment/card-purchase projections, but it does not accept generic Deals,
  Booking_Services, Tasks or Prepayments field updates.
- comm_updatecommunicationdraft requires all five email fields and writes the
  native draft before updating Communications. It has no expected-field contract
  and does not atomically validate the caller's editing snapshot.

## Server changes prepared as an implementation contract, not deployed

Reuse the authenticated entry and helpers above; do not expose a second public
writer or embed OAuth credentials in the widget.

### Conditional field update

Extend the bounded record operation with an explicitly versioned capability,
for example conditional_fields_v1, before enabling a new client path. Request:
module, recordId, bookingId where applicable, changes, expectedFields,
requestId. Only allow known editable fields and preserve existing per-record,
per-field and financial eligibility checks. Never accept arbitrary URLs, headers,
authentication context or a caller assertion that an operation is safe.

Algorithm: authenticate; resolve actual record/parent; acquire the relevant
server write guard; check pending operations affecting those fields; compare
every changed field with expectedFields; issue one REST v8 update using the
fresh Modified_Time as If-Unmodified-Since. On HTTP 412, return a conflict or
boundedly reread/recompare only unchanged intended fields; do not blindly retry.
Persist the request receipt before allowing a replay that might repeat workflows.
Return confirmed/rejected/unknown, conflicting fields, current allowed values,
request ID and confirmed version. A failed readback is not a rejected write.

Zoho documents the REST condition and ALREADY_MODIFIED (412):
https://www.zoho.com/crm/developer/docs/api/v8/update-records.html
The embedded updateRecord route in this checkout does not apply that header.
Its read/compare/write sequence must not be presented as atomic. The REST
condition is per record, not a transaction across drafts, requests and instalments.

### Shared operation scopes and reconciliation

Extend widget_operationguard/checkpoint with a server-owned scope derived from
the booking and intended phase/fields. A service sync must exclude conflicting
service writes and syncs on that booking; a traveler-only phase should not reserve
unrelated notes, tags or tasks. Use a canonical acquisition order, immutable
attempt/generation identity and versioned retirement. Both business writers and
legacy public entry points must pass through this guard before enabling finer
client scopes. A local status read alone is not the exclusion mechanism.

Status should expose operation ID, original options digest, scope, confirmed
phases, current attempt, may_be_running, next_check_after, can_resume and whether
server reconciliation is safe. Add a read/reconcile action that proves a phase's
effects using its existing durable identifiers/receipts, marks it confirmed when
proven, and permits retry only when nonexecution is proven. Ambiguous delivery or
external creation remains uncertain. Do not turn 90 seconds or 16 minutes into
permission to replay. Preserve original initiator and audit history.

Extend draft update to changes + expectedFields + requestId, validate current
draft identity/status, and preserve independent current fields on the server.
Record draft and Communication update receipts separately to reconcile their
partial outcomes. Keep send markers and idempotency checks intact.

### Compatibility and rollout

1. Publish and reread server-side guards/reconciliation and explicit capabilities
   first, after separate authorization. No business execution is needed merely
   to verify publication.
2. Keep legacy acquire/acquire_active/renew/release and existing resource keys.
   Never steal an active old lease or invent a parallel v2 lock namespace.
3. Route old and new server entry points through the same operation guard. A
   capability negotiation must reject unsupported new writes before mutation;
   no silent fallback after an uncertain conditional request.
4. Deploy the widget separately. Until old windows are reloaded, legacy editors
   may still renew their own leases. Closed old windows expire naturally; fixed
   legacy leases can take 30 minutes. A current window can legitimately keep
   renewing, so waiting alone is not a universal solution.
5. Enable the conditional client transport/finer scopes only after those server
   capabilities have been verified. This local delivery deliberately uses the
   existing compatible keys and short parent reservation in the meantime.

## Validation and remaining limits

The editing-recovery, lease, workflow, service-save, form, draft, tag and financial
tests use simulated CRM/DOM, with no screenshots or preview artifacts. Tests
cover distinct bookings, independent fields, same-field conflict, opening and
reopening, tab close without notification, offline/late responses, partial sync
retry without restart, service writes during sync, and stale-owner release/renew.
They also cover an actual draft-helper merge inside its reservation and pending
update readback without repeating workflows. No deployed function is validated
against local or sibling copies of Deluge source.

Final local run: 437 tests passed in 28 selected test files; syntax checked in all
76 JavaScript files under app/js; git diff --check passed. A standalone linkedom
dependency was installed under the OS temporary directory for DOM tests; project
dependencies and lockfiles were not changed. No browser/preview scripts were run.
Legacy tests requiring missing local/sibling Deluge fixtures were not used.

Remaining: external writers and old widget clients can bypass the new local
field/status checks. A long-running server job outlives its lost browser lease;
durable operation scopes must protect that entire interval on the server. Current
parent leases also briefly serialize unrelated booking writes while an active
sync holds the same key. Ordinary local update recovery survives reload in that
tab, not tab destruction or a different computer; durable server operation
recovery already works across devices. Generic SDK writes and legacy draft
writes remain non-atomic until the server contract above is implemented.
