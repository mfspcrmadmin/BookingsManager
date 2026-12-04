# Block sizing — performance point 3

Published 4 December 2026 in `sync_serviceblockclaim`
(616617000178893813). Current remote planner, service consumer, checked batch
writer and operation checkpoint sources were reviewed in memory; no function
source was saved locally.

Newly generated plans with `source_snapshot_version=1` use eight steps per range
instead of four. Item ranges contain up to sixteen positions instead of eight,
subject to a conservative per-range work estimate capped at 24: number of items
plus distinct nonempty product references plus distinct nonempty supplier
references. References are counted afresh in each range; cached results from
earlier ranges are not assumed. Identical product/supplier text still counts as
two distinct detail types. Optional/commission rows retain their positions and
are counted conservatively even where the consumer does not fetch their details.

Eight fully distinct product/supplier pairs cost 24 and still produce a maximum
eight-item range. Sixteen shared-reference items cost 18 and fit one range.
Mixed ranges stop before exceeding either limit. This heuristic bounds planned
work; it is not a measured runtime guarantee. Service writer batch limits remain
unchanged and comfortably exceed the sixteen-item maximum.

Legacy live-source plans retain four-step/eight-item sizes. Existing saved plans
are selected using their stored ranges; deployment does not rewrite them. The
existing guarded structural-replan path uses the same bounded range policy for
any replacement plan it legitimately creates and retains its phase fencing.
Delete-services/delete-steps ranges remain at two; commission remains one.
The 160-task ceiling, plan-size limit, source hashes and fresh writer claims are
unchanged. No scheduler or background continuation was introduced.

Example: 80 items sharing one product and supplier, 20 steps and no retirements:
five step blocks plus ten item blocks plus commission = 16 previously; three
step blocks plus five item blocks plus commission = nine now, 44% fewer blocks.
This estimates continuations, not time saved. Operation-bound detail caching
continues to preserve the existing Ezus call savings.

Validation: reread publication matched after whitespace normalization; active,
no draft, REST None. Eleven translated in-memory planner contract scenarios
passed against the published source, with mocked checkpoints. They cover cold
and shared references, mixed/empty references and boundary sizes, full contiguous
item coverage, separate detail types, legacy ranges, retirement sizes, existing
plan preservation, structural replan phase fencing, 1,600 repeated items,
capacity rejection without partial plan persistence and uncertain-step priority.
Local syntax and whitespace checks passed. These simulations do not execute
Deluge, business writes or real integrations. No Ezus API requests or real
synchronizations ran; live-trip timing and timeout acceptance remain pending.

Business write batching (performance point 4) is outside this change.
