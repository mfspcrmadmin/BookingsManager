# Prepayment service relationship lifecycle

Implemented 1 December 2026 after investigating MFSP2607422.

## Confirmed case

Prepayment 616617000174362039, due 22 December 2026, EUR 7,825.85, belongs to
request 616617000174362025 for Four Seasons Madrid. Its Vendor_Payment and
Vendor_Invoice were empty and the allocation query returned no invoice rows.
Junctions 616617000174362031 and 616617000174362035 belonged to that request but
had empty Booking_Service lookups. The previous client rejected these links.
No prepayment or junction was deleted during this investigation or implementation.

## Confirmed prepayment deletion in the widget

The confirmation dialog, invoice/payment checks, request/booking checks and
shared-instalment behavior remain. An explicitly empty Booking_Service lookup is
now eligible for junction cleanup; an absent field is an access/schema error,
not evidence of an orphan.

The client captures relationship IDs and their request/service bindings, then
rereads them before deleting the payment. Real services still require an exact
ID and matching booking. Empty links never cause service reads or updates.
After the last instalment is deleted, cleanup verifies the request's booking and
each captured binding again before removing a junction. Reassigned relationships
are preserved. The request is retained if new relationships or payments appear.
Known confirmed deletion IDs may be excluded from a lagging COQL index; unknown
missing rows are never assumed deleted. Partial cleanup can be retried in the
open dialog without deleting the payment again.

## Prevention in service synchronization

The published `settlements_deleteservice` used by `audit_syncwrite` previously
checked passenger dependencies and deleted the service without handling its
prepayment junctions. This route can therefore leave empty service lookups. The
specific historical writer responsible for the two case junctions is unconfirmed.

The function now scans the service's prepayment junctions with complete bounded
pagination. For nonempty results it verifies exact junction/service identities,
request ownership and matching booking, and checks the service version again.
Passenger assignment/history protection is unchanged. The additional record
reads are skipped for services without prepayment junctions.

Only after CRM confirms deletion of the exact service does the function remove
the captured junctions, after rechecking their request binding and confirming the
service lookup is empty or still points to that deleted service. It never writes
or deletes Prepayments, Prepayment_Requests, invoices or supplier payments.
The response records captured and cleaned relationship IDs. Changed/hidden
fields, failed reads, unconfirmed deletions or interrupted cleanup return explicit
partial evidence instead of claiming complete cleanup. This is scoped to the
shared synchronization deletion route, not a bulk sweep or a guarantee about
manual deletions made outside it.

Published source was read before edits and reread after publication. It remained
in memory; no local Deluge source/fixture was created. Runtime behavior was
simulated in memory with mocked CRM boundaries; no business function was executed
to verify publication. Widget tests exercise the real client functions against
mocked CRM, including financial protections, shared instalments, changed bindings,
hidden fields, concurrent relationships, index lag and retry of partial cleanup.

The server prevention is published. The client cleanup requires widget upload
and a normal explicit deletion confirmation; this does not assert that the case
prepayment has been deleted or that live acceptance has completed.
