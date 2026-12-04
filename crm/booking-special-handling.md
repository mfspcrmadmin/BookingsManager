# Booking special handling

Local widget implementation; not published or validated in the embedded Zoho widget.

Metadata read from CRM Deals on 2026-11-24:

| Field | Type / contract |
| --- | --- |
| Cost_Breakdown | Small textarea, 2,000 characters |
| Has_WOW_Moment | Picklist: Yes, No, -None- |
| WOW_Moment_Details | Rich text, 50,000 characters |
| WOW_Moment_Services | Multiselect lookup to Booking_Services |
| Is_Hidden_Doorways | Boolean |
| Virginia_Notice | Boolean |
| VIP_Treatment | Picklist: actual values Yes, No, -None- |

WOW services use Deals related list `Booking_Services16`, paginated at 200 rows.
The linking module is `Bookings_X_Booking_S`, with `WOW_Moment_Booking` and
`WOW_Moment_Services` lookup fields. Service buttons use the native CRM record
navigation, not new browser windows.

Cost Breakdown uses native field metadata and record editability checks, the
existing record lease and `crmUpdateRecord` with `expectedRecord`. Pending edits
block booking changes and synchronization. An unconfirmed write keeps the text
and prevents another submission until the user checks CRM and reopens the editor.

The normal record projection can truncate rich text. Details therefore use the
[full rich text endpoint](https://www.zoho.com/crm/developer/docs/api/v8/get-rich-text-fields.html)
through the existing EU `crm_oauth_connection`, using the documented
[SDK connection invocation](https://help.zwidgets.com/help/v1.2/ZOHO.CRM.CONNECTION.html).
Native record and field access is checked first. No truncated fallback is shown;
failure shows a retry control. Live SDK access to this connection still needs
validation in Zoho. No remote functions were modified or executed for publication
verification, and no function sources were stored locally.

Local checks: 78 tests passed across special handling, overview, navigation,
booking switching, synchronization, financial view, communication and record
leases. JavaScript syntax and `git diff --check` passed. No previews or packages
were generated.

The special-handling DOM tests require `linkedom` (installed outside the project
for this run). Set `BOOKING_TEST_DOM` to its module path, then run
`node --test tests/booking-special-handling.test.cjs`.

Pending Zoho acceptance: embedded layout and tab navigation, effective user
permissions, full rich text via the SDK connection, real related service names
and navigation, and a controlled Cost Breakdown save/refresh with two sessions.

## Compact presentation refinement

The sidebar now leads with WOW Moment and a safe plain-text excerpt of its
description (up to 140 characters), followed by `View special handling`.
Negative/empty Cost Breakdown stays secondary. The detail view uses four white
cards in two columns, adapting to one column when the available panel width is
520px or less. WOW alone uses the gold star accent; Virginia Notice uses an
information icon and blue accent. Missing states retain a distinct pending
information treatment. Empty Sales/Reservations tag groups use inline labels
and controls to reduce height. Widget labels remain in English.

The reviewed Deals metadata contains only `Virginia_Notice` for Virginia:
there is no separate notice-detail field to display. No new CRM fields were
invented or created.

Validation for this refinement: 23 special-handling and tag tests passed, plus
an Edge layout test at wide and narrow panel widths, including long details.
No screenshots or preview files were produced. Live Zoho acceptance remains
pending as above.
