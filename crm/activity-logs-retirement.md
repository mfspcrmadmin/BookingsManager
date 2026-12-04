# Retirada de Activity Logs: inventario

**Estado actual, 03/12/2026:** retirada de llamadas activada en CRM y ocho helpers antiguos eliminados. Dos sincronizaciones normales posteriores observadas como Completed, sin nuevos Activity Logs desde el corte. Los cambios visuales de los widgets están locales y validados, pendientes de publicar. El módulo permanece: nueve operaciones inciertas y las dependencias de configuración impiden dar por terminado su borrado. Los apartados anteriores a la última entrega son históricos.

Revisión de solo lectura realizada el 2 de diciembre de 2026. Se enumeraron y leyeron en memoria las fuentes publicadas de las 585 funciones CRM disponibles. No se guardaron fuentes Deluge ni se ejecutaron funciones de negocio. Se buscó también en el código local de los widgets de `dev_zoho_widgets`. Las referencias locales no acreditan qué versión de cada widget está publicada.

## Operaciones confirmadas en CRM

| Función API | Operación sobre Activity_Logs |
| --- | --- |
| `actlog_create` | Alta directa con `createRecord`, línea 126. No se encontraron consumidores desde las otras funciones CRM revisadas. Esto no descarta invocadores externos. |
| `audit_syncevent` | Busca por Audit_Key, relee fragmentos existentes y crea registros; líneas 65, 73 y 109. |
| `audit_syncwrite` | Busca intención previa por Audit_Key y llama al escritor de eventos antes y después de escribir negocio; líneas 98, 104, 148 y 279. |
| `audit_syncbatch` | Busca intención previa y registra intención/resultado del lote; líneas 147, 164 y 334. |
| `audit_syncsummary` | Busca por Operation_ID, relee evidencias y crea el resumen mediante audit_syncevent; líneas 8, 35 y 178. |
| `audit_syncread` | Permite leer Activity_Logs; lo utiliza la reconstrucción de eventos/resúmenes. |
| `copyquote_cleanupbatch` | Incluye Activity_Logs en su inventario de dependencias del booking, con acción block; línea 101. Hay que retirar esta consulta antes de borrar el módulo. |

No se encontraron operaciones de actualización o borrado de registros Activity_Logs en estas fuentes. Los escritores genéricos reciben nombres de módulo: el resultado anterior se refiere a llamadas y referencias identificadas, no a una prohibición técnica de usos externos.

## Entradas que originan las operaciones

- `wmc_syncprojectfromezus`: actualiza booking/enlace Ezus/campos de última sincronización mediante audit_syncwrite; genera resúmenes de éxito y fallo mediante audit_syncsummary.
- `syncservicesfromezuswithtoken`: utiliza audit_syncbatch y audit_syncwrite para Booking_Services, Booking_Steps y comisión del booking, incluyendo altas, modificaciones, bajas y desactivación de pasos.
- `wmc_assignmentrun`: utiliza audit_syncbatch para cambios de estado de servicios (línea 283), además de utilizar el sincronizador compartido. La retirada afecta también a asignaciones, no solo al botón Sync.
- Entradas públicas/indirectas: syncprojectfromezus, sync_runprojectfromezus, wmc_sync_runprojectfromezus, bp_orchestratebookingtransition, wmc_assignmentfollowup y widget_workflowrecovery llegan a los flujos anteriores.

## Código local de widgets

| Widget | Referencia confirmada |
| --- | --- |
| bookingsManager | booking-controller.js llama syncprojectfromezus y sync_runprojectfromezus; blueprint-native.js también llama syncprojectfromezus. Cuatro presentaciones de activity_log_warning y un paso visual audit en workflow-operation-api.js. |
| 24hManager | src/data/crm-provider.ts, syncEzus: llama syncprojectfromezus y presenta activity_log_warning. Su copia del controlador de progreso incluye la fase audit. |
| reconfirmationManager | app/booking-quick-actions.js, sync: llama syncprojectfromezus. |
| accountingManager | app/scripts/main.js configura syncprojectfromezus; crm.js reconoce las dos entradas de sincronización. |

No se encontraron escrituras directas a Activity_Logs en el JavaScript/TypeScript/HTML local de los widgets. Los tres widgets adicionales sí pueden originarlas indirectamente por la función CRM compartida. No se encontraron referencias directas equivalentes en los demás widgets locales revisados.

app/js/sync-audit.js es un modelo local de auditoría utilizado por tests; no se encontró importación desde el widget. Borrarlo por sí solo no reduce llamadas a CRM.

## Retirada propuesta

1. Retirar altas y lecturas de Activity_Logs de los escritores compartidos, conservando las escrituras de negocio, validaciones de identidad/pertenencia, lotes y confirmaciones de resultado. Las intenciones actuales bloquean repeticiones: no basta con convertir audit_syncevent en una respuesta de éxito vacía. Revisar la continuidad de operaciones existentes y la protección frente a respuestas inciertas mediante los checkpoints/guardias, antes de cambiar esta dependencia.
2. Retirar resúmenes y avisos dependientes del módulo de wmc_syncprojectfromezus. La fase audit también actualiza Last_Ezus_Sync_At, Last_Ezus_Sync_By y Last_Ezus_Sync_Operation_ID: conservar ese comportamiento y su recibo, ajustando la etiqueta visible a finalización.
3. Retirar Activity_Logs de copyquote_cleanupbatch y del lector de auditoría. Desactivar o retirar actlog_create tras revisar posibles invocadores externos.
4. Limpiar avisos, etiquetas y modelo de auditoría local, con pruebas de contratos de sincronización y recuperación. Coordinar las copias de progreso de los otros widgets con el contrato remoto.
5. Publicar las funciones autorizadas y releer sus fuentes para verificar; actualizar los widgets por separado. No ejecutar sincronizaciones de negocio solo para verificar publicación.
6. Comprobar dependencias de configuración CRM y conexiones externas; después eliminar el módulo y sus registros como último paso.

El ahorro incluye búsquedas, lecturas de fragmentos, altas de intención/resultado y resúmenes. No se ha medido un porcentaje ni el consumo total de la organización; varía con lotes, cambios y fragmentación.

## Límites y estado del inventario inicial, antes del paso 1

Inventario completado para las 585 fuentes CRM y el código local revisado. No se han inspeccionado fuentes internas de Creator, Zoho Flow, otros servicios ni todas las dependencias de configuración CRM (informes, layouts, automatizaciones y relaciones). Las herramientas Creator disponibles no exponen lectura de fuentes de funciones.

No se han cambiado fuentes de widgets ni funciones remotas, publicado widgets, eliminado logs o borrado el módulo. Este documento deja el alcance concreto para la retirada. No se han generado ZIP, capturas ni previews.

## Estudio ampliado: alcance y evidencia actual

