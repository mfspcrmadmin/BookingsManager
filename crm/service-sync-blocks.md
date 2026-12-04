# Sincronización de servicios por bloques

## Nuevo intento desde Sync — 27/11/2026

Diagnóstico posterior de MFSP2607422: la operación `616617000180273177`
conservaba project, travelers y services_plan confirmados; no había bloques
de escritura reclamados. El mensaje de `widget_workflowrecovery` procedía
de su catch genérico y no permite reconstruir la excepción original.
Se publicó y releyó una mejora del catch que devuelve el detalle nativo,
limitado a 1.200 caracteres y con URLs y Bearer ocultos, junto con la identidad
de operación. No cambia checkpoints ni repite escritores. El fallo de fondo
sigue sin identificar hasta disponer de ese detalle; no se ejecutó una
continuación real para obtenerlo.

Publicados y releídos `widget_operationcheckpoint` y
`wmc_syncprojectfromezus`; ambos conservan REST desactivado. Una solicitud nueva
sin `operation_id` cierra los intentos de sincronización pendientes anteriores
antes de abrir su nuevo journal. Las continuaciones con identidad explícita
conservan su operación y omiten las fases confirmadas como hasta ahora.

El cierre automático adquiere la guardia de cada operación, relee su cabecera
y comprueba su historial completo. Solo admite fases activas Completed o
Failed con `retry_safe=true`. Conserva los recibos y todos los datos de negocio;
marca la cabecera Superseded, libera su clave y registra actor, fecha y
`stop_reason=new_sync_request`. Relee el cierre antes de permitir un nuevo
intento. Una reclamación atrasada vuelve a leer la cabecera bajo guardia y no
puede iniciar escritores de una operación ya cerrada. Started, Uncertain,
fallos sin evidencia de reintento seguro e historia incompleta requieren
comprobar su resultado. El mero paso del tiempo no permite repetirlos.

El coordinador conserva ahora el mensaje del fallo de viajeros en su
checkpoint para que la recuperación muestre la causa concreta.

El widget local permite que el botón Sync llegue al coordinador cuando solo
hay sincronizaciones pendientes sin fases inciertas o en ejecución. Mantiene
el bloqueo de operaciones previas de preparación y asignación. El servidor
decide el cierre con lecturas actuales; el estado del navegador no lo autoriza.
Este cambio del widget está pendiente de publicación, sin empaquetado.

Validación: 82 pruebas locales de recuperación, reinicio y reservas pasadas;
11 escenarios en memoria de la rama de cierre y 6 de la rama del coordinador,
extraídas de las fuentes remotas mantenidas solo en memoria. Son simulaciones
con CRM sustituido, no pruebas de ejecución Deluge real. Publicación y fuente
releída verificadas; no se ejecutaron sincronizaciones ni se cerraron los
intentos reales de los viajes para probar el cambio.

## Recuperación automática de planes desactualizados — 23/11/2026

Publicados y releídos `widget_operationcheckpoint` y `sync_serviceblockclaim`.
Cuando una comparación de origen invalida un manifiesto v1 o v2, el coordinador
prepara un plan v2 con los datos actuales de Ezus y los registros actuales de CRM.
La sustitución mantiene la misma operación y requiere una guardia exclusiva,
vínculo de proyecto válido, coincidencia del manifiesto anterior y todas las
escrituras anteriores confirmadas o rechazadas con `retry_safe=true`.

El manifiesto anterior se archiva en el journal antes de sustituirlo. Sus recibos
permanecen intactos. El nuevo plan usa fases `services_bN` con números nuevos y
vuelve a comparar el contenido con CRM mediante los escritores existentes;
no reutiliza rangos antiguos ni interpreta un recibo anterior como prueba de
que el contenido actual ya está importado. Las bajas se recalculan desde el
estado actual y conservan sus comprobaciones existentes. El reemplazo devuelve
un checkpoint confirmado y el continuador del widget sigue en la misma operación.

