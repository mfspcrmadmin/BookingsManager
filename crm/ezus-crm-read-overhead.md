# CRM read overhead reduction — point 1

Published on 4 December 2026 after reviewing current remote sources of
`sync_ezusread`, `sync_ezusdetail`, `sync_writecontext` and the coordinator.
Only `sync_ezusread` (616617000181209099) changed.

For requests carrying an existing guard ID, the shared reader previously read
the operation header and booking twice before reserving its Ezus request. There
is no acquisition or business write between those pairs of reads. It now reads
each once, alongside the guard, and performs the complete binding validation on
that fresh set. It also derives the retry-budget fingerprint from that same
header rather than the earlier header.

Requests that acquire a guard or resolve a claimed attempt retain their initial
binding check and revalidation after the guard boundary. Business write-context
checks, reservation/outcome persistence and readbacks, detail-cache checksums,
guard expiry, retry counters and quota handling remain in place. No data is
reused between requests and no caller-provided validation result is trusted.

Saving: two CRM getRecordById calls per shared reader invocation with an explicit
borrowed guard, including new product/supplier detail reads and itinerary page
reads. For 100 such invocations, this removes 200 CRM reads. It does not change
the number of Ezus calls. No measured latency or percentage speedup is claimed.

The published source was reread and matched exactly; metadata confirmed active,
no draft, REST None. The published source passed 24 translated, in-memory
contract cases using mocked CRM and HTTP. New cases verify one header/booking
read, reject changed bindings and expired guards before HTTP or reservation,
and preserve revalidation when data changes during guard acquisition. Existing
cases cover quotas, errors, lost acknowledgements and retry bounds. Local syntax
and whitespace checks passed. These checks do not execute Deluge or establish
live synchronization timing.

No Ezus API requests, business synchronizations, schedules, widget packaging or
booking-data repairs were executed. Points 2–4 (itinerary reconstruction, block
size, business batch writes) are outside this change.
