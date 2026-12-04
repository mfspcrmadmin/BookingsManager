# Shared passenger email correction — 24 November 2026

Published and reread CRM function `synctravellersfromezuswithtoken_1`
(`616617000144881519`, internal Standalone, existing arguments preserved).
No real synchronization, passenger mutation, email delivery or recovery-state
change was executed to validate publication. Existing widget work was preserved.
Function source was kept in memory only, as required by AGENTS.md.

## Confirmed incident

MFSP147215E, booking `616617000158894023`, Ezus project
`c6e78a84-bcd5-4284-a30e-58653977332a`, has two distinct source passengers sharing
one email. PAX.Email is not configured unique. The previous sync used the global
email-first `checkIfTravellerExists` helper, causing both to resolve to one PAX.
It also read only the source `id`, while the Ezus traveller view exposes
`reference`. The existing booking relation had no saved source reference.

## Published behavior

- Prefer the individual Ezus reference, with legacy id fallback. Validate source
  identifiers and aliases, including duplicates, before any writes.
- Reuse exact source bindings in this booking. When both reference and legacy id
  exist, reuse a verified old id binding and update it to the canonical reference.
  Contradictory canonical/legacy bindings fail before writes.
- For relations without a source binding, match only profiles already linked to
  this booking, using trimmed, case-normalized first name and surname. Conflicting
  available birth dates or passports disqualify a candidate. Ambiguous candidates
  or two source travellers selecting one PAX stop before any write.
- Email does not establish identity. Different passengers can keep the same email.
  There is no automatic global deduplication by email or name between bookings.
- Build the complete identity plan before starting PAX/profile/relation writes.
  Continue to preserve enriched nonempty CRM fields and existing trip-note rules.
- Existing cleanup, empty-source preservation, skipDeletes behavior and active
  service-assignment guards were preserved. The cleanup portion was checked
  unchanged against the previously published source.

Only the sync function was changed; the shared global matching helper was not
modified for unrelated callers.

## Validation and acceptance

CRM accepted/compiled the update and a subsequent source read matched the final
intended source exactly. Seventeen in-memory assertions exercised a translation
of that source's control flow with simulated CRM/Ezus/HTTP operations. They cover
shared email, preserving the existing first passenger, separate second passenger,
repeat synchronization without new writes, legacy id inputs, missing/duplicate
references, ambiguous local matches, same-PAX collisions before writes, avoiding
global matching, conflicting birth dates, empty source, active assignment guards,
legacy-to-canonical migration and conflicting/duplicated aliases.

For MFSP147215E the simulation retained the existing PAX, created one additional
PAX and booking relation, and retained the shared email. The second simulated run
performed no writes. These are simulated results, not changes to the real booking.
Translation does not substitute for acceptance in Deluge with a real sync.

At the last read, the real booking still had its original single PAX relation.
The latest travelers operation `616617000179988476` was Pending, with its travelers
phase Failed and retry_safe=true. After checking current status in the widget,
continue that persisted operation rather than creating a second synchronization.
Actual passenger synchronization and end-to-end acceptance remain pending.