Una solicitud atrasada no puede reclamar un bloque retirado: la reclamación
comprueba el manifiesto vigente bajo la misma guardia. Started y Uncertain,
fallos sin evidencia de reintento seguro, cambios de vínculo, historia incompleta
o capacidad excedida siguen deteniendo la ejecución. Esta corrección no añade
reconciliación automática de resultados inciertos ni ejecución en segundo plano
cuando se cierra el navegador. Las operaciones de otros tipos conservan sus reglas.

Validación: 78 pruebas locales de widget/auditoría y 12 escenarios de simulación
en memoria de las fuentes modificadas con CRM y guardias simulados, incluidos
plan v1/v2 cambiado, recibos conservados, próxima reclamación, solicitud atrasada,
guardia ocupada, rechazo del archivo y lectura que confirma una actualización
sin respuesta. Son comprobaciones de control de flujo; no prueban ejecución
Deluge real ni sustituyen aceptación funcional. No se ejecutó una sincronización
real ni se modificaron los checkpoints del viaje MFSP26101039 para verificar
publicación. No requiere cambios de código del widget para continuar; la nueva
prueba de su contrato queda local. Fuentes remotas mantenidas solo en memoria.

Implementación y publicación verificadas el 18 de noviembre de 2026.

## Motivo

TEST2026-003 (`616617000157853376`) agotó las 200.000 instrucciones durante la fase services de la operación `616617000178913859`. Booking y viajeros estaban confirmados; la auditoría confirmó 23 pasos, conservó la intención de 77 actualizaciones de servicios y solo 3 de las 11 partes de su resultado. No se ha cerrado, desbloqueado ni reejecutado esa operación antigua.

## Contrato publicado

- `sync_serviceblockclaim` (`616617000178893813`): helper interno, REST desactivado. Prepara y conserva un manifiesto fijo, comprueba las referencias y la estructura necesarias para el bloque pendiente y lo reclama mediante `widget_operationcheckpoint`.
- `syncservicesfromezuswithtoken` (`616617000144881591`): modo interno por bloques de hasta 4 pasos, 8 entradas de servicio o 2 bajas. Solo transforma y escribe las entradas seleccionadas. Recorre la secuencia completa para conservar numeración, opcionales, cancelados y comisión; no escribe la comisión parcial de un bloque. Las bajas y la comisión se ejecutan después de los bloques de importación. Conserva el comportamiento de los llamadores sin este modo.
- `wmc_syncprojectfromezus` (`616617000178169016`): en modo step ejecuta un único bloque por solicitud y devuelve `operation_pending`, `checkpoint_confirmed`, identidad de booking/operación y `sync_progress.service_blocks`. Solo confirma la fase services cuando todos sus bloques están confirmados.

Los bloques usan fases `services_plan` y `services_bN`, con manifiesto y recibos persistidos en `Widget_Operation_Steps`. Los rangos de las bajas se conservan por ID para que una baja anterior no desplace el cursor. No se guardan payloads de servicios ni tokens en el manifiesto. Los bloques inciertos conservan las guardias existentes. Un rechazo conocido puede revisarse mediante el flujo existente, pero nunca se reejecuta automáticamente una escritura incierta.

El manifiesto admite hasta 160 bloques y 27.000 caracteres para mantenerse dentro de la capacidad actual de checkpoints. Si excede la capacidad, se detiene antes de iniciar sus escritores. El tamaño por bloque reduce el coste acumulado por solicitud; no constituye una garantía universal sobre costes de funciones auxiliares o límites de otros servicios.

## Widget local

`workflow-operation-api.js` admite hasta 200 respuestas confirmadas, muestra el contador real de bloques y no envía una solicitud adicional al alcanzar ese límite. Los errores de transporte detienen la cadena sin reintentar. La recuperación identifica las nuevas fases con etiquetas legibles.

Estos cambios del widget siguen locales; no se ha empaquetado ni publicado el widget. El caso simulado de 23 pasos y 77 servicios termina en 23 solicitudes del coordinador, también dentro del límite de 24 del cliente anterior.

## Verificación

CRM aceptó y compiló las tres funciones. Se releyó su fuente publicada y se compararon sus tokens, respetando el formato normalizado por Zoho. No se ejecutaron funciones de negocio para verificar la publicación. La fuente se mantuvo en memoria, sin copias locales.