Lecturas del 2 de diciembre de 2026, aproximadamente entre las 16:20 y las 16:45, hora de Madrid. Son instantáneas de una organización en uso; hay que actualizarlas antes de intervenir.

| Comprobación | Resultado |
| --- | --- |
| Funciones publicadas | 585 fuentes revisadas en esta sesión; fuentes críticas de escritores/checkpoints releídas para el estudio. Búsqueda adicional por Activity_Logs, CustomModule31, ID del módulo y nombres de helpers. Sin borradores en las funciones de la cadena afectada según el inventario. |
| Módulos | 145 entradas enumeradas. Metadatos de campos usados y no usados obtenidos en 117. |
| Campos sin lectura | Cinco módulos user_hidden devolvieron NO_PERMISSION: Visits, Solutions, Price_Books, Purchase_Orders y Forecasts. Las otras 23 entradas sin campos corresponden a módulos no soportados, vistas o pestañas web, o respuestas 204. No se certifica ausencia de dependencias en estas entradas. |
| Automatizaciones | 88 definiciones de funciones de automatización enumeradas, sin más páginas. La consulta específica de Activity_Logs devuelve cero funciones de automatización. Esto no enumera todas las reglas sin función. |
| Blueprint de Activity_Logs | Respuesta 204. No es una comprobación de todos los procesos o scripts externos. |
| Schedules | 17, sin más páginas. Copy Quote Automatic Cleanup está activo y consulta el módulo; changeBookingToAccClosure está activo y alcanza condicionalmente la cadena compartida. |
| Esquema Activity Logs | API Activity_Logs, nombre interno CustomModule31, ID 616617000167135014; generated_type=custom. Un layout Standard, ID 616617000167135013. El permiso deletable del metadato no acredita que el borrado del esquema esté libre de bloqueos. |
| Relaciones personalizadas | En los 117 esquemas leídos no se encontró un lookup personalizado entrante hacia Activity_Logs. Sí existe Activity_Logs.Booking hacia Deals: campo 616617000168822148 y relación 616617000168822150. No se encontraron lookups no usados hacia Activity_Logs. |
| Relaciones de sistema | Notes.Parent_Id, Emails.Entity_Id, Email_Sentiment.Seid, Attachments.Parent_Id y Locking_Information__s.Locked_For__s incluyen el módulo entre sus destinos genéricos. No se deben borrar estos campos compartidos. |
| Layout rules | Una regla interna predeterminada CONNECTEDRECORDS MMLFIELDHIDE para Connected_To__s. No se propone modificarla aisladamente. |
| Vista predeterminada | All Activity Logs. El metadato incluye Execution_ID, que actualmente está entre los campos no usados. No se necesita restaurar ese campo para retirar el módulo. |

La petición de metadatos de módulo con include=related_lists no devolvió un inventario de related lists en este conector. No se interpreta su ausencia como ausencia de listas relacionadas.

Verificación final de consistencia: se reenumeraron las 585 funciones en sus tres páginas y no se detectaron altas ni cambios de Modified_Time respecto al inventario revisado. Esto confirma la consistencia de esta instantánea, no garantiza que permanezca vigente tras el estudio.

El intento de consultar configuración por navegador terminó automáticamente porque Computer Use no pudo verificar la URL activa con suficiente confianza para aplicar su política. No se realizaron más entradas de interfaz después del bloqueo. No se modificó configuración ni se generaron capturas.

### Volumen y origen

COUNT(id) devuelve **42.854 registros**. Agrupación por Source_Process, sin más resultados:

| Source_Process | Registros |
| --- | ---: |
| sync_syncFullProjectFromEzus | 42.556 |
| booking_won_stage_alignment | 294 |
| Codex recovery reconciliation | 2 |
| Codex - sync recovery reconciliation | 2 |

Se observaron registros nuevos del 02/12/2026 a las 16:12 en la operación 616617000181141113. El módulo está en uso real. El número de registros no equivale al número de llamadas ni a los créditos consumidos: cada evento puede generar búsquedas, fragmentos y lecturas adicionales.

## Diseño recomendado sin Activity Logs

### Separar historial detallado y control de ejecución

Retirar el historial de antes/después, fragmentos, resúmenes y atribución almacenados en Activity_Logs. Mantener el mecanismo técnico existente de Widget_Operation_Steps y Widget_Record_Leases. No crear un módulo sustituto ni trasladar allí copias completas de los logs.

El esquema actual de Widget_Operation_Steps ya tiene Operation_Key único, State, Booking_ID, Parent_ID, Kind, Phase y Checkpoint_JSON de 32.000 caracteres. El código limita los resultados a 29.000 caracteres y los manifiestos a 27.000. La reclamación guarda Started antes de ejecutar la fase y bloquea volver a reclamar Started/Uncertain. Complete verifica la persistencia del recibo. La guardia serializa solicitudes de la operación. Estas propiedades permiten proteger una fase o bloque sin escribir un evento por cada cambio de negocio.

**Condición del diseño:** todos los escritores que sustituyan a audit_syncwrite/audit_syncbatch deben ejecutarse dentro de una fase o bloque reclamado y verificado. Un mapa con operation_id/attempt_id enviado por el llamante no basta. Mantener la validación del booking, operación, fase, guardia y pertenencia de los registros; no ampliar permisos ni confiar en identidades del navegador.

La función legacy syncservicesfromezusopt llama directamente al sincronizador de servicios. Este crea hoy un identificador legacy_sync cuando no recibe contexto, sin reclamar por ello una fase durable. Esa entrada no puede utilizar los nuevos escritores sin protección: debe entrar por el coordinador con opciones equivalentes o rechazar escrituras sin una reclamación válida. No se propone habilitar acceso REST a helpers internos. actlog_create y los siete helpers audit_* tienen actualmente REST None; no se encontraron llamantes CRM de actlog_create.

### Comportamiento obligatorio por resultado

| Resultado | Comportamiento requerido |
| --- | --- |
| No hay cambios | Comparar valores con tipos, devolver éxito sin update ni evento. |
| Lectura o validación falla antes de escribir | Detener; reintento seguro únicamente si se acredita que no se inició ningún escritor. |
| Respuesta de escritura confirmada | Conservar el ID y resultado; completar el recibo de fase/bloque existente. |
| Lote con éxitos y rechazos | Conservar resultados individuales en memoria para devolverlos; no repetir el lote entero ni dar la fase por completada. Incertidumbre o resultado parcial mantienen el bloqueo hasta revisión. |
| Timeout, excepción, respuesta corta, IDs duplicados o ajenos | No interpretar como rechazo definitivo. Detener sin fallback ni repetición automática. |
| Escritura confirmada y fallo al guardar el checkpoint | Consultar el recibo existente; mantener Started/Uncertain si no puede verificarse. No volver a escribir negocio. |
| Started antiguo o guardia expirada | La antigüedad no demuestra fracaso de la escritura. Revisar y conciliar antes de autorizar repetición. |

