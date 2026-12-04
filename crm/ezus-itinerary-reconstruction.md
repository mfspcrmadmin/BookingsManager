# Itinerary reconstruction — performance point 2

Published 4 December 2026 after reviewing current remote sources. Source text
remained in memory. Functions changed:

- `sync_sourcepage`, 616617000181171103: added guarded `load_pages` action.
- `sync_itinerarysnapshot`, 616617000181207087: uses that action when a capture
  is complete, instead of invoking the individual page loader for each page.

Previously, reconstruction used three ownership getRecordById reads, a page
search and a page getRecordById per captured page, plus one getRecordById per
chunk. For P pages and C chunks this was 5P+C CRM reads inside the page reader.
The new path validates ownership once (three reads) and retrieves snapshot rows
in ordered COQL batches of 200, with explicit more_records checks. It builds
indexes in memory and reconstructs pages in cursor order. For up to 200 snapshot
rows this uses four CRM reads. An example with ten pages and thirty chunks falls
from 80 reads to four, excluding the unchanged surrounding coordinator/root
reads. This is a call-count comparison, not a measured wall-clock speedup.

The batch is scoped to the operation's source parent, with a 2,000-row ceiling
and at most ten CRM queries. Root and orphan technical rows can be included;
duplicate keys/IDs and foreign bookings/parents stop reconstruction. Required
pages and chunks must exist and retain their original identities, states,
versioned envelopes and hashes. Both encoded and decoded page checksums remain.
Page cursor continuity, final cursor, total length and duplicate step/item
references remain checked. Missing, truncated, corrupt or unconfirmed data stops
without an Ezus refetch. The ownership lease must remain unexpired through
reconstruction; business writers retain their separate fresh authorization.

Raw version 1 and UTF-8 Base64 version 2 pages remain supported. Capture/save
readbacks are unchanged. Service planning, numbering, commission calculation,
retirement rules, block sizes and business write batches are unchanged. This
change reduces CRM round trips; it still reconstructs and validates the whole
captured itinerary per continuation, preserving the existing full-source
planning contract. Selective source loading would require a separate redesign
of that contract and has not been introduced.

Validation: reread published sources matched after formatting normalization;
both functions active, no drafts, REST None. The published sources passed 25
translated in-memory contract scenarios, using mocked CRM/Ezus. Coverage includes
100 pages across two CRM batches, no individual page/chunk reads during batch
reconstruction, Unicode/markup, legacy pages, lost acknowledgements, corrupt or
missing chunks/pages, duplicate/foreign batch rows, absent pagination metadata,
short pagination, HTTP failure and cursor-chain corruption. These simulations do
not execute Deluge or verify a live business synchronization.

A read-only CRM check on existing technical rows for operation
616617000181367050 verified that COQL selected the full 23,988-character stored
chunk identically to getRecord; no data was changed. Local harness syntax and
whitespace checks passed. No Ezus requests, real synchronizations, schedules,
widget packages or previews were executed. Real-trip latency remains unmeasured.

COQL supports selecting multiline fields; its multiline restriction applies to
criteria, where this query uses only the source parent:
https://www.zoho.com/crm/developer/docs/api/v8/COQL-Limitations.html
