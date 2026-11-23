# Incremental synchronization performance work

## 1. Parallel related reads after synchronization - 2026-11-19

Implemented locally; widget publication and live acceptance remain pending.

The final workspace refresh now opts into concurrent services/steps reads,
after the booking record is loaded. Ordinary booking loads retain their
existing sequential reads. Request count and the per-reader pagination,
sorting and validation rules are unchanged.

Neither result replaces the workspace before both reads succeed, the request
is still current and the existing pending-edit check passes. No CRM function,
business write, checkpoint, audit or service-block size was changed.

Validation: 34 related local tests passed, including concurrent reads, default
sequential behavior, failure without partial replacement, late responses after
navigation, pending edits and sync completion only after refresh. The gain has
not been measured against live Zoho latency. This increment targets the final
screen refresh; it does not shorten the server-side service-block loop.

The next increment should examine repeated reads/coordinator work within the
published service-block flow as a separate change, with its own validation.

## 2. Reuse the same-request step read in item blocks - 2026-11-19

Published in CRM and reread: `syncservicesfromezuswithtoken`, ID
`616617000144881591`, active, no draft, REST disabled. The published source
matched the prepared change after whitespace normalization.

Only item blocks with empty step-create and step-update lists reuse the
validated `Booking_Steps` read already performed in the same invocation.
This saves one complete paginated step-list read in each such block.
Non-block calls and all other block modes keep their existing readback.
The initial read's pagination/error checks, source validation, claims,
checkpoints, audit, writers, block sizes and downstream code are unchanged.
No snapshot is cached across requests.

Validation before publication: 42 in-memory scenarios ran the exact readback
selection fragment translated to JavaScript against mocked reads. They checked
result equivalence, the one eligible read omission, fallback reads when step
mutations exist and error propagation. This is a focused simulation, not a
full Deluge execution or a live concurrency/performance test. Zoho accepted
the function update and its published source was verified afterwards.

Additionally, 62 related local widget tests passed. These cover client refresh
and recovery behavior, not deployed Deluge behavior. No real synchronization
was launched, no checkpoint/booking was modified for testing and no remote
function source was saved locally. Actual latency savings remain unmeasured.

This server change applies without a widget deployment. Increment 1 remains
local and still requires widget publication separately.

## 3. Calculate legacy full-itinerary fingerprints only when needed - 2026-11-19

Published and reread: `sync_serviceblockclaim`, ID `616617000178893813`,
active, no draft, REST disabled. Published source matches the prepared change
after whitespace normalization.

The helper previously serialized and hashed the full itinerary before checking
the saved plan, even though only pending version-1 plans used that value.
That exact calculation now runs inside the version-1 comparison. Version-2
plans, new plan creation and early exits no longer perform this unused work.
Legacy comparisons, version-2 structural checks, claims, checkpoint order,
completion/uncertainty handling and all business writers are unchanged.

Validation: 60 in-memory cases exercised the exact old/new legacy expressions
inside a simulated version/state matrix with small and large synthetic source
strings. Decisions matched and the unused full-source hash was absent from
all 30 version-2 cases. A reversible source comparison verified that only the
placement of this calculation changed. This is an isolated expression/branch
simulation, not full Deluge execution or a timing benchmark.

Zoho accepted the update; source and metadata were reread afterwards. No real
synchronization was executed and no remote source was saved locally. This is
a bounded CPU/allocation saving; it removes no CRM/Ezus requests and its
effect on elapsed time has not been measured. Increment 1 remains local.

## 4. Reuse same-invocation coordinator status - 2026-11-19

Published and reread in dependency order:

- `sync_serviceblockclaim`, `616617000178893813`.
- `syncservicesfromezuswithtoken`, `616617000144881591`.
- `wmc_syncprojectfromezus`, `616617000178169016`.

The coordinator now passes its successful begin/status response, with booking,
operation, kind and state binding, through the internal service call. Only a
matching Pending operation with exactly one completed service manifest and no
duplicate, unknown, Started or Uncertain service-block states can reuse it.
Missing/malformed/ineligible snapshots fall back to the original status call.
No operation snapshot is persisted or reused across invocations, and no public
widget argument supplies it. The fresh block claim still runs before every
writer; a stale selection that is already completed is skipped, and an
uncertain or closed operation still blocks. This removes one checkpoint-status
call (including its header read and phase listing) per eligible invocation.

The unchanged checkpoint function confirms that completed phases cannot be
unlocked by review. Shared claim/checkpoint code and business writers were not
modified. The helper was deployed first, the service caller second and the
coordinator last; older callers retain the fallback throughout deployment.

## 5. Expand same-request step-read reuse to other non-step blocks - 2026-11-19

The increment-2 guard now also covers commission, service-retirement and
step-retirement blocks. They do not prepare step writes before this readback.
Reuse still requires both step-create/update lists to be empty and uses only
the validated initial read within that invocation. Step blocks, non-block
callers, unknown modes and any prepared step mutations retain their readback.
All source validation, fixed retirement IDs, actual retirement checks and
business writes remain unchanged.