Los cuatro fallbacks de altas/updates de pasos dependen hoy de prefijos AUDIT_ para no repetir un resultado incierto. Al retirar esa familia hay que sustituirlos por una clasificación explícita del resultado (no intentado, rechazado sin escritura, confirmado, parcial o incierto). No basta con renombrar códigos: una respuesta perdida jamás debe llegar al fallback.

En wmc_assignmentrun hay potencialmente varios lotes dentro de la fase sync. La política de retry_safe debe considerar toda la fase: un rechazo posterior no permite olvidar un lote anterior confirmado. Mantener un indicador acumulativo de escrituras iniciadas/resultados parciales; en caso de duda, revisión. En bajas, conservar settlements_deleteservice y sus protecciones contables: un error global no prueba que no hubiera efectos intermedios.

### Qué conservar y qué retirar

| Componente | Diseño de retirada |
| --- | --- |
| audit_syncwrite / audit_syncbatch | Sustituir su parte de negocio por helpers internos de escritura comprobada, sin consultas ni altas de Activity_Logs. Mantener validación de respuestas y lotes de hasta 100. |
| audit_syncread / audit_syncreadbatch | Reutilizar la lógica necesaria de lectura completa y lectura por IDs bajo nombres de sincronización, limitada a módulos de negocio. No aceptar Activity_Logs. |
| audit_syncdiff | Reutilizar solo la comparación tipada que evita updates iguales. Retirar listas de cambios, deltas económicos y otros datos destinados exclusivamente al historial. No convertir IDs a números ni cambiar redondeos. |
| audit_syncevent / audit_syncsummary | Eliminar llamadas y después las funciones; no sustituirlas por éxito ficticio. |
| actlog_create | Retirar tras verificar asociaciones y consumidores externos. No hay llamantes en las otras 584 funciones revisadas. |
| wmc_syncprojectfromezus | Quitar resúmenes de éxito/error, activity_log_warning y contrato audit_version/audit_status. Conservar errores reales y confirmación de fases. |
| syncservicesfromezuswithtoken | Cambiar llamadas a escritores, suprimir contexto y evidencia utilizados solo por Activity Logs, conservar manifiestos, referencias Ezus, validación de cobertura y restricciones de bajas. |
| wmc_assignmentrun | Cambiar el escritor de alineación de estados, con protección de toda la fase y sus lotes. |
| copyquote_cleanupbatch | Retirar únicamente la especificación Activity_Logs del inventario de dependencias. Mantener las comprobaciones de módulos financieros y de negocio. Su schedule está activo. |
| Widget | Quitar avisos y etiquetas de Activity Log, modelo local sync-audit.js y sus tests exclusivos tras sustituir cualquier cobertura útil de escrituras/recuperación. |

Los nombres definitivos de los helpers sustitutos se deben comprobar contra el inventario remoto antes de crearlos. No se ha creado ni publicado ninguno. No se guardan propuestas de fuente Deluge en este documento.

### Última sincronización y compatibilidad

Conservar Deals.Last_Ezus_Sync_At, Last_Ezus_Sync_By y Last_Ezus_Sync_Operation_ID. Son datetime, email y texto; no apuntan al módulo que se va a borrar. Sus consumidores incluyen el seguimiento de transiciones y la vista de última sincronización. La fase final debe seguir actualizándolos y confirmar su checkpoint.

**Decisión recomendada para la primera retirada:** mantener temporalmente la clave técnica de fase audit y cambiar su etiqueta a Finalize sync. La clave no provoca llamadas a Activity_Logs y conservarla evita invalidar recibos pendientes y widgets antiguos. El paso hará únicamente la finalización necesaria del booking, sin generar logs.

Si se exige retirar también ese nombre técnico, hacerlo en un cambio posterior coordinado: adaptar primero los clientes, versionar planes de operaciones nuevas y mantener lectura de fases históricas. widget_operationcheckpoint contiene audit en reconcile_finish y en la validación de replan_services; bookingsManager, 24hManager y accountingManager también lo reconocen. Cambiar solo el coordinador rompería la compatibilidad. Borrar el módulo no exige ese cambio de nombre.

En bookingsManager: booking-controller.js (cuatro avisos), workflow-operation-api.js y workflow-recovery.js (etiquetas/planes), sync-audit.js y tests correspondientes. En 24hManager: crm-provider.ts y src/sync/shared/workflow-operation-api.js. En accountingManager: workflow-operation-api.js y workflow-recovery.js. reconfirmationManager puede seguir usando la entrada pública y los campos de última sincronización sin cambios de contrato. No confundir otros audit logs nativos, historial de pagos, correos o actividades de proveedores con este módulo personalizado.

## Operaciones históricas que deben revisarse antes del borrado

Lectura de cabeceras Phase=operation, State=Pending: **33**. De ellas **26** son sincronizaciones (24 full, una services y una project); las otras siete son cinco preparaciones y dos presupuestos. No se modificó ninguna.

Se leyeron los **123 registros hijos** de las 26 sincronizaciones, sin más páginas. Las fases con Operation_Key vigente suman 111 Completed, 6 Started, 3 Uncertain y 3 Failed con retry_safe=true. Clasificación estructural:

- 17 operaciones sin fases Started/Uncertain: candidatas a continuar o cerrar mediante las reglas existentes. Esto no acredita que todas sus tareas estén terminadas ni autoriza reejecutarlas.
- 9 operaciones con una fase Started/Uncertain cada una: requieren revisión individual. No se deben convertir en Completed, desbloquear ni reiniciar en bloque para facilitar la retirada.

| Operación | Booking | Fase a revisar | Estado |
| --- | --- | --- | --- |
| 616617000178732378 | 616617000171587056 | travelers | Uncertain |
| 616617000178886162 | 616617000176865436 | services | Started |
| 616617000178910145 | 616617000159025461 | project | Started |
| 616617000178913281 | 616617000176865436 | project | Started |
| 616617000178918404 | 616617000159193723 | services | Started |
| 616617000178927173 | 616617000176865436 | project | Started |
| 616617000179961500 | 616617000176902496 | travelers | Uncertain |
| 616617000180919678 | 616617000169747179 | services | Uncertain |
| 616617000180933369 | 616617000177389004 | services | Started |

Hay 59 logs asociados a cuatro de estas nueve operaciones. Se leyeron en memoria y se reconstruyeron sus **17 eventos**, verificando secuencia de partes y SHA-256, todos válidos. Hallazgos relevantes:

