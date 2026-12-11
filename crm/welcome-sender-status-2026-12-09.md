# Welcome sender: pending CRM publication

Requested sender: welcome@madeforspainandportugal.com.

Authorized active CRM users verified on 2026-12-09:

- Laura Gutierrez: laura@madeforspainandportugal.com, 616617000004053070.
- Paloma Garcia-Mares: paloma@madeforspainandportugal.com, 616617000004053072.
- Natalia Aguilar: natalia@madeforspainandportugal.com, 616617000004053068.
- Maria Martinez: martinez@madeforspainandportugal.com, 616617000004054001.

Local selector filters the welcome option by the current user's email.

Published source of comm_sendcommunicationdraft and
comm_updatecommunicationdraft was inspected. The sender is not supported by the
published dispatch. Publication through updateFunction failed with INVALID_REQUEST
using both API name and function ID 616617000169865138. No successful publication
or email delivery is claimed.

To finish: reread current deployed sources, add the welcome sender to the send
allowlist and literal dispatch branches with and without attachments, and restrict
its use to the four authenticated actor emails above in both draft editing and
sending. Publish and reread both functions. Confirm Zoho accepts the verified
sender. No business function should be executed merely to verify publication.
Deploy the local widget separately. No function source is stored in this project.
