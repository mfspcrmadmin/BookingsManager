# Service status saves and recovery

## Direct status saves (local, 2026-11-30)

Status-only changes now use one SDK update request per changed service, sending
only `id` and `Status_EZUS` with the existing workflow trigger. They do not acquire
booking/service leases, query workflow recovery or reread versions before saving.
This intentionally accepts last-write-wins for concurrent edits to that status;
the SDK call does not request the REST `If-Unmodified-Since` condition.

Bulk updates use a snapshot of the loaded service for the first attempt. Missing
records and recovery/retry attempts read CRM. Confirmed states refresh per row;
the active row shows a spinner and a non-modal notice reports batch progress.
Write acknowledgements, timeout recovery, duplicate-click prevention and stopping
the batch on a booking switch remain. An uncertain write is reconciled read-only,
never automatically replayed. The widget must remain open.

The direct adapter option accepts only the service status field. Notes, payment
and other writes retain their existing guarded path. The older reservation and
version notes below describe those guarded writes, not the new status-only path.
No remote function was modified and this change has not been published.

Local widget changes, 2026-11-24. Not published; no real service statuses or
remote functions were changed during validation. Existing unrelated local edits
are retained.

## Covered entry points

- Status dropdown and service form submit share the same single-save handler.
- Payment Status and Save notes use the same guarded CRM adapter.
- Bulk Status uses a per-service journal, guarded versions and progress counts.
- Sending/reconciling Communications retains the existing remote delivery
  safeguards and now has a bounded client wait. Service refresh searches also
  have bounded waits. A timeout does not authorize another email delivery.

## Wait limits and uncertainty

Each technical lease request has a 15-second deadline. Service record reads,
search pages, writes and metadata requests have a 30-second deadline per request.
Communication send/reconciliation requests have a 60-second deadline. These
are client wait limits, not cancellation of server work or total batch limits.

Service writes record their intended values in sessionStorage before submission.
Explicit rejection permits a later reviewed retry; lost/unreadable responses or
write timeouts retain the checkpoint. `Check save` reads CRM only and never
repeats a business write. Checkpoints survive widget reload in the same browser
session. They are recovery hints; CRM readback remains the authority.

A timed-out request that is still in flight retains its technical lease and
blocks further local business writes until the original request settles or CRM
readback confirms the result. Closing its editor stops the heartbeat and allows
the existing server lease expiry to recover an abandoned session. Late responses
cannot update another selected service or booking. A missing technical release
response cannot keep a confirmed save waiting indefinitely.

## Version and UI fixes

Bulk writes receive the verified current record for the existing concurrency
check. Confirmed rows propagate Modified_Time into both table and selected
service state. Opening a service rereads CRM. A version conflict refreshes its
baseline, retains entered notes/status and shows current CRM values for explicit
review before another save.

Selecting a step or closing service details releases the previous service lease;
late acquisitions cannot reopen a closed detail. Pending saves prevent overlapping
status/payment/bulk actions and synchronization. Unsaved notes survive rerenders;
switching service/step preserves draft notes without reserving the record.
Recovery checks remain available when editing controls are disabled.

## Reduced editing reservations

Opening a service now reads CRM without acquiring or renewing an editing lease.
Typing notes and moving between services/steps do not reserve records; drafts
remain associated with their own service. A short reservation is acquired when
saving. Status saves include notes only when the user actually changed them.

Service concurrency checks compare the submitted fields against the original
values, so unrelated CRM field changes do not reject a save. Actual changes to
the fields being edited still require review and preserve the user's input.

The runtime retries an unconfirmed technical acquisition once using the same
nonce. Guarded native saves and the existing task/note validators can recover
expired or interrupted reservations in place, followed by their normal current
data checks. Recovery never takes over another active user's reservation and
does not replay a business write or an uncertain delivery.

The global editing recovery UI offers `Reconnect editing` for interrupted active
editors. It reconnects the same form and retains text; copying/reopening is no
longer the required recovery instruction for this case. Permission failures,
genuine competing editors and unconfirmed business writes remain distinct.

These refinements are local; remote lease code was read in memory for verification
and was not changed. Users need the updated widget published and reloaded before
these refinements affect their embedded session.

The bulk journal preserves confirmed/failed/uncertain/unattempted rows. Timeouts
stop the batch and leave subsequent services unattempted. Reconciliation does not
replay uncertain rows. Explicitly rejected attempts can be offered again for a
separate user action.

## Validation

Regression tests include stalled reads, saves and technical releases; late
rejection/success; recovery after reload; checks that issue no writes; lease
retention while a timed-out write remains in flight; close during acquisition;
bulk-to-individual version continuity; and preserving notes on version conflicts.
Browser tests inspect the existing dropdown and Check save flow in Edge without
screenshots or preview artifacts. No widget packaging is used.

Pending: publish the widget through the normal authorized process, then verify
the embedded Zoho session with controlled services and two user sessions. Local
tests do not establish live CRM acceptance.