- 616617000178918404: recibo del booking y de 23 updates de pasos; intención completa para 77 updates de servicios sin evento de resultado. No acredita si esos servicios se llegaron a escribir. El booking 616617000159193723 se mantiene estrictamente en lectura en este estudio.
- 616617000180919678: recibos de 30 servicios y 6 pasos actualizados; un alta de paso rechazada; resumen parcial. El outcome global confirmed del envoltorio del lote no implica que todos sus elementos fueran correctos: hay que leer los resultados individuales.
- 616617000179961500: solo resumen failed, insuficiente para confirmar el resultado de viajeros.
- 616617000180933369: recibo del booking, sin evidencia de resultado de la fase services.
- Las otras cinco no tienen logs asociados por Operation_ID. La ausencia no demuestra que sus escritores no se ejecutaran.

Estos hechos prueban que hay evidencia útil que se perdería con un borrado inmediato. No se contrastaron todos los registros de negocio ni sus timelines; la conciliación queda pendiente. La ruta recomendada es resolver cada una con lecturas actuales, historial nativo y estos recibos; registrar la decisión compacta y su procedencia en el checkpoint existente antes de borrar Activity Logs. No copiar el historial completo al journal, no inventar recibos originales y no usar el estado actual como prueba de causalidad histórica. Si no puede aclararse un resultado, conservar el bloqueo y aplazar el borrado del módulo.

## Ahorro de llamadas esperado

En un escritor o lote con cambios cuyos eventos de intención y resultado caben en una parte cada uno, la ruta actual hace **cinco llamadas exclusivas de Activity Logs**: una búsqueda de intención previa, búsqueda+alta de intención y búsqueda+alta de resultado. Retirar el módulo elimina esas cinco, además de las búsquedas/altas extra por fragmentación y los resúmenes de operación. Un resumen añade sus búsquedas paginadas, posibles lecturas de texto completo y búsqueda/alta del propio resumen.

Mantener las lecturas previas necesarias para identidad, pertenencia y no-op; retirar las lecturas posteriores cuyo único propósito sea construir el historial. No suprimir una lectura que necesite otra regla de negocio. El recorte de notas largas que actualmente se conserva íntegro en evidencia dejará de tener esa copia de auditoría: la retirada no debe alterar silenciosamente límites ni reglas de importación; los límites y errores de negocio deben seguir siendo explícitos.

No se ha medido el ahorro porcentual de créditos de la organización ni se atribuye todo el exceso a este módulo. Zoho confirma que las tareas Deluge consumen créditos y que estos no siempre equivalen a una llamada. La validación posterior debe comparar consumo por función y operaciones equivalentes; no ejecutar sincronizaciones reales solo para comprobar publicación.

## Orden de intervención propuesto

1. **Preparar y validar el cambio:** implementar helpers sin logs y cambios de llamantes/cliente; pruebas de contratos con CRM simulado. Mantener fuentes remotas solo en memoria. Publicar helpers nuevos sin consumidores aún, si se autoriza; esto no activa la retirada.
2. **Resolver legado:** revisar las nueve operaciones inseguras y dar una disposición explícita a las 26 sincronizaciones pendientes sin falsear Completed. Registrar solo decisiones/recibos técnicos necesarios. Releer el inventario porque seguirá cambiando.
3. **Cerrar el acceso de nuevas ejecuciones durante el corte:** coordinar el uso de los cuatro widgets y de las rutas automáticas que alcanzan la cadena. Comprobar guardias/fases en ejecución; no asumir que cerrar un navegador cancela una función. Los schedules identificados y transiciones automáticas también importan.
4. **Cambiar consumidores bajo esa ventana:** coordinador, servicios, asignaciones y entrada legacy, más copyquote_cleanupbatch. No borrar helpers antiguos antes de cambiar sus llamantes. Releer publicación y comprobar cada respuesta del compilador, sin ejecutar funciones de negocio para verificarla.
5. **Actualizar los widgets:** limpiar avisos/etiquetas y refrescar las sesiones abiertas. Mantener inicialmente la clave técnica de fase para compatibilidad. No empaquetar ni generar ZIP.
6. **Validar sin el módulo:** en pruebas, cualquier acceso a Activity_Logs debe fallar y aun así pasar los flujos previstos. La primera aceptación real deberá usar una operación normal autorizada y revisar resultado, checkpoints y ausencia de nuevos logs; no repetir un escritor tras timeout. Con el módulo todavía presente, comprobar que no tiene más altas.
7. **Retirar funciones exclusivas:** una vez que no tengan consumidores, eliminar audit_syncwrite/audit_syncbatch/audit_syncsummary, después audit_syncevent, lectores/diff antiguos y actlog_create. Confirmar asociaciones y versiones guardadas que puedan reintroducirlos. No dejar funciones antiguas activas apuntando a un módulo inexistente.
8. **Desvincular configuración:** revisar pendientes enumerados abajo; retirar Activity_Logs.Booking y su lista relacionada en Deals cuando corresponda al borrado, sin tocar otros campos del booking. Borrar de todos los layouts y de no usados los lookups personalizados que Zoho identifique. No borrar Parent_Id/Entity_Id u otros campos de sistema compartidos.
9. **Borrado final del módulo:** Setup > Customization > Modules and Fields > Activity Logs > Delete. Revisar exactamente las dependencias/entidades que muestre Zoho antes de confirmar. No vaciar decenas de miles de registros uno a uno por API: no resuelve los consumidores y consume llamadas. El borrado definitivo es una acción separada e irreversible; Zoho indica que no se pueden restaurar sus datos.
10. **Verificación posterior:** no hay módulo, funciones ni llamadas que lo referencien; sincronización/última sincronización/asignaciones/limpieza de presupuestos siguen funcionando; Started/Uncertain siguen impidiendo repetición. Comprobar errores y consumo en la ventana posterior.

Durante el despliegue no hay publicación atómica de varias funciones. La ventana sin ejecuciones evita mezclar versiones. Antes de borrar el módulo se puede volver al comportamiento anterior usando las revisiones remotas disponibles; después de borrarlo no se puede restaurar una versión que dependa de Activity_Logs. No crear backups de fuente en el proyecto ni exportaciones de datos automáticamente.

## Validación requerida para dar el visto bueno

- Lote sin cambios: cero updates y cero llamadas a Activity Logs.
- Altas/updates correctos, bajas y comisión: resultado por registro, referencias/booking correctos, reglas contables y triggers existentes conservados.
- Respuesta perdida tras guardar, excepción, límite de instrucciones, lote incompleto/mixto: cero repetición automática; recuperación conserva la incertidumbre.
- Fallo del checkpoint después de negocio y pérdida de respuesta de complete: lectura de estado, nunca repetir escritor para confirmar.
- Solicitudes simultáneas, clic duplicado y callback atrasado de una operación cerrada: guardias y claves únicas impiden ejecutar de nuevo.
- Operación legacy sin claim: no escribe. Entrada pública antigua admitida: mantiene contrato o deriva de forma explícita al coordinador equivalente.
- Asignación con varios lotes y un fallo posterior: no repetir lotes ya guardados.
- Last_Ezus_Sync_* y fase final: se actualizan con actor autenticado y recibo real, sin Activity Logs.
- Recuperación antigua, manifiesto replanificado y cierre: se respetan pasos confirmados, fuente/vínculo y permisos.
- Los cuatro widgets muestran resultado/progreso sin Activity Log; copyquote_cleanupbatch no consulta el módulo y conserva las demás dependencias.
- Búsqueda final en fuentes publicadas: cero referencias a Activity_Logs/CustomModule31/ID del módulo y cero llamadas a funciones retiradas. Excluir documentación histórica de este criterio; no usar fuentes locales antiguas como evidencia de publicación.

