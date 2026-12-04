# Itinerary chunk readback correction — 2026-12-04

MFSP26111183 failed while saving the first itinerary page in operation
616617000181367050. Its first stored chunk contains 23,988 JavaScript string
units; the capture writer splits at 24,000 Deluge string units and requires exact
readback. Earlier failed attempts have the same stored length. These measurements
confirm the failing storage boundary, but do not distinguish CRM text
normalization from differences in Unicode handling between runtimes.

The latest operation has completed project and travelers checkpoints only. It
has no service plan or service writer checkpoint; the snapshot manifest has zero
captured pages. Project and traveler writes had already occurred before this
failure, so the error's "no business write" wording applies to the itinerary
service stage rather than the whole synchronization.

Published `sync_sourcepage` (616617000181171103) now encodes the complete page as
UTF-8 Base64 before splitting into 24,000-character ASCII chunks. Version 2 page
envelopes validate both encoded and decoded lengths/hashes. New chunk keys use
`_b64_c` so an incomplete old raw chunk cannot be accidentally reused. Version 1
complete pages remain readable. The existing 960,000-character raw page limit,
four-million-character snapshot limit, ownership checks and strict readbacks
remain; the encoded limit is 3,840,000 characters, up to 160 chunks. Base64 can
increase CRM storage and chunk calls; it introduces no additional Ezus reads.

Publication was reread and verified active, with no draft and REST disabled.
Zoho removed redundant parentheses in the version predicate; this was the only
source normalization observed. The reread published source passed 22 translated
in-memory contract scenarios, including Unicode/markup preservation under
simulated text normalization, old page compatibility, incomplete raw chunk
isolation, corruption, pagination and lost acknowledgements. These simulations
do not execute Deluge or prove live CRM storage behavior. Syntax and whitespace
checks passed for the local harness.

No Ezus API requests, real synchronizations or booking-data repairs were run.
Live acceptance remains pending a user-triggered Sync retry. No scheduler,
background function or widget publication was added by this correction.
