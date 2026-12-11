# FID review completion notification

Published and reread in CRM on 2026-12-10.

- Blueprint: Booking Handling (`616617000135728024`), Finish FID Review
  (`616617000135728061`), destination Review Done.
- The user removed native email action FID Reniew is Completed
  (`616617000156351151`). Remote reread confirms only the existing function
  action Updating When Transition Is Finish FID Review remains.
- `updatingwhentransitionisfinishfidreview` delegates to
  `bp_orchestratebookingtransition` with `fid_review_completed`.
- The orchestrator now calls `notif_sendfidreviewcompleted` after a successful
  Ezus stage update (or its existing no-project skip). Ezus-reference entry
  requires exactly one matching CRM booking.
- Recipient: current booking Owner, resolved through the existing CRM user helper.
  Reviewer: actor from the verified latest DealHistory event.
- `notif_renderfidreview` builds the HTML email in code with a navy header,
  booking reference/name, complete review note history and a Bookings Manager
  link using WebTab3 with bookingId and view review-notes.
- Notes use v8 fetch_full_data, never the truncated rich-text value from the
  ordinary record response. Version 1 JSON includes authors, timestamps, body,
  bold, underline, text/background colors and legacyText. Invalid JSON fails
  before sending, rather than exposing the serialized document.
- Communications records use a unique Dedup_Key derived from booking and stage
  event. Existing requests are never automatically resent; uncertain delivery
  requires review. Only Review Done events after the activation cutoff embedded
  in the published history query are accepted.
- Outgoing content is not truncated to the 32,000-character archive field limit;
  oversized HTML has a hash and explanatory archive note in the audit model.

Validation: CRM compilation/publication succeeded; all three published sources
were reread and matched the intended source in memory. Blueprint action removal
was verified remotely. No business function was executed, no stage was changed,
and no test or historical email was sent. The next genuine Finish FID Review
transition still needs runtime delivery verification.

Deployed CRM functions are the source of truth. No function source is stored here.