Estas pruebas son requisitos de implementación, no pruebas que este estudio declare pasadas. No se ha modificado ni ejecutado ningún escritor de negocio.

## Pendientes que impiden certificar hoy «puedes borrar el módulo»

| Pendiente | Cómo cerrarlo |
| --- | --- |
| Implementación sin logs | Cambios anteriores, pruebas pertinentes, publicación y relectura de fuentes. |
| Nueve operaciones inseguras y transición de legado | Conciliación individual y decisión persistida; relectura de estados/guardias durante el corte. |
| Cinco módulos ocultos con NO_PERMISSION | Comprobar sus campos usados/no usados con acceso administrativo autorizado o interfaz; no dar por hecho que no tienen lookups. |
| Reglas sin función, botones, client scripts, listas relacionadas y vistas personalizadas | Inspeccionar configuración CRM y dependencias que muestre el proceso de eliminación. El conector disponible no ofrece inventario completo. |
| Informes, dashboards, plantillas, portales y Analytics | Inventariar referencias al módulo y decidir su retirada. La vista predeterminada no representa todos los informes/vistas. |
| Creator, Flow y otras integraciones | Comprobar fuentes/configuración desde sus editores o herramientas con lectura suficiente. Las herramientas Creator de esta sesión no exponen fuentes de funciones y no hay conector Flow. REST None reduce superficie de los helpers, pero no descarta acceso directo al módulo. |
| Widgets publicados y clientes abiertos | Confirmar versiones efectivas; el repositorio local no acredita lo desplegado. |

**Criterio final:** el módulo podrá borrarse cuando no queden consumidores, las operaciones inciertas estén conciliadas, la configuración esté desvinculada y la aceptación del flujo sin logs esté confirmada. Hoy el estudio define el cambio y sus verificaciones, pero esos requisitos siguen pendientes. No se han pedido ni efectuado publicaciones, borrados, backups, exportaciones, ZIP ni previews.

## Referencias oficiales consultadas

