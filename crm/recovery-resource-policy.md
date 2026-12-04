# Recovery resources — 30 November 2026

## 1 December: required dates are input validation, not pending work

The Create Ezus Project form already required arrival and departure. Its save
path now independently reads the saved booking and verifies that both dates were
retained and match the submitted dates before calling project creation. Invalid
input stays in the editable form with a field-specific message and focus. The
form also reports missing dates immediately on opening. Quotation validates a
fresh current-user booking read before recording its intent, including existing
project paths that do not open the creation form.

Published and reread `wmc_projectcreationactor`, `wmc_quotationflow` and
`wmc_projectpreparationrun`. The server validates persisted dates before project
creation or a Quotation intent is recorded. Missing, invalid, reversed or
unretained creation dates return an actionable validation response with a field
and no new workflow journal. Creation retains its 40-day inclusive limit; this
does not impose a new duration limit on already-linked project preparation.
Existing projects may still have dates different from CRM. Failed read/access
checks do not authorize any creation or transition. Existing journals are not
deleted or marked complete by validation.

Preparation errors now identify missing arrival/departure fields instead of
asking users to enter a technical date format. No project, transition or email
was executed to validate publication. Compiled/published source verification is
distinct from business runtime acceptance.

The widget's editing-recovery notice now limits absolute-position styling to
its close button. Check-again and copy actions remain in their wrapping action
row, within the viewport. A browser layout check at 320, 520 and 1280 pixels
confirmed no horizontal overflow or overlapping close/check buttons. That check
also exercised the actual required date form and a successful CRM acknowledgement
that did not retain the arrival date. No images, screenshots or previews were
generated. All 164 focused widget tests passed.

Server validation is live. Form/readback/notice changes require the updated
widget source to be uploaded; no widget archive was generated.

## 1 December: dates no longer reserve preparation or Quotation

At the user's request, removed date-equality requirements from the published
`wmc_projectpreparationrun` and `wmc_quotationflow` functions. CRM and Ezus dates
may differ, and subsequent calendar changes do not invalidate a verified project
receipt. The three removed gates were existing-project date comparison,
preparation receipt date comparison and Quotation preparation receipt comparison.

Project/reference identity and unique main-alternative checks remain. Valid ISO
dates and chronological order are still required when preparing CRM data; this
is independent of equality between systems. No CRM/Ezus dates were overwritten,
no duplicate project was created and no operation was marked complete manually.

Both functions were read remotely before changing them, published, and reread
to confirm the published code. Sources stayed in memory. Twelve in-memory checks
against the published branch expressions passed, including differing/changed
dates, missing or ambiguous alternatives, wrong project/booking identities and
incomplete receipts. These are policy simulations, not executed Deluge. All 124
related widget workflow tests passed.

MFSP26111164's pending preparation can use the new rule on its next continuation;
its workflow was not executed to validate publication. WorkDrive, Desk and native
Quotation confirmation remain separate steps, so full completion is not claimed.
This server-only change does not require another widget upload.

## Delivery

Published and reread `widget_operationcheckpoint` (616617000178181027) and
`widget_workflowrecovery` (616617000178214030). Published source was kept only
in memory. No booking, recovery record, notification or synchronization was
executed or migrated to validate publication.

The user confirmed that the widget was updated after the initial delivery.
The follow-up below changes server functions only and requires no further widget
update. No archive, packaging command, screenshot or preview was produced.
Earlier working-tree changes were preserved.

## Follow-up: journal inspection and aggregate service reconciliation

Published and reread `wmc_syncprojectfromezus`, `widget_operationcheckpoint` and
`widget_workflowrecovery`. The coordinator no longer enters its block planner
when the validated operation snapshot already confirms services. New claims of
service blocks are also refused under the operation guard once an aggregate
services checkpoint exists. The existing replan guard already refuses a plan
replacement after services, alternative or audit has a checkpoint.

On authenticated resume of a service synchronization, the server first attempts
receipt-only reconciliation. It does not call an Ezus/CRM business writer:

- Require a pending synchronization with the current version-2 source binding
  and a matching live booking/project link and binding fingerprint.
- Require a confirmed version-2 service manifest, complete coverage of its tasks,
  exactly one commission task, and no aggregate service checkpoint yet.
- Check active receipt identity, booking, kind, parent, uniqueness and explicit
  confirmation. Every active phase must be Completed; Started, Uncertain and
  Failed phases are ineligible, including a failed phase marked retry-safe.
- Acquire the existing operation guard, reread the header, booking, manifest
  and receipts, then repeat all checks. A change under guard stops continuation.
- Create and reread one aggregate services receipt with manifest identity/hash,
  block count, authenticated requester and guard identity. Preserve every existing
  block receipt. A missing acknowledgement or failed readback does not authorize
  another business writer.

Reconciliation confirms only the original operation's completed blocks. It does
not import newer source changes, complete remaining alternative/audit work, close
an obsolete workflow, or claim completion of external settlement/deletion jobs.
Remaining phases continue through the existing coordinator. Status remains
read-only. There is no unattended/background scan or bulk closure.

The read-only inventory contained 1,264 operation headers, including 32 Pending
operations across 29 bookings: 14 with all registered active phases Completed,
8 with retry-safe failures, 7 with Started/Uncertain phases and 3 Quotation
operations without registered phase rows. These are current-state categories,
not an interruption rate, and may change as the team works.

The manifest check distinguishes incomplete execution from missing bookkeeping:

