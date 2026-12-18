# Assign Reservation orchestration

Verified publication: 2026-12-04. Function source was read and updated in memory;
no local Deluge source or response dumps were saved.

## Published CRM changes

- `bp_orchestratebookingtransition`: `assign_reservation` requires the destination
  Stage `Reservation In Progress` and delegates to the assignment journal.
- `wmc_assignmentrun`: new reservation assignments perform CRM/Desk ownership,
  Ezus stage, full Ezus synchronization, then reservation/sales notifications.
  `assignment_sync_required` versions the persisted plan; historical operations
  retain their previous plan. Reopening the same event reuses its receipts.
- `widget_operationcheckpoint`: reconciliation requires the sync receipt for
  the new assignment plan.
- `widget_reconcileoperation`: the new reservation plan can reconcile a completed
  synchronization child using its existing verified receipt rules.
- `widget_workflowrecovery`: protects resources until the new sync phase completes.
  The installed widget's authenticated `assignment_start` entry now calls the
  central orchestrator after its existing actor, destination and recent-event
  checks. `resume` continues the existing journal without another transition.
- `bp_assign_reservation` / **BP Assign Reservation**: published Automation wrapper
  for the Blueprint. Function ID `616617000181411003`; automation action ID
  `616617000181460003`; argument `bookingId` maps to `${!Deals.id}`.

Every changed function and the wrapper were reread from the published-code API.
No business function or real Blueprint transition was executed for validation.
Publication and static checks do not prove actual email delivery or live sync.

## Required manual Blueprint configuration

Blueprint **Booking Handling** (`616617000135728024`), transition
**Assign Reservation** (`616617000174737001`): in **After**, associate the existing
custom function **BP Assign Reservation**, mapping `bookingId` to Booking ID,
then save/publish the Blueprint. Leave the transition without mandatory inputs;
the widget already requires and saves `Reservation_Rep` before transitioning.
Do not also add independent owner updates or email alerts to this transition.

The API rejected association with `INVALID_DATA`: "The action does not belong
to the current module of the transition", despite the action metadata showing
Deals / Bookings (`616617000000000049`). Rereading the transition confirmed its
actions are still empty. The old **Assign to Reservation Rep** transition was
not modified or removed.

The installed widget remains compatible through `assignment_start`; after manual
Blueprint association it reuses the event-bound journal rather than replaying
confirmed steps or notifications. No widget source, deployment or packaging was
needed for that server-side compatibility change.

End-to-end acceptance with an authorized real/test booking is still pending.

## Simplificaci?n de la sincronizaci?n ? 04/12/2026

Autorizaci?n: el usuario pidi? simplificar las asignaciones tras acordar conservar sus recibos de responsables y notificaciones. Se public? y reley? wmc_assignmentrun (616617000178237057).

Las operaciones nuevas persisten assignment_sync_mode=direct_v1. Su fase sync llama una sola vez a sync_simpleimport, sin iniciar una recovery hija ni guardar su enlace, consultar sus pasos o continuar sus bloques. En ese modo se omite adem?s la b?squeda de snapshots hist?ricos sync_full anterior al evento. La respuesta debe confirmar success=true, error=false, completed=true, el mismo booking y ausencia de partial/pending/dry_run antes de permitir notificaciones.

La cabecera de asignaci?n conserva su propio plan y recibos. Al reabrir el evento se relee el modo persistido: una operaci?n hist?rica sin direct_v1 conserva su sincronizaci?n hija/preflight anteriores, incluso si se llega al mismo evento sin operationId expl?cito. No se repiten fases ya completadas ni se deduce ?xito de una respuesta perdida. Un fallo de importaci?n solo se declara retry_safe si el importador confirma writes_started=false; los resultados parciales o inciertos mantienen el bloqueo de la fase. No se marca ninguna operaci?n antigua como completada por esta publicaci?n.

El bloque de notificaciones se compar? con la fuente previa y permanece id?ntico. Se conservan la identidad de evento, el control de responsables y destino, la prioridad, la propiedad CRM/Desk, el cambio de etapa Ezus y la protecci?n de comunicaciones. No se retiraron las recoveries de preparaci?n/presupuestos ni las propias de asignaci?n.

Validaci?n: compilaci?n de Zoho, comparaci?n de tokens con la fuente publicada y 14 contratos simulados con esa fuente en memoria (tres transiciones, errores, respuesta parcial/perdida, identidad ajena, fallo previo a escrituras, continuidad por fases, operaci?n completada y compatibilidad hist?rica). Runner tests/assignment-simple-sync.contract.cjs, sin fuentes Deluge locales. Pasaron 106 pruebas locales de Blueprint, workflow recovery y sincronizaci?n directa. No se ejecut? una transici?n, importaci?n o notificaci?n real para probar publicaci?n. La aceptaci?n en uso y el ahorro medido siguen pendientes.

El cambio de esta entrega es de servidor: no requiere publicar otro widget. No se guardaron fuentes remotas, ZIPs, capturas ni previews. Los cambios de frontend de entregas anteriores siguen pendientes de publicaci?n por separado.


## Widget simplification - 2026-12-18 (local, not deployed)

The widget Assign Reservation path now saves Reservation_Rep, then submits
Reservation_Rep and Owner in the native Blueprint transition that changes Stage.
It no longer invokes assignment_start, external owner/stage updates, full Ezus
imports or notifications. Other transitions and historical recovery are unchanged.
The published transition 616617000174737001 was reread: actions remain null.
Published wmc_assignmentrun and bp_assign_reservation were read for diagnosis;
no remote functions were changed or executed. The native Owner field submission
still requires live CRM acceptance after widget deployment. Local mocked tests
verify the request and absence of follow-up calls, not deployed CRM behavior.


### Guest relations derived from Reservations - 2026-12-18 (local)

Both widget transitions submitting Reservation_Rep and Edit trip team now derive
Guest_Relations_Rep from the unique active Reservations/Sales-Reservations entry
matched by User_Relationships.User_ID. Missing Guest relations mappings clear the
old assignment; missing, ambiguous or malformed representative relationships stop
the save. The team editor preserves Guest relations when Reservations is unchanged.
Sales continues to supply Accounting and 24h only. The assignment pre-save uses an
empty workflow trigger list and writes both representatives together; the native
transition also receives both fields. No external synchronization was reintroduced.
Current field metadata confirms both Guest_Relations_Rep fields are user lookups.
Deals.Guest_Relations_Rep is read-only for several operational profiles; actual
SDK write acceptance for those profiles remains unverified. No permissions,
remote functions or CRM bookings were modified during this change.