- [Campos usados y no usados, Fields Metadata API](https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html): type=all incluye ambos.
- [Bloqueos al eliminar módulos](https://help.zoho.com/portal/en/kb/crm/troubleshooting/articles/troubleshooting-module-customization): revisar y eliminar permanentemente lookups, incluidos los no usados.
- [Borrado de módulos personalizados](https://help.zoho.com/portal/en/kb/crm/customize-crm-account/customizing-modules/articles/customize-modules): ruta, pérdida irreversible y entidades asociadas.
- [Créditos API y tareas Deluge](https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html): consumo por integración y diferencias entre llamadas y créditos.

## Paso 1 implementado: helpers preparados, sin activar consumidores

Entrega del 2 de diciembre de 2026, verificada aproximadamente a las 17:03, hora de Madrid. Alcance autorizado: preparar los escritores sin Activity Logs y sus controles. Se respeta el orden del estudio: los nuevos helpers se publican sin cambiar los flujos en uso; la sustitución en los llamantes se reserva al corte posterior, tras resolver legado y coordinar ejecuciones.

| API publicada | ID | Contrato |
| --- | --- | --- |
| sync_readrecord | 616617000180945202 | Lectura completa y comprobación del ID en Deals, Booking_Services o Booking_Steps. |
| sync_readbatch | 616617000180963189 | Lectura por IDs, máximo 100, campos agrupados; valida cobertura, duplicados y Modified_Time entre grupos. |
| sync_writeplan | 616617000180939179 | Comparación tipada sin persistencia ni construcción de historial; devuelve changed y unknown. Conserva la normalización del comparador remoto anterior. |
| sync_writecontext | 616617000180984328 | Verifica en CRM paso Started, cabecera Pending y guardia Started vigente; exige identidad de booking, operación, fase, tipo y claves. No modifica checkpoints. |
| sync_checkedbatch | 616617000180999278 | Altas y updates hasta 100; valida todos los registros antes de escribir, omite no-ops y devuelve resultados ordenados. Deals y desactivación conservan update nativo y se limitan a un registro. |
| sync_checkedwrite | 616617000180912225 | Adaptador de un registro y baja protegida mediante settlements_deleteservice, conservando evidencia compacta de limpieza de relaciones de prepagos. |

Metadatos releídos de las seis funciones: activas, sin borrador, REST None. Sus fuentes publicadas coinciden con las enviadas al comparar tokens, preservando los literales. No contienen referencias a Activity_Logs, a los helpers audit_sync ni a identificadores legacy_sync.

### Protección de escritores preparada

- Contexto mínimo: booking_id, operation_id y attempt_id. Si se proporcionan kind, phase o guard_id deben coincidir con CRM. Estos valores por sí solos no autorizan la escritura: se releen paso, cabecera y guardia reales.
- Claves esperadas: step_<operación>_<fase> en el paso y busy_<operación> en la guardia. Cabeceras cerradas, pasos Completed/Uncertain y guardias caducadas o en revisión no pueden escribir.
- Los tipos de sincronización admitidos corresponden a los existentes. En asignaciones, solo se permite update de Booking_Services dentro de su fase sync. Project, alternative y audit solo admiten update del booking. Bajas solo para Booking_Services y desactivación solo para Booking_Steps.
- Se comprueba pertenencia de todos los registros leídos. Se aceptan los payloads de Booking actuales tanto como ID de texto como lookup; no se convierten IDs a números para compararlos.
- Solo se consideran confirmadas las respuestas coherentes con ID, posición y estado correctos. Respuestas perdidas, cortas, malformadas, IDs repetidos o ajenos devuelven incertidumbre; no se hace readback para reconstruir auditoría.
- Cada respuesta declara write_outcome y writes_started; los errores distinguen no intentado, rechazado, parcial o incierto. fallback_allowed siempre es false. Una solicitud ya intentada no se devuelve como retry_safe=true, incluso si un elemento fue rechazado: la decisión de reintento debe considerar el conjunto de la fase.
- El helper de baja mantiene el escritor contable existente. Si el servicio se borra pero la limpieza posterior falla, conserva business_write_confirmed y los IDs de relaciones disponibles; no vuelve a borrar ni modifica registros financieros para arreglar la respuesta.
- No se crea un journal paralelo ni eventos por registro. El llamante deberá conservar el checkpoint existente y dejar Started/Uncertain si no puede confirmar el resultado. Los helpers verifican la reclamación pero no la adquieren ni completan en nombre del coordinador; no son endpoints REST independientes ni una garantía de ejecución exactamente una vez fuera de ese protocolo.

### Validación efectuada

El compilador de Zoho aceptó las seis implementaciones finales. Se releyó cada fuente publicada y se repitieron **53 escenarios** con esas fuentes mantenidas exclusivamente en memoria, usando tests/sync-checked-writers.contract.cjs. El archivo contiene un simulador restringido, stubs y contratos; no contiene fuentes Deluge ni lee copias antiguas del proyecto o de otros checkouts.

Los escenarios incluyen lotes de 100; orden con no-ops; comparación decimal y de lookups; filas ausentes/duplicadas; claims ajenos/cerrados/caducados; respuestas perdidas/incompletas; IDs incorrectos; lotes mixtos; asignaciones; desactivación nativa; y bajas confirmadas, parciales o inciertas. La simulación no es un runtime Deluge completo ni acredita una operación real en CRM. Ningún helper de negocio se ejecutó para validar publicación.

node --check del runner y git diff --check pasaron. No se ejecutaron suites antiguas que leen fuentes locales remotas como si fueran evidencia de publicación. Para repetir estos contratos hay que aportar al runner un objeto de fuentes recién leídas y mantenidas en memoria; no generar fixtures ni volcados de las funciones.

### Estado operativo y siguiente conexión

Se releyeron wmc_syncprojectfromezus, wmc_assignmentrun, syncservicesfromezuswithtoken, syncservicesfromezusopt y los escritores audit_syncwrite/audit_syncbatch para comprobar que conservan las fuentes anteriores y no invocan todavía sync_checkedwrite/sync_checkedbatch. No se ha cambiado ningún consumidor de negocio, widget, checkpoint o guardia de una operación real.

Para activar la sustitución habrá que integrar los resultados nuevos en los llamantes, retirar los cuatro fallbacks de pasos que dependen de AUDIT_, acumular resultados de toda la fase de asignación y bloquear o reconducir la entrada legacy sin claim. Esta conexión debe realizarse en la ventana de corte documentada. No basta con reemplazar los nombres de función en el código existente.

Las funciones exclusivas de logs, sus resúmenes, el módulo y su historial permanecen. La conciliación de las nueve operaciones inseguras y el resto de pasos del estudio siguen pendientes. No se han generado fuentes locales, backups, exports, ZIP, capturas ni previews.

## Paso 2: conciliación parcial y cierre de intentos antiguos — 03/12/2026

El usuario confirmó expresamente «Solo el paso 2». Se actualizaron el inventario y las evidencias antes de intervenir. No se cambiaron llamantes, funciones publicadas, widgets, registros de negocio ni Activity Logs. No se invocaron funciones de sincronización, recuperación que reanuden escritores, ni helpers de negocio.

### Resultado verificado

- Del conjunto original de 26 sincronizaciones pendientes: **17 Superseded y nueve Pending**.
- Las **17 guardias de revisión creadas quedaron Completed y sin Operation_Key**, verificado por lectura directa y consulta final.
- Los **123 registros hijos originales conservan exactamente** identidad, booking, tipo, padre, fase, estado, clave y Checkpoint_JSON. No se falseó ninguna fase como Completed ni se volvió seguro un resultado incierto.
- Los **24 bookings** del conjunto conservan el mismo Modified_Time en la lectura final que en la inicial. No se enviaron escrituras a Deals, Booking_Services, Booking_Steps, PAX, ni otros módulos de negocio.
- Las nueve cabeceras inseguras mantienen sin cambios State, Operation_Key y Checkpoint_JSON. Sus seis guardias antiguas y los bloqueos Started/Uncertain no se retiraron.

El cierre corresponde a un intento incompleto abandonado después de revisar su historial, no a una sincronización terminada. Los cambios ya guardados permanecen y las tareas que no se hicieron no pasan a considerarse realizadas. Una futura sincronización deberá calcular un intento nuevo desde datos actuales y respetar sus controles habituales.

### Protocolo aplicado a cada uno de los 17 cierres

Se leyeron las fuentes actuales de widget_operationcheckpoint y widget_operationguard y se utilizó el mismo módulo y protocolo de guardias mediante las API de registros disponibles. El conector no dispone de ejecución de esas funciones internas. No se creó ni modificó una función para ejecutar el cierre.

Antes de cada escritura se comprobó la cabecera Pending con su clave active_<tipo>_<booking> y la historia completa de hijos. Cada fase activa debía tener identidad única y pertenecer a la cabecera; solo se admitieron Completed con confirmed=true o Failed con retry_safe=true. Se verificó la unicidad de Operation_Key en los metadatos actuales.

Se creó la guardia exclusiva busy_<operación>, con reviewing=true, phase=stop y un token propio de revisión. Después se releyeron guardia, cabecera e historia bajo esa guardia; se abortaría si cambiaba el contexto o aparecía una fase insegura. Se guardó Superseded, se liberó la clave de la cabecera y se añadió una decisión compacta al Checkpoint_JSON existente: motivo activity_logs_retirement_quiescent_attempt, fecha, origen de revisión por Codex autorizado por el usuario, guardia y lista de fases observadas. Se conservó el contexto anterior. Todas las escrituras técnicas llevaron trigger=[].

Se releyó cada cierre y su token antes de liberar su guardia, y se verificó la liberación. Las incidencias transitorias de transporte en lecturas se resolvieron releyendo; no se repitió ciegamente ninguna creación, cierre o escritor de negocio.

| Referencia | Operación cerrada | Guardia de revisión liberada |
| --- | --- | --- |
| MFSP26111102 | 616617000178873749 | 616617000181186006 |
| MFSP152533E | 616617000178911069 | 616617000181203008 |
| MFSP153572E | 616617000178915155 | 616617000181229002 |
| MFSP2610987 | 616617000178921054 | 616617000181214005 |
| MFSP2609814 | 616617000178922050 | 616617000181229005 |
| MFSP149284E | 616617000178931192 | 616617000181210009 |
| MFSP2607396 | 616617000179579386 | 616617000181199009 |
| MFSP26111152 | 616617000179607452 | 616617000181226003 |
| MFSP2607472 | 616617000180392037 | 616617000181234003 |
| MFSP26111104 | 616617000180413061 | 616617000181198009 |
| MFSP2605009 | 616617000180567160 | 616617000181198013 |
| MFSP2606191 | 616617000180604053 | 616617000181171005 |
| MFSP26111106 | 616617000180898487 | 616617000181229008 |
| MFSP26111105 | 616617000180921635 | 616617000181199012 |
| MFSP2608554 | 616617000180941262 | 616617000181199015 |
| MFSP26121190 | 616617000180969264 | 616617000181206006 |
| MFSP2609728 | 616617000181002254 | 616617000181226006 |

### Nueve casos que no se pueden dar por conciliados todavía

Se volvieron a leer los 59 logs asociados a cuatro de estas operaciones. Sus 17 eventos se reconstruyeron solo en memoria y se verificaron sus partes y SHA-256. Las otras cinco operaciones no tienen logs asociados por Operation_ID. Ni la ausencia de logs ni el paso del tiempo demuestran que no hubiera escrituras.

Se consultó también el timeline nativo de cada booking en la ventana del paso incierto; se completó la paginación del caso que devolvía más entradas. Los eventos observados acreditan transiciones y algunos updates del booking, pero no confirman todas las escrituras de viajeros o servicios de sus fases. Las consultas de timeline emplearon el filtro audited_time/between del [contrato oficial](https://www.zoho.com/crm/developer/docs/api/v8/timeline-of-a-record.html); el conector requiere el JSON sin pre-encodear, pues aplica su propia codificación.

| Referencia | Operación | Fase original preservada | Evidencia y bloqueo pendiente |
| --- | --- | --- | --- |
| MFSP2609780 | 616617000178732378 | travelers / Uncertain | Sin logs; el timeline del booking no confirma la importación de viajeros. |
| MFSP26111083 | 616617000178886162 | services / Started | Sin logs; falta recibo de los escritores de servicios. |
| MFOF151176E | 616617000178910145 | project / Started | Sin logs; Last_Ezus_Sync_At no sustituye al recibo de esta fase. |
| MFSP26111083 | 616617000178913281 | project / Started | Sin logs; el timeline acredita transición, no el resultado del escritor de booking. |
| MFSP2605026 | 616617000178918404 | services / Started | 23 pasos y booking confirmados; intención para 77 servicios sin resultado. |
| MFSP26111083 | 616617000178927173 | project / Started | Sin logs; falta prueba del resultado del update del booking. |
| MFSP26111047 | 616617000179961500 | travelers / Uncertain | Solo resumen failed; no confirma el resultado de viajeros. |
| MFSP2608685 | 616617000180919678 | services / Uncertain | 30 servicios y 6 pasos confirmados, un alta de paso rechazada; fase parcial. |
| MFSP26111073 | 616617000180933369 | services / Started | Booking confirmado; sin recibo del resultado de servicios. |

Se buscaron además cabeceras sync_full Completed para los bookings afectados: solo aparecen dos, ambas anteriores a los intentos inciertos de sus respectivos bookings. No hay un recibo de sincronización completa posterior con el que sustituir estos nueve intentos. El estado actual o la fecha de última sincronización no se han usado como prueba del éxito de los escritores antiguos.

No se han cerrado ni desbloqueado estos nueve para facilitar el borrado del módulo. En particular, el booking 616617000159193723 y su operación 616617000178918404 se mantuvieron en lectura. Resolver lo que falta exige evidencia suficiente del resultado por registro o una revisión operativa explícita de los casos parciales; no autoriza repetir los lotes completos ni marcar los pasos como completados por inferencia.

### Concurrencia y alcance pendiente

La lectura global final, a las 10:58–11:00 de Madrid aproximadamente, devolvió **17 cabeceras Pending**: las nueve antiguas inseguras, cinco preparaciones, dos presupuestos y una sincronización nueva de uso normal. La nueva activa en esa lectura era 616617000181175055, booking 616617000166571151. Otra ejecución nueva observada durante la revisión, 616617000181173029, ya no estaba en esa lista final. No se alteró ninguna de ellas ni se extendió el cierre al uso normal que ocurre mientras se trabaja.

Las siete operaciones de preparación/presupuesto son de otros tipos y se conservaron. Los nuevos escritores continúan preparados pero desconectados. No se ha ejecutado ningún paso posterior, publicado código adicional ni borrado el módulo. **El paso 2 no está totalmente terminado: quedan los nueve casos bloqueados y no se puede certificar aún el borrado de Activity Logs.**

## Activación y retirada de helpers — 03/12/2026

El usuario autorizó «el resto de puntos». Se activó la retirada de llamadas en CRM, sin ejecutar funciones de negocio para probarla.

| Función | ID | Estado |
| --- | --- | --- |
| syncservicesfromezusopt | 616617000145072372 | Publicada y releída |
| syncservicesfromezuswithtoken | 616617000144881591 | Publicada y releída |
| wmc_assignmentrun | 616617000178237057 | Publicada y releída |
| wmc_syncprojectfromezus | 616617000178169016 | Publicada y releída |
| copyquote_cleanupbatch | 616617000179254418 | Publicada y releída |
| sync_checkedbatch | 616617000180999278 | Optimización de no-op publicada y releída |

La entrada legacy syncservicesfromezusopt deriva ahora al coordinador con opciones solo de servicios. El sincronizador rechaza contextos sin operación real, acepta temporalmente el nombre de contexto anterior para llamadas ya iniciadas, utiliza los escritores comprobados y elimina los cuatro fallbacks de pasos. Detiene nuevos escritores ante respuestas incompletas o resultados no confirmados. En asignaciones, un fallo posterior no convierte en reintentable una fase que ya realizó escrituras.

El coordinador conserva los checkpoints y Last_Ezus_Sync_At/By/Operation_ID. La clave técnica de fase audit se mantiene para compatibilidad; ya no genera historial. Se retiraron los resúmenes, audit_status/audit_version y activity_log_warning. copyquote_cleanupbatch conserva todos sus otros bloqueos y deja de consultar Activity_Logs.

Se detectó y evitó un coste adicional en los lotes sin cambios: primero se verifica el estado actual y la pertenencia al booking; si los valores ya coinciden, se devuelve una observación sin escritura ni lecturas de guardia redundantes. La fase y su guardia se validan en CRM inmediatamente antes de cualquier escritura real. El coordinador sigue reclamando la fase antes de invocar el escritor; un no-op no reabre checkpoints inciertos ni acredita una escritura histórica.

### Helpers antiguos eliminados

Se leyeron sus fuentes actuales en memoria y se eliminaron, en orden de dependencias, audit_syncwrite, audit_syncbatch, audit_syncsummary, audit_syncevent, audit_syncread, audit_syncreadbatch, audit_syncdiff y actlog_create. Las ocho eliminaciones devolvieron éxito y la lectura posterior de cada función devolvió 204. No se guardaron copias locales de fuentes.

Se revisaron los metadatos de 593 funciones y las fuentes de las 15 nuevas o modificadas desde el inventario completo anterior, además de los consumidores y helpers conocidos. No aparecieron consumidores adicionales. No se afirma que se releyeran las 593 fuentes en esta entrega: una relectura global redundante se detuvo y se sustituyó por la comparación de fechas de creación/modificación y la revisión de las funciones cambiadas. Las referencias estáticas impiden además borrar una función que todavía tenga consumidores registrados en CRM.

Antes de retirar los helpers se consultaron las guardias: solo quedaban las seis históricas de operaciones bloqueadas, sin ejecución reciente en el camino anterior. No se alteraron estas guardias ni sus nueve operaciones inciertas.

### Widgets y pruebas

Cambios locales en bookingsManager, 24hManager y accountingManager: etiquetas Finalize sync, retirada de avisos de Activity Logs y eliminación del modelo local app/js/sync-audit.js y sus tests exclusivos. reconfirmationManager conserva su llamada pública compatible. No se encontraron referencias operativas a Activity Logs en las fuentes JavaScript/TypeScript/HTML revisadas de los cuatro widgets tras estos cambios.

Validación: 81 tests de sincronización/recuperación en bookingsManager, 241 tests unitarios y typecheck en 24hManager, 21 tests de recuperación en accountingManager; 54 escenarios de helpers y 12 de conexión ejecutados en simulación restringida con las fuentes remotas publicadas mantenidas en memoria. Pasaron node --check y git diff --check. Los tests simulados no sustituyen al runtime Deluge.

La publicación de los widgets sigue pendiente. La regla de AGENTS.md es «Never generate ZIP files or run zet pack or equivalent packaging commands.» No se empaquetó ni generó un ZIP para desplegarlos.

### Evidencia posterior de uso normal

Sin iniciar ni repetir sincronizaciones para probar el cambio, se observaron dos operaciones sync_full creadas después del corte de código, ambas Completed:

| Operación | Booking | Creación CRM | Finalización CRM |
| --- | --- | --- | --- |
| 616617000181179062 | 616617000165825009 | 03/12/2026 11:23:31 +01:00 | 03/12/2026 11:28:27 +01:00 |
| 616617000181211052 | 616617000169749050 | 03/12/2026 11:30:27 +01:00 | 03/12/2026 11:36:54 +01:00 |

La consulta de Activity_Logs desde el instante de corte 2026-12-03T10:21:22Z devolvió 204: no había nuevos registros en esa ventana. Esto acredita la ausencia observada de altas y finalización de dos operaciones normales, no un porcentaje medido de ahorro de créditos ni una garantía sobre integraciones externas no inspeccionadas.

### Lo que sigue pendiente

El módulo y su vínculo Booking con Deals permanecen. No se ha borrado ningún Activity Log. Los nueve intentos inciertos siguen bloqueados; eliminar sus logs descartaría evidencia que aún puede servir para su revisión. Tampoco se certificaron las dependencias de configuración y las integraciones externas que el conector no enumera.

Se inició consulta de configuración con la skill computer-use, sin capturas. El navegador no expuso host de automatización y la revisión nativa de interfaz fue detenida por el usuario con Escape. No se realizaron más acciones de ordenador después de esa intervención.

Por tanto: **retirada de llamadas CRM activada y helpers antiguos eliminados; cambios de widgets locales; borrado físico del módulo y comprobaciones de configuración sin completar.** No se debe presentar el módulo como borrado ni la retirada completa como terminada.



## Revisi?n posterior de pendientes ? 03/12/2026

El usuario autoriz? avanzar en los puntos pendientes. Se repitieron lecturas reales de CRM y se revis? configuraci?n mediante accesibilidad, sin capturas, ZIP ni ejecuci?n de sincronizaciones.

- La consulta de Activity_Logs desde 2026-12-03T10:21:22+00:00 volvi? a devolver 204: sin nuevas altas observadas hasta esta revisi?n. No acredita ausencia de lecturas externas.
- Las nueve cabeceras hist?ricas siguen Pending. Sus 17 pasos incluyen seis Started y tres Uncertain; los otros ocho est?n Completed. Ning?n recibo sync_full posterior en los siete bookings permite sustituir las operaciones inciertas. Existe un sync_services posterior en uno de ellos, que no acredita su fase project pendiente.
- Se releyeron los 59 Activity Logs asociados, sin m?s p?ginas. Los 17 grupos de eventos tienen todos sus fragmentos enumerados; la integridad criptogr?fica no se revalid? en esta revisi?n. Se conserva el bloqueo: en 616617000178918404 falta el resultado de 77 servicios; en 616617000180919678 hay resultado parcial, con 30 servicios y seis pasos confirmados y un alta de paso rechazada. Los dem?s casos siguen sin evidencia suficiente de la fase afectada.
- Workflow Rules API para Activity_Logs devuelve cero reglas, sin m?s p?ginas.
- El resumen real de configuraci?n de CustomModule31 muestra: botones 0, enlaces 0, workflows 0, reglas de asignaci?n 0, aprobaciones 0, plantillas 0 y cadencias 0. Un layout Standard. Esto cierra esas comprobaciones propias del m?dulo, no referencias desde otros m?dulos o servicios.
- Los campos usados/no usados de Visits, Solutions, Price_Books, Purchase_Orders y Forecasts siguen devolviendo NO_PERMISSION. No se modificaron permisos.
- La p?gina Client Script muestra un script Testing de 220 B en Bookings / Detail Page (Standard) / onLoad. No se pudo abrir su fuente: la interacci?n por ?ndice falla con coordinate input geometry is unavailable (tambi?n fall? un enlace con element has no cached bounds). La navegaci?n por direcci?n funciona; no se recurri? a capturas para suplir esta limitaci?n.
- Creator enumera 18 aplicaciones. Esa enumeraci?n no verifica sus funciones: el conector no ofrece lectura de fuentes y no se ejecutaron acciones de reportes como sustituto.

No se alteraron cabeceras, pasos, guardias, datos de negocio ni logs en esta revisi?n. No se abri? ni confirm? el borrado del m?dulo. Contin?an pendientes la conciliaci?n operativa individual, la revisi?n de referencias externas/entre m?dulos y las verificaciones de configuraci?n sin acceso suficiente. La publicaci?n local de widgets sigue separada de estas comprobaciones.

## Cambio de alcance posterior ? 04/12/2026

El usuario autoriz? ignorar las nueve operaciones antiguas y despu?s retirar las recoveries solo de la sincronizaci?n con Ezus. Las nuevas entradas completas/selectivas usan importaci?n directa sin Activity Logs ni Widget_Operation_Steps; las recoveries de preparaci?n, presupuestos y asignaciones permanecen. V?ase [ezus-simple-sync.md](ezus-simple-sync.md) para publicaci?n, bloqueo temporal, validaci?n y l?mites. No se marcaron las operaciones hist?ricas como completadas ni se borr? el m?dulo Activity Logs. Las revisiones externas y de configuraci?n que no se cerraron contin?an pendientes.
