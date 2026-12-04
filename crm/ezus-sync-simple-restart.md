# Simple Sync restart and limited optimization 6 — 4 December 2026

## Current decision

Point 5 is set aside. No new synchronization schedule, workflow timer or
background registration is active. The published coordinator was reread and
has no references to the prepared background helpers. The schedule inventory
was read completely (17 entries); no background synchronization schedule exists.
Prepared private helpers remain unconnected and were not executed or deleted.

A deliberate Sync click now starts a new attempt instead of automatically
selecting a compatible pending operation. Stale operation IDs are removed from
fresh-start arguments. After that start, confirmed blocks continue under the
new attempt's identity within the same click. The existing bounded read policy,
duplicate-click lock and uncertain-response handling are preserved.

The existing published coordinator already archives previous safe attempts under
its guard before creating a new journal. It preserves CRM records and compares
them during the new import. A running or unknown business write still requires
checking its outcome; the new-start policy is not permission to repeat an
unconfirmed PAX creation or another uncertain writer.

For safely interrupted synchronizations, the local recovery card directs the
user to press Sync again, without a separate Continue/Close flow. Active,
uncertain and other workflow recoveries retain their existing controls.
Fresh attempts get fresh operation-bound source/detail caches and read budgets;
they can therefore repeat successful reads from the previous attempt. Automatic
continuations inside one attempt retain the API savings from points 1–4.

## Limited point 6: compact, fresh CRM indexes

The user retained point 6 provided it adds no scheduling or unnecessary
complexity. This delivery deliberately limits it to compact grouped reads.
Structural service planning and its safety checks remain unchanged; no new
cross-request CRM baseline cache or alternate state machine was introduced.

Published `sync_getbookingindex`, ID `616617000181202123`, is an internal
standalone helper with REST disabled. It reads a fresh scoped COQL index:

- Services: `id`, `Booking`, `Ezus_Item_Reference`, `Status_EZUS`.
- Steps: `id`, `Booking`, `Step_Reference`.

Each index takes one query for up to 2000 records, with explicit completeness,
membership, ID and source-reference uniqueness checks. HTTP errors, missing
pagination evidence or overflow stop rather than treating records as absent.
The original full reader is unchanged for other callers.

Published and reread `syncservicesfromezuswithtoken`, ID
`616617000144881591`: only its three full service/step reader call sites were
replaced. The consumed fields were checked against the current published source.
Business writers still freshly read the actual affected records and preserve
their existing comparison, identity and guard checks. Numbering, commission,
optional/cancelled rules, source snapshots and protected retirement are unchanged.

Example: 700 services plus 300 steps previously needed four plus two search
pages per ordinary item block; their indexes now need two queries in total.
For a small trip already fitting one page per module, query count stays at two
but response payload is smaller. This reduces CRM index reads, not additional
Ezus calls. Actual credit savings and latency were not measured.

## Validation and deployment status

No Ezus API request, real synchronization or pending-operation mutation was
performed. Two direct read-only CRM projection queries were checked against an
existing booking. Published function source was kept in memory, not exported.

102 focused local widget tests passed for new starts, workflow recovery, read
retry policy, refresh and editing recovery. Eight cases translated the freshly
reread index source in memory with mocked CRM, including 2000 rows, duplicate
references, wrong membership, incomplete results and invalid query arguments.
JavaScript syntax and git diff whitespace validation passed. These checks do
not establish real Deluge synchronization acceptance or production timing.

The compact index and service reader change are published. The new-click behavior
and simplified recovery card are local widget changes and require widget upload.
No packaging command, ZIP, screenshot or preview was generated. The traveler
chunking proposal (point 7) has not been implemented by this simplification.
