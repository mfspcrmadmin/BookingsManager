# Ezus API optimizations 1–2 — 4 December 2026

Follow-up publication and validation: [points 3–4](ezus-api-optimizations-3-4.md).
That follow-up also fixes token availability in cached-source continuations.

## Published scope

Read and changed the current CRM sources in memory; no function source, backup,
payload fixture or function export was saved in this project. No Ezus API call,
business synchronization, recovery continuation or existing-record migration was
executed for development or publication validation.

Published, compiled and reread, active without drafts and REST disabled:

| Function | ID | Change |
| --- | --- | --- |
| `wmc_syncprojectfromezus` | `616617000178169016` | Inspect durable progress before external reads; select project reads by pending phase and source capture state. |
| `sync_sourcepage` | `616617000181171103` | Internal immutable page/chunk storage with binding, checksums and readback. |
| `sync_itinerarysnapshot` | `616617000181207087` | Internal durable capture, one missing source page per continuation; validated reconstruction for subsequent blocks. |
| `sync_serviceblockclaim` | `616617000178893813` | Bind new plans to `source_snapshot_version=1`; preserve legacy plans and existing claims. |
| `syncservicesfromezuswithtoken` | `616617000144881591` | Use captured source for new step/item/commission blocks; retain current-source retirement checks. |

The coordinator readback differed only by Zoho removing redundant parentheses
around an AND expression; the normalized expression and its published selector
were rechecked. The other prepared sources matched their readbacks after
whitespace normalization.

## Point 1: phase-aware project reads

The coordinator now opens/verifies the journal before external reads. A confirmed
operation exits before token/project access. A traveler-only continuation does not
read the project, and audit-only continuations do not read Ezus. New captured-source
plans do not reread the project for every ordinary service block.

For new snapshot plans, project/alternative checks remain before capture, before
the first business block, before retirement blocks and before finalizing the
alternative link. A change from the captured main alternative stops the operation.
The actual booking/project link and writer claims remain current CRM checks.

## Point 2: operation-bound itinerary capture

Only new step-mode plans use capture. An existing service manifest without a
snapshot keeps the prior live-source route; it is not silently converted midway.
Each continuation captures at most one missing Ezus page, with no automatic HTTP
retry in this new capture path. Confirmed pages survive interruption. A saved page
whose acknowledgement was lost can be recovered before another Ezus request.
An interruption before the page receipt was saved can require rereading that page;
existing chunk conflicts stop rather than mix changed payloads.

New technical records use `Widget_Operation_Steps`, unique `ezsrc_<operation>` keys,
`Kind=sync_source`, and `Parent_ID=src_<operation>`. They are deliberately outside
the business operation's child-phase listing and its 200-row safety boundary.
Raw source chunks are at most 24,000 characters; page envelopes contain ordered
record IDs, hashes, cursor bindings and lengths. No token, password or API key is
stored. Every save is followed by direct readback. Existing module permissions
apply; captured itinerary content can include notes already present in Ezus.

Limits: 100 pages, 40 chunks per page, 960,000 characters per page, four million
characters per capture, and 24 hours of validity from initial capture. Limits or
expiry stop the operation; they never replace a source under completed writers.
Technical capture rows remain available for diagnosis; no retention/deletion
scheduler was introduced. Storage retention requires a separate later policy.

Before a block can write, the complete captured itinerary is reconstructed and
checked for missing/duplicate step/item references. Missing or corrupt captured
data cannot fall back to a live download for a snapshot-bound manifest. Incomplete
item-count evidence retains the existing no-retirement behavior. Retirement blocks
still read the current Ezus itinerary and apply the existing protected deletions.
Content changes after capture belong to a subsequent synchronization; this is an
operation snapshot, not an atomic lock of the project in Ezus.

## Consumption and remaining limits

For a new full synchronization without retirement, source changes or failures:
approximately four project reads, one traveler read and P itinerary-page reads,
plus the unchanged product/supplier detail reads and token renewal when needed.
Example: 23 steps / 77 entries / 17 blocks / one itinerary page: baseline reads
fall from approximately 39 to 6, saving 33 calls before detail reads. At three
pages, approximately 73 to 8, saving 65 calls. These are control-flow estimates,
not measured production consumption or latency. Retirement, retries, old clients,
legacy plans and separate initiations change these figures.

Product/supplier caching across blocks, retry coordination, background execution,
CRM read batching and passenger chunking remain outside points 1–2. Captured pages
still need CRM reconstruction per block; runtime/CRM-volume improvements and real
large-trip acceptance remain unmeasured. No uncertain writer is automatically
replayed, and closing the browser still pauses client-driven continuation.

## Local widget and validation

`app/js/workflow-operation-api.js` now allows 400 confirmed responses per chain,
covering 100 page captures plus 160 service blocks and final receipts. The last
observed response is retained at the ceiling without sending an extra request.
This widget source change is local and requires widget upload; no ZIP was created.
Older clients can stop at their earlier ceiling and retain the saved operation.

Validation performed without real CRM/Ezus business execution:

- 128 simulated cases for the first published project-read selector.
- 136 simulated cases against the final published coordinator selector, including
  missing mandatory source, retirement, first writer and final-alternative reads.
- 19 cases translating freshly fetched storage/capture sources in memory with
  mocked CRM and Ezus, including 100 pages, lost acknowledgements, checksum damage,
  missing pages, cursor cycles, duplicate references, expiry and changed binding.
- 9 cases for the exact service source-selection branch and pending-capture return.
- 82 local widget tests passed for recovery, timeouts, restart and sync refresh,
  including a 265-response chain on one operation. JavaScript syntax and
  `git diff --check` passed.

The reusable capture contract runner accepts source strings in memory:
`tests/sync-source-snapshot.contract.cjs`. Do not add local deployed-source
fixtures to run it. These simulations and Zoho compilation/readback do not prove
Deluge runtime budgets or real business acceptance. Controlled live validation
must be separately budgeted before any Ezus query; none was performed here.
