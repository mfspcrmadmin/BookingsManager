# Booking Won: sincronización antes de cambiar Stage

Implementado el 18 de noviembre de 2026. La parte CRM está publicada y releída. La protección previa del widget sigue local, pendiente de publicar el widget.

## Contrato del widget

`blueprint-native.js` identifica New Booking Won y Auto Assign por ID y por sus nombres conocidos. Después de comprobar identidad, permisos y estado, ejecuta una sincronización completa por bloques. Solo permite llamar a `updateBluePrint` si recibe una operación numérica válida, resultado terminal sin error/partial/dry_run y confirmación de project, travelers, services, alternative y audit.

Un fallo, respuesta perdida, fase incompleta o checkpoint inconsistente devuelve un error explícito con `synchronization_failed=true` y `transition_completed=false`. La transición no se solicita a CRM y Stage permanece en su estado anterior; una importación parcial puede haber actualizado otros datos, cuyos recibos se conservan para recuperación.

Al acabar la sincronización se releen las transiciones y los permisos. Si cambiaron, se detiene antes de ejecutar. La solicitud nativa se realiza una sola vez. Una respuesta perdida de la transición conserva el tratamiento de resultado desconocido y nunca se reintenta automáticamente. El popup existente muestra el progreso de sincronización y después la actualización del estado.

Esta protección corresponde a las acciones realizadas a través del widget actualizado. Una transición realizada directamente desde la ficha nativa de CRM no pasa por este código JavaScript; una acción After de Blueprint no puede impedir retroactivamente una transición ya ejecutada. No se ha añadido una validación During a la configuración nativa de Blueprint.

## Publicación CRM

- `wmc_syncprojectfromezus` (`616617000178169016`): guarda `Last_Ezus_Sync_Operation_ID` en la fase audit de una sincronización completa. El widget espera también la finalización de la cabecera, por lo que un puntero guardado antes de un fallo no autoriza la transición.
- `wmc_assignmentrun` (`616617000178237057`): puede reutilizar una sincronización completa confirmada antes del evento de Stage. Comprueba cabecera, booking, proyecto, opciones, versión de vínculo e iniciador; su creación debe ser posterior al evento de Stage anterior, su finalización anterior o igual al evento actual y tener una antigüedad máxima de 15 minutos respecto a ese evento. El evento anterior evita reutilizar un recibo de un ciclo anterior de reapertura.
- El comprobante se lee directamente por el ID vinculado al booking. La búsqueda COQL solo se mantiene como compatibilidad cuando ese vínculo no existe; sus candidatos se releen por ID antes de aceptarlos.
- Cuando reutiliza el comprobante, el seguimiento no repite la importación de Ezus ni vuelve a importar la comisión. Alinea únicamente `Booking_Services.Booking_Status` con el nuevo Stage mediante el adaptador auditado y lotes de hasta 100 registros. Se verificó que Pending Res Assignment y Reservation In Progress existen en esa picklist.
- El envío conserva la plantilla `616617000135016204`, los destinatarios actuales de `email_getTeamEmails` y la deduplicación por evento de Stage. No se cambió la plantilla ni se reenviaron correos reales.

Se creó el campo de texto `Deals.Last_Ezus_Sync_Operation_ID`, ID `616617000179112013`, longitud 100, no obligatorio. Se verificaron sus permisos de API y su asociación a Standard y a Ezus Standard (`616617000135016286`), en la sección Sync Information (`616617000164276041`), conservando Last_Ezus_Sync_At y Last_Ezus_Sync_By.

## Continuaciones del seguimiento

Si un seguimiento requiere ejecutar una sincronización hija, guarda y relee su ID en el contexto del padre. Una respuesta intermedia válida se reconoce antes de evaluar el error: tanto error=true como error=false con operation_pending/checkpoint_confirmed significan continuar, no finalizar ni notificar. El padre conserva su identidad y el mismo ID hijo en las siguientes llamadas.

Para un hijo pendiente confirmado, el paso padre queda aplazado con retry_safe=true y referencia al hijo; no se repiten sus escritores, protegidos por los checkpoints propios del hijo. Un checkpoint inconsistente detiene la cadena. Solo se confirma sync cuando la cabecera hija está Completed. Un resultado incierto de la alineación de servicios conserva retry_safe=false. Los errores posteriores guardan su mensaje y referencia hija en el checkpoint para diagnóstico.

## Validación y límites

174 pruebas locales pasadas: Blueprint nativo, errores, formularios, permisos, recuperación, sincronización/refresco, popup y validación de escrituras. Se actualizaron fixtures antiguos de pruebas para aislar el diálogo de carga y proporcionar los controladores de notificaciones y WorkDrive que ya usa el widget.

Simulación en memoria de las fuentes modificadas con CRM y correo simulados: reutilización del recibo sin segunda importación; alineación del estado antes de notificar; notificación única; rechazo de recibos caducados, futuros, de otro proyecto o de otro actor; continuación de bloques intermedios con ambas variantes del indicador error; identidad padre/hijo estable; rechazo de finalización sin recibo; y bloqueo de una alineación incierta. La simulación no sustituye una aceptación real de CRM/Blueprint/correo.

CRM compiló las dos funciones y se verificó la fuente publicada normalizada. Las fuentes remotas se mantuvieron en memoria, sin archivos locales. No se ejecutaron funciones de negocio para verificar publicación, no se modificaron estados de los viajes afectados y no se enviaron correos. No se generaron ZIP, imágenes ni previews.

Pendiente: publicar el código actualizado del widget y validar el recorrido real con una transición autorizada. Los seguimientos antiguos cerrados o cuyo evento de Stage cambió no se reabren ni se reinterpretan como un evento nuevo.