| Booking | Operation | Verified remainder |
| --- | --- | --- |
| MFSP26101039 | 616617000180586037 | Completed; its old Booking Won follow-up is Superseded. No pending journal or parent editing lease was found. All 47 current service item references are distinct. |
| MFSP2608663 | 616617000180569388 | All 13 manifest blocks confirmed; aggregate services, alternative and audit absent. Candidate for aggregate-only reconciliation on resume. |
| MFSP2607472 | 616617000180392037 | Manifest has 18 blocks; blocks 14–17 remain unconfirmed/unstarted. Continue remaining work; do not close as completed. |
| MFSP2607396 | 616617000179579386 | Manifest has 25 blocks; blocks 22–24 remain unconfirmed/unstarted. Continue remaining work; do not close as completed. |
| MFSP152533E / MFSP2609745 / MFSP2609814 | 616617000178911069 / 616617000178920047 / 616617000178922050 | Booking, travelers, services and alternative confirmed, but audit absent. Do not manufacture an audit receipt or mark the entire operation completed. |
| MFSP26111047 / MFSP2609780 | 616617000179961500 / 616617000178732378 | Traveler outcome Uncertain with retry_safe=false. Requires evidence and review. |
| MFSP26111164 | 616617000179805762 | Preparation failed safely because existing project dates differ or its main alternative is ambiguous. Resolve that concrete mismatch before continuing. |

These existing journals were not executed, closed or rewritten during validation.
The latest MFSP26101039 synchronization completed at 09:05:31 Europe/Madrid on
30 November; this proves that recorded operation completed, not a new manual
service-save acceptance test or behavior of the newly published reconciliation.

Validation: 208 existing client protocol/DOM tests passed; 17 in-memory scenarios
against the new reconciliation branch and 7 coordinator/seal scenarios passed.
They include missing/uncertain blocks, duplicate identities/tasks, source changes,
missing commission coverage, concurrent changes under guard, busy guards,
rejected receipt creation and repeated reconciliation. The new remote branch was
kept in memory and simulated with CRM/guards replaced; it was not saved as a
local Deluge fixture. Compilation and published-source readback were verified
for all three functions. Real business execution of the new path remains to be
observed in a normal or explicitly controlled continuation.

## Resource contract

Authenticated recovery status now returns `resource_policy_version=1`,
`blocking_resources`, `obsolete`, `skip_deletes`, `source_project_ref`, and
per-phase `retry_safe`, alongside the existing operation and permission fields.
The supported business resources are `project`, `travelers`, `services` and
`project_link`. These fields describe durable pending work; they do not replace
the existing active request leases or operation guards.

- A synchronization reserves each requested business phase until that phase is
  confirmed. A completed services phase no longer reserves service editing just
  because alternative-link or audit work remains.
- Preparation and project creation reserve project/link work, not services.
- Assignment follow-ups reserve ownership/import work while those phases remain.
  A notification-only remainder does not reserve services.
- An obsolete native-stage follow-up releases its unstarted business work only
  when its active history contains no unknown outcome or unsafe failure.
  Its journal stays visible for review and closure; no notification is silently
  declared delivered and no completed import is attached retrospectively.
- Started, Uncertain and failures without explicit retry safety remain protected.
  Duplicate/inconsistent active phase identities fail closed across all resources.
- Unknown policy versions, absent metadata and unsupported resource names retain
  conservative client behavior. The browser cannot infer a narrower reservation
  from an old operation's phase list.

Status verifies the current native stage event and the booking's current stage.
An older follow-up is marked obsolete and cannot offer Continue. Immediately
before creating a new assignment phase checkpoint, the server rereads that event
under the existing operation guard. A late request belonging to an older event
cannot start its business writer, including when sent by an older widget client.
Confirmed phases remain immutable and cannot be reopened by review.

## Widget behavior

Service updates still acquire the compatible parent booking lease, check current
authenticated status, reread the service parent and compare edited fields before
saving. Only the resource classification changes; uncertainty recovery and draft
preservation remain intact.

Sync automatically continues one compatible server-approved journal with the
same phase selection and deletion option, using its persisted operation identity.
This also covers a journal with only final bookkeeping work left. Other conflicting
operations, ambiguous compatible journals and unknown outcomes do not authorize
automatic continuation. A lost resume response never starts a fresh import.
Different options retain the existing deliberate-new-request server checks.
Dry-run requests cannot accidentally resume a real writer.

The recovery panel explains an earlier workflow stage and whether service editing
is available. Close remains an explicit reviewed action; no native transition is
repeated to recover its follow-up.

## Existing cases and acceptance

On a fresh read during implementation, MFSP26101039's old follow-up
616617000178913957 was already Superseded and an additional full synchronization
616617000180586037 was Completed. These changes were external to this
implementation. The implementation did not close or run either operation.

Existing pending journals do not need bulk conversion to expose the resource
policy. They are classified on read. Uncertain outcomes still require evidence
and review; closing a journal does not complete unfinished work.

Validation includes client protocol/DOM simulations and in-memory simulations of
the new server policy and stage fence. CRM accepted compilation, and published
source was reread and compared. These checks do not prove real Deluge business
execution or live widget acceptance. After updating the widget, verify safe
continuation, independent service editing, unknown-outcome blocking, a late old
stage request, and no duplicate import or notification in controlled cases.

Final checks: 205 local tests passed in 10 selected test files, 12 policy branch
simulations and 4 stage-fence simulations passed in memory, JavaScript syntax
checks passed for the three modified app files, and `git diff --check` passed.
The server simulations translate isolated new branches with mocked CRM/guards;
they do not simulate the complete remote synchronization implementation.

This delivery does not add an unattended scheduler, reconcile arbitrary uncertain
external creations, split service fields into independent concurrent writer scopes,
or replace SDK writes with atomic conditional REST writes. Existing per-booking
active leases are deliberately retained. Those changes require their own writer
contracts and validation before enabling finer concurrency.