Las 61 pruebas locales de recuperación, sincronización/refresco y popup pasaron. Además, se ejecutó una simulación en memoria del control de flujo de la fuente modificada, traducida a JavaScript con escritores y checkpoints simulados. Verificó 77 servicios sin duplicación, límites por llamada, equivalencia con el flujo anterior para altas, opcionales, cancelados, bajas y comisión, detención ante cambios de fuente, bloqueo de resultados inciertos y ausencia de nuevas escrituras al repetir una continuación completada. Esta simulación no mide el contador Deluge ni sustituye la aceptación funcional real en Zoho.

Pendiente: publicación del widget, aceptación real del flujo por bloques y revisión separada de la operación antigua interrumpida.

## Comprobaciones por fase: corrección publicada el 18 de noviembre

Se publicaron y releyeron `widget_operationcheckpoint` (`616617000178181027`), `sync_serviceblockclaim` y `wmc_syncprojectfromezus`. Las tres siguen siendo internas, sin REST.

La operación usa ahora `source_binding_version=2`: identidad estable formada por proyecto Ezus, tipo de sincronización y opción de bajas. Ya no incluye la respuesta completa del proyecto. Cada fase no iniciada obtiene sus datos actuales, valida sus reglas y registra su recibo; las fases confirmadas se omiten. Una modificación posterior de contenido ya importado se recogerá en una nueva sincronización, sin repetir el bloque confirmado dentro de la operación actual.

Para las nuevas operaciones, el manifiesto de servicios usa versión 2:

- Pasos: verifica las referencias de los pasos asignados al bloque pendiente.
- Servicios: verifica referencias, orden por días y clasificación opcional/comisión que afectan a la numeración y a los rangos pendientes. Los importes, descripciones y notas se leen de la fuente actual al ejecutar el bloque.
- Comisión: verifica la cobertura de referencias importadas y calcula el resultado con los datos actuales.
- Bajas: conserva IDs fijos y vuelve a comprobar cada candidato contra la fuente actual antes de retirarlo. Un candidato que ya está presente en la fuente no se elimina.
- Los bloques confirmados se reconocen antes de comparar datos; las fases Started/Uncertain conservan prioridad y no se desbloquean por un cambio de fuente.

Los manifiestos históricos de versión 1 no contienen una base estructural reconstruible. Si tienen bloques pendientes conservan su comparación original; si todos sus bloques están confirmados pueden finalizar sin invalidarlos por cambios posteriores de la respuesta completa. No se inventa una base anterior ni se desbloquean resultados inciertos.

Las cabeceras antiguas pueden adoptar la identidad de fase local cuando todas sus fases activas están Completed o Failed con retry_safe=true. La migración adquiere una guardia exclusiva, relee cabecera y vínculo CRM/Ezus, conserva iniciador y huella histórica, publica solo el nuevo contexto y lo relee. No ejecuta escritores de negocio ni modifica recibos confirmados. Las cabeceras Superseded siguen cerradas. La recuperación `616617000179072098` ya figuraba Superseded por revisión al verificar su estado en esta intervención; no se reabrió.

El widget local conserva ahora el motivo específico de los errores nuevos (`context_reason`) en vez de sustituirlo por el mensaje genérico sobre una instantánea anterior. Este ajuste visual queda pendiente de publicación del widget; las comprobaciones de servidor están publicadas.

Validación: 62 pruebas locales pasadas. La simulación en memoria de las fuentes modificadas, con ámbitos independientes por función y CRM simulado, verificó continuación frente a cambios de metadatos, omisión de notas modificadas en bloques confirmados, lectura de datos nuevos en bloques pendientes, migración de una recuperación con solo project confirmado, conservación del iniciador, rechazo de Started/Uncertain, protección del vínculo y opciones, rechazo de cambios de estructura relevantes y conservación de los controles de otros workflows. No se ejecutaron sincronizaciones reales para verificar la publicación ni se guardaron fuentes remotas en el proyecto.