Validation for increments 4/5: 23 in-memory coordinator/status/fresh-claim
scenarios and 50 exact-fragment read-selection scenarios passed, plus 82
related local widget tests. Simulations use translated fragments and mocks;
they do not establish full Deluge execution, live concurrency or latency.
Zoho accepted all three updates; published sources matched prepared changes.
No business synchronization was executed and remote source stayed in memory.

## 6. Larger-block evaluation - 2026-11-19

Evaluated but not enabled in production. The current sizes remain 4 steps,
8 service items and 2 retirements. For 23 steps and 77 items without retirements,
raising sizes to 5/10 would reduce service-phase tasks from 17 to 14 including
the commission task. This count is not an instruction-budget measurement.

The documented 23-step/77-service incident exhausted the Deluge instruction
budget before block splitting. Source-wide traversal and nested helper costs
remain data-dependent, and current evidence does not establish sufficient
headroom for larger blocks. A controlled runtime-budget measurement is needed
before increasing these production limits. No larger-block behavior was
published or claimed as validated.

The two published read optimizations apply server-side without a widget
deployment. Actual elapsed-time savings remain to be measured. Increment 1
still remains local pending widget publication and live acceptance.

## 7. Skip completed coordinator phase claims - 2026-11-20

Published and reread `wmc_syncprojectfromezus` (`616617000178169016`).
The coordinator builds a completed-phase map from its own successful begin
response in the current invocation. Missing, duplicate or unknown phase states
disable reuse. Project, traveler, service, alternative and audit phases already
Completed can skip their redundant claim. Pending writers retain the original
fresh claim. Completed phases cannot be reopened by the existing review helper.
No operation state is cached between invocations or supplied by the browser.

Validation: reversible isolated source comparison and 36 decision scenarios
using modeled claim outcomes. This is not a complete Deluge execution.

## 8. Defer timestamp conversion until a selected service needs it - 2026-11-20

Published and reread `syncservicesfromezuswithtoken` (`616617000144881591`).
The pure timezone/timestamp helpers were read remotely before this change.
Their original conversion fragment now runs once per step, immediately before
building its first selected ordinary service. Steps without such a service do
not run it. Date parsing used for numbering, optional/cancelled handling,
commission calculations and the conversion expressions remain unchanged.

Validation: reversible source comparison and 36 selection/placement scenarios
with a stub converter, covering empty steps, no selected services, multiple
selected services, empty/date-only timestamps and conversion failure. These
scenarios check placement and output reuse, not real timezone conversion or
the Deluge runtime. No timezone helper was modified.

## 9. Confirm completed manifests before source reads - 2026-11-20

Published helper first, then service caller:

- `sync_serviceblockclaim` (`616617000178893813`).
- `syncservicesfromezuswithtoken` (`616617000144881591`).

With a matching server-supplied same-invocation Pending status and exactly one
Completed service manifest, the service function claims that manifest before
loading CRM services, Ezus steps or CRM steps. If its supported, nonempty,
bounded task list is entirely Completed with no missing, duplicate or extra
service-block identities, it returns blocks_complete without those reads.
Otherwise, it passes the freshly verified immutable manifest claim to the
helper; identity checks permit reuse, and older/ineligible callers keep the
original claim fallback. Thus ordinary pending blocks relocate that claim
rather than adding another one. Every pending block writer retains its own
fresh block claim. No shared checkpoint/guard function was changed.

Validation: 217 modeled eligibility scenarios covering manifest versions,
1/4/17/160 tasks, missing and duplicate rows, extra blocks and
Pending/Failed/Started/Uncertain states. These are model simulations, not
execution of the complete Deluge functions or a concurrency test.

## 10. Avoid redundant supplier fallback searches - 2026-11-20

Published and reread `syncservicesfromezuswithtoken` (`616617000144881591`).
Tourplan fallback reference queries now include only suppliers unresolved by
the current invocation's Ezus-ID CRM lookup. A shared Tourplan reference is
still queried if any unresolved supplier needs it. Existing fallback selection,
Ezus supplier-name priority and error handling are unchanged.

Validation: 38 modeled old/new resolution scenarios, including shared fallback
references, empty references and failed fallback lookups, produced identical
supplier IDs while omitting redundant fallback requests.

Products and Ezus supplier data remain fresh per invocation. No persistent
cross-block cache was introduced: that would require a separate freshness and
invalidation contract. Existing per-invocation product/supplier caches remain.

### Publication and verification limits for increments 7-10

Each increment was published and reread before proceeding. Final remote source
and metadata checks confirmed all three modified functions active, without
drafts and with REST disabled. Zoho normalized function-reference names after
publication; verification accounted for those specific name changes.

The 80 local workflow-recovery, booking-sync-refresh, booking-refresh-parallel
and sync-audit tests passed. These cover widget behavior, not deployed Deluge.
An initial broader run also attempted four obsolete ezus-sync-server tests;
all four failed with ENOENT because they require removed local Deluge source
files. They are not accepted as server validation and no source fixtures were
restored. The supported local test selection subsequently passed.

No business synchronization was run, no booking/checkpoint was changed for
testing, and remote source stayed in memory. Block sizes, business writers,
audit semantics and uncertain-write protections were preserved. Actual elapsed
time savings remain unmeasured; functional acceptance in a real sync remains
pending. These server changes require no widget deployment; increment 1's
local widget refresh change still has its separate publication status.
