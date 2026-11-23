# Booking WorkDrive folder reuse

Verified publication: 2026-11-19.

- CRM function: `createbookingworkdrivefolder`, ID `616617000159663135`.
- Existing folders are looked up by exact name within the agency/year parent.
  A matching folder is reused and its ID is saved to `Deals.Booking_Workdrive_Folder_ID`.
- If folder creation fails, returns no confirmed ID, or throws an exception,
  the helper searches that same parent/name again before returning an error.
  This also applies to the year folder. The fallback does not attempt another create.
- A failed or incomplete search, missing confirmed ID, CRM association failure,
  or requested Desk update failure still returns an error. Errors are not
  converted to success merely because a folder ID exists.
- The widget gateway continues calling this helper with CRM update enabled
  and Desk update disabled. No widget deployment is needed for this backend fix.

The published source was read before editing and reread after publication;
the reread matched the prepared change. Source was kept in memory only.
No business function was executed to verify publication. The five related
local widget tests passed; they use mocks and do not verify live Deluge behavior.
An actual duplicate-folder or concurrent-creation case remains untested live.
