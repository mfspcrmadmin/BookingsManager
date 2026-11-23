# Auditoría de sincronización Ezus: investigación y cambio propuesto

Fecha: 17/11/2026. Estado: esquema y adaptación Deluge publicados con autorización explícita del usuario y fuente publicada releída. Modelo y avisos del widget locales. No se ha ejecutado ninguna sincronización ni escritura sobre el caso de referencia. No se han modificado logs históricos.

## Publicación verificada

### Reutilización verificada de recursos y acciones más visibles

Se publicaron y releyeron `wmc_projectpreparationrun` y `updatebookingcrmurlondeskticket`. La preparación comprueba el ID de carpeta ya asociado mediante GET a WorkDrive; exige coincidencia de ID y tipo carpeta antes de completar el paso con `reused_existing=true`, sin invocar el creador ni volver a guardar el mismo enlace CRM. Un enlace existente que no puede verificarse devuelve error y no autoriza crear otra carpeta. Sin enlace, se mantiene el creador y sus protecciones actuales.

El helper compartido de Desk ya leía el ticket y seleccionaba el esquema de su departamento; ahora compara todos los campos solicitados antes del update. Si coinciden, devuelve éxito con `reused_existing=true`, sin PUT. Si faltan campos o difieren sus valores, conserva la actualización existente; no se crean tickets en este helper. Se normaliza numéricamente el número de viajeros. El recibo de preparación conserva la reutilización de Desk. Esto también evita actualizaciones iguales en otros llamantes del helper compartido.

No se ejecutaron funciones de negocio para validar la publicación ni se cambiaron los guardias de contexto/origen. La reutilización ocurre al continuar y confirmar la fase; no convierte automáticamente una instantánea bloqueada en reanudable. Publicación verificada mediante comparación de la fuente remota releída.

Widget local: Continue usa estilo primario verde explícito y flecha, Close recovery incorpora icono informativo con tooltip y descripción accesible, se limita el ancho de lectura a 1120 px y las etiquetas de estado se alinean al extremo de su fila. La explicación de cierre conserva que los cambios guardados permanecen y los pasos sin terminar no se completan. Suite local de recovery, refresco y feedback: 57 pruebas pasadas. Widget sin publicar; sin ZIP ni imágenes de prueba.

### Detalles y errores junto a Continue; MFOF26111107

Investigación de `616617000178142337`: preparación pendiente `616617000178207327`, fase project `Failed` con `retry_safe=true`; no hay fases WorkDrive/Desk iniciadas en esa operación. El error original no está persistido en su checkpoint. CRM tiene enlazados proyecto Ezus, carpeta WorkDrive y ticket Desk. La fuente publicada de preparación intenta confirmar/reutilizar el proyecto, después la carpeta enlazada y finalmente actualizar Desk; antes valida la huella del contexto y no se garantiza que el intento antiguo pueda continuar si cambió. No se ha ejecutado esa preparación ni se ha creado otra carpeta.

Sincronización pendiente `616617000178904611`: project, travelers y services confirmados; alternative y audit pendientes. Su huella incluye el proyecto Ezus completo, por lo que un cambio de origen impide continuar con la instantánea anterior. Se conserva esa protección: no se cambió la huella ni se cerró el intento automáticamente.

Mejora local: Continue abre los detalles de su tarjeta, el paso activo muestra spinner y las etiquetas diferencian confirmado (verde), activo (azul), atención (ámbar) y no iniciado (gris). Se incorpora el avance de preparación desde sus recibos explícitos. Los errores sobreviven a la recarga de estado en la tarjeta correcta; el aviso general incluye nombre e ID de operación y dirige a sus detalles. El cambio de origen se explica como bloqueo que requiere revisión, conservando los pasos confirmados. No requiere publicar funciones CRM; requiere actualizar bookingsManager.

### Indicador residual después de completar recovery

MFSP26111135 (`616617000178904377`): encabezado de sincronización `616617000178921122` confirmado `Completed` mediante lectura directa, con las cinco fases completadas. El refresco del workspace incrementaba su identidad y podía cargar una lista vacía mientras `busy` seguía activo; el `finally` descartaba después el render de limpieza porque la identidad anterior ya no coincidía. Se ha separado el render de limpieza de la recarga condicional: siempre se elimina la actividad finalizada, sin repetir escritores ni consultar el booking anterior al cambiar de vista.

Corrección local del widget. La prueba de regresión reproduce cambio de identidad, respuesta sin pendientes y retirada del spinner y `aria-busy`. Suite específica de recovery, refresco y feedback: 53 pruebas pasadas. No se ha publicado el widget ni repetido la sincronización.

### Progreso de recuperación y distribución compacta del widget

La tarjeta de recovery se actualizaba únicamente antes y después de `executeWorkflowOperation`; por eso permanecía en cero durante las continuaciones. El observador local de progreso recibe ahora cada respuesta después de validar la identidad del checkpoint. El contrato atraviesa API, controlador y componente; solo las fases confirmadas por `sync_progress` avanzan el contador. Se reserva el refresco del workspace como último paso. Cambiar de booking descarta las actualizaciones anteriores y un fallo del observador visual no interrumpe una continuación segura.

La barra vacía se oculta en reposo. Durante la continuación se muestra el paso actual y se sustituye el estado “Ready to continue”. Se elimina el indicador global duplicado de la tarjeta activa. La distribución usa una cuadrícula compacta con acciones a la derecha y una columna en pantallas estrechas; los detalles permanecen plegados.

Cambios únicamente locales del widget; no requieren nuevas funciones CRM. Validación específica: 52 pruebas pasadas de recovery, refresco y feedback, incluyendo actualización intermedia de la tarjeta a través del continuador real simulado. Sin verificación visual en CRM ni publicación del widget.

### Rendimiento y simplificación de recovery, 17/11/2026

Se identificó una regresión introducida por la auditoría: `audit_syncBatch` ejecutaba los escritores individualmente y también persistía eventos completos para registros sin cambios. Se publicó de nuevo con escrituras reales de hasta 100 registros, lecturas por IDs en grupos de campos mediante el nuevo helper interno `audit_syncreadbatch`, comprobación de identidad y booking, y evidencia agrupada de intención y resultado con recibos por registro. No se pierde el antes de los campos modificados, los valores solicitados ni las diferencias observadas posteriores. Las respuestas inciertas siguen bloqueando cualquier repetición automática. Los registros iguales no se escriben ni generan Activity Logs individuales; el resumen de operación sigue registrándose.

`audit_syncevent` conserva únicamente ID, email y nombre del actor autenticado en lugar del objeto de organización completo. `audit_syncsummary` cuenta los resultados individuales de cada lote y sus rechazos. `audit_syncwrite` omite los eventos por registro sin cambios; los escritores reales conservan su protección frente a intenciones anteriores.

Las seis funciones modificadas o creadas fueron aceptadas por el compilador y su fuente publicada fue releída. No se ejecutaron sincronizaciones para comprobar la publicación. La reducción de llamadas está implementada, pero el tiempo real de una nueva sincronización no se ha medido.

`widget_workflowrecovery` reserva a Administración la revisión y cierre de sincronizaciones interrumpidas. Mantiene la continuación de pasos seguros y sus permisos existentes. El widget local presenta una tarjeta breve con “Synchronization paused”, conserva los cambios y dirige al usuario a Administración. Las herramientas administrativas quedan plegadas; no se solicita al usuario decidir si debe repetirse una escritura. Requiere actualizar el widget; no se ha empaquetado ni publicado.

Se revisaron y cerraron como `Superseded` los intentos obsoletos de MFSP26101018 (`616617000178861133`) y MFSP26101032 (`616617000178867185`). Se verificaron directamente los encabezados, pasos, guardias, booking e historial nativo; el segundo conservaba un fragmento explícito `no_changes` cuyo resto faltaba. No se reconstruyó ni sobrescribió ese log incompleto. Evidencias de conciliación: `616617000178874746` y `616617000178956530`. Las guardias adquiridas para el cierre quedaron liberadas. Los pasos originales se conservan; no se han marcado las sincronizaciones como completadas ni ejecutado escritores de negocio. Los bookings mantuvieron su `Modified_Time`.

El inventario posterior devuelve 26 operaciones pendientes, de las cuales 22 son sincronizaciones. Es un inventario cambiante; no se han cerrado en bloque ni revisado individualmente las restantes.

Validación local específica: 69 pruebas pasadas de recovery, modelo de auditoría, refresco tras sync, feedback y cambio de booking. Estas pruebas no validan la ejecución Deluge publicada ni constituyen aceptación funcional de una sincronización real.

### Progreso de sincronización por fases, 17/11/2026

`wmc_syncprojectfromezus` publica ahora `sync_progress` con el plan efectivo y sus fases confirmadas, también en las respuestas intermedias por checkpoint. La modificación añade únicamente metadatos de respuesta: no ejecuta más escritores, no cambia las opciones efectivas ni permite reintentar fases inciertas. CRM aceptó la publicación y la fuente releída coincide con la enviada.

El widget local consume ese contrato para mostrar una barra por pasos, su tarea actual y una lista compacta. La sincronización completa muestra booking, viajeros, servicios, enlace de alternativa, Activity Log y refresco del booking; las selectivas incluyen únicamente sus fases. Los pasos se confirman por las respuestas reales; no hay porcentajes basados en tiempo ni avances simulados. Dentro de una fase larga no existe progreso por servicio individual: se mantiene visible la tarea actual hasta que CRM la confirma.

La barra reserva el último paso al refresco de pantalla. La recarga interna conserva el diálogo de sincronización y el flujo exterior lo termina después de obtener los datos. Una respuesta perdida o inconsistente no avanza la barra ni repite escrituras; si no hay metadatos suficientes se muestra progreso indeterminado. Los errores cierran la presentación de progreso y dejan el mensaje de error disponible.

Cobertura local: sincronización completa, cola, sincronización selectiva y sincronización previa a crear borradores. No sustituye los indicadores de otras operaciones, como sincronización de contactos o transiciones Blueprint. El frontend necesita actualizarse para mostrar esta interfaz. No se ha ejecutado una sincronización real ni se ha publicado/empaquetado el widget para validar el cambio.

### Reconciliación de MFSP2608646, 17/11/2026

El mensaje de paso en ejecución o incierto correspondía a las recuperaciones antiguas, no a una nueva ejecución. Se contrastaron los 19 campos solicitados del booking `616617000169140301`: todos coinciden con CRM tras normalizar el número de viajeros. El timeline `616617000178884221` acredita los cuatro cambios económicos de las 13:48:13. Se registró la evidencia de revisión posterior `616617000178923535`, explícitamente distinta del recibo original perdido.

La operación selectiva `616617000178875133` ya había sido cerrada por la cuenta Ángela a las 14:15:48 (State Superseded, Operation_Key vacío). Una primera comprobación directa detectó ese cambio concurrente y abortó sin modificar su fase ni su encabezado.

Se cerró únicamente la operación completa obsoleta `616617000178904430` como Superseded. Se verificó la expiración de su guardia anterior `616617000178884218`, se retiró según el criterio de revisión del mecanismo actual y se adquirió por clave única la guardia exclusiva `616617000178956317`. Tras releer encabezado y fase, se conservó la incertidumbre histórica del paso antiguo y se cerró el encabezado con procedencia explícita de revisión por Codex y referencia a la evidencia. La guardia nueva quedó liberada y su lectura posterior confirmó Operation_Key vacío y State Completed.

No se repitió la actualización del booking, ni se ejecutaron viajeros o servicios. No se marcó la sincronización completa como Completed, no se borró historial y no se reemplazó el recibo original por una inferencia. La lectura posterior de Deals conserva los mismos importes y Modified_Time anteriores a la reparación. El cierre permite una nueva operación normal, pero no significa que las fases restantes de aquella sincronización se hayan realizado.

### Corrección del 17/11/2026: colisión del nombre único de evidencia

Se verificó que `Activity_Logs.Name` tiene unicidad, además de `Audit_Key`. El nombre anterior tomaba los primeros 80 caracteres del identificador del evento: intención y resultado compartían ese prefijo y todas las partes de un evento compartían el mismo nombre. La lectura real mostró intenciones guardadas sin resultado y eventos de dos partes con solo la parte cero. La persistencia del resultado podía fallar después de una escritura de negocio confirmada.

`audit_syncevent` utiliza ahora la clave SHA-256 completa de evento/parte en Name (79 caracteres con su prefijo). No se cambiaron nombres ni contenido de evidencias anteriores. Los errores de creación conservan código y mensaje CRM, clave y número de parte. `audit_syncwrite` devuelve esos diagnósticos y la confirmación de negocio por separado; `wmc_syncprojectfromezus` los conserva en el checkpoint y distingue actualización confirmada con auditoría incompleta de rechazo o resultado desconocido. Las tres funciones fueron publicadas y releídas con coincidencia del código enviado.

Regresión local: almacén simulado con unicidad independiente de Name y Audit_Key; intención y resultado con prefijo común, tres partes cada uno y repetición de solicitudes. Se crean seis registros distintos sin colisiones ni duplicados de recuperación. Total de pruebas locales: 55 pasadas. Estas pruebas no ejecutan escritores CRM.

Ejemplo comprobado en lectura: operación `616617000178875133`, booking `616617000169140301` (`MFSP2608646`). La intención conserva venta anterior 11.187 y solicitada 12.817; la lectura posterior actual muestra 12.817 y los otros tres importes solicitados. Esto acredita el estado observado y no sustituye al recibo original perdido. No se reejecutaron escrituras ni se alteraron journals pendientes. MFOF2607005 no presenta una operación nueva en la lectura realizada durante esta segunda incidencia.

### Corrección del 17/11/2026: límites de texto en MFOF2607005

Se confirmó un defecto de la implementación publicada en `audit_syncevent`: Deluge rechaza pedir más caracteres de los que contiene un texto mediante `left`. Los límites de 80 caracteres para el nombre y 255 para el resumen se aplicaban sin comprobar primero la longitud. El problema pertenece al backend y no depende de actualizar el widget.

Se sustituyeron ambos recortes por condiciones de longitud y un recorte únicamente cuando el texto supera el límite. CRM aceptó la corrección y la fuente publicada releída coincide con la enviada. Se comprobaron en memoria 18 casos de frontera (vacío, corto, límite y exceso para ambos máximos), usando comprobación estricta de índices. Son comprobaciones de límites y de publicación, no una sincronización real.

Booking afectado: `616617000164278029`, referencia `MFOF2607005`. Lectura de recuperación: cuatro encabezados Pending (`616617000178875128`, `616617000178886164`, `616617000178909152`, `616617000178943160`). La operación de viajeros `616617000178909152` tiene la fase travelers Completed y la fase audit Started; no se debe repetir su importación de viajeros. Las otras operaciones conservan project/services Started. No se alteraron checkpoints, no se desbloquearon guardias y no se repitió ninguna sincronización para probar la corrección. Estos resultados pendientes requieren revisión de la operación existente antes de cualquier recuperación.

Se crearon `Operation_ID` (`616617000178860230`) y `Audit_Key` (`616617000178876532`) en `Activity_Logs`, ambos texto de 100 caracteres. Metadatos releídos: filtrables, asociados al layout Standard; `Audit_Key` tiene unicidad sin distinción de mayúsculas, compatible con SHA-256 hexadecimal. Los permisos de campo siguen los perfiles existentes del módulo.

CRM aceptó y se releyeron las siguientes doce funciones publicadas, con coincidencia del código enviado salvo formato de espacios:

| API | Cambio publicado |
| --- | --- |
| `audit_syncread` | Lectura directa CRM v8 para obtener contenido completo y verificar ID, sin convertir una lectura fallida en vacío. |
| `audit_syncdiff` | Comparación tipada según metadatos por módulo; valores desconocidos explícitos y lookups por ID. |
| `audit_syncevent` | Evidencia fragmentada, SHA-256 del contenido y clave única, límites y atribución separada. |
| `audit_syncwrite` | Evidencia anterior antes de escribir; resultado individual, lectura posterior, textos legibles y deltas económicos observados. |
| `audit_syncbatch` | Resultados por registro; detiene nuevas escrituras tras incertidumbre. |
| `audit_syncsummary` | Resumen persistente de la operación a partir de sus evidencias, comprobando fragmentos y paginación. |
| `getezustepsbyproject` | Paginación acotada, tokens y referencias repetidas, comprobación de líneas por paso. |
| `syncprojectfromezus` | Propaga el actor autenticado, manteniendo la firma pública existente. |
| `sync_runprojectfromezus` | Propaga el actor autenticado en la ruta selectiva. |
| `widget_workflowrecovery` | Registra separadamente al actor que reanuda; el iniciador permanece en el encabezado original. |
| `syncservicesfromezuswithtoken` | Instrumenta altas, cambios, bajas confirmadas, comisión y retirada de pasos; conserva las guardias anteriores. |
| `wmc_syncprojectfromezus` | Lee CRM de nuevo, usa evidencias persistentes entre fases y publica el resumen v2. |

Los seis helpers nuevos se crearon como funciones internas, sin habilitar acceso REST. `actlog_create` permanece sin cambios para conservar sus consumidores v1; la sincronización utiliza los nuevos helpers v2.

Para una entrada antigua que invoque directamente el sincronizador de servicios sin contexto, se asigna una operación independiente y el iniciador queda desconocido; no se atribuye a la cuenta ejecutora. Los casos sin cardinalidad de líneas comprobable deshabilitan bajas y retiradas. Las notas de línea, Guests, Distribution, Bedding y el texto de comisión que excedan el campo conservan el contenido de origen en evidencia persistente y declaran el recorte aplicado al campo CRM.

El resumen referencia las partes de booking y servicios mediante `Operation_ID`; no concentra todo el contenido en un único campo. Los eventos conservan intención y resultado separados. Si una escritura resulta incierta no se emite un fallback automático; siguen vigentes los checkpoints y la revisión humana. El código no pretende que una lectura posterior pruebe autoría causal.

La instrumentación usa escrituras de un registro por llamada, con la semántica bulk original para servicios/pasos y escritura individual para los campos de booking. Esto aumenta las llamadas API y puede aumentar la duración. Límites explícitos: 100 páginas de origen, 200 fragmentos de 4.000 caracteres de contenido por evento y diez páginas de 200 logs al ensamblar el resumen. Alcanzar un límite genera evidencia incompleta/error, nunca una baja deducida ni un recorte silencioso. No se ha medido el rendimiento mediante sincronizaciones reales.

Actualización del widget: no es necesaria para generar la auditoría remota ni cambia el contrato de sus botones. Publicar la fuente actual de `bookingsManager` incorpora la visualización de `activity_log_warning`; permanece pendiente esa actualización del widget. No se ha empaquetado ni publicado ningún widget.

## Evidencia consultada directamente

- Booking `616617000159193723`, referencia `MFSP2605026`, proyecto `bbabc172-6939-4cc3-a954-a5d32180084b`.
- Metadatos completos de `Deals`, `Booking_Services` y `Activity_Logs`.
- Código publicado, sin solicitar borrador: `syncprojectfromezus`, `sync_runprojectfromezus`, `wmc_syncprojectfromezus`, `wmc_sync_runprojectfromezus`, `syncservicesfromezuswithtoken`, `sync_getbookingrecords`, `widget_workflowrecovery`, `widget_operationcheckpoint`, `actlog_create`, `parseezusprojecttozohobooking`. El código se mantuvo en memoria; no se guardaron copias ni respuestas con fuente.
- Diez Activity Logs del booking, mediante COQL con `more_records=false`. Siete contienen únicamente el falso cambio de venta `47482` a `47482.0`. Otro combina ese falso cambio con diferencias económicas reales. Dos presentan 21 campos con antes vacío; el log por sí solo no acredita que estuvieran vacíos.
- 77 servicios CRM, mediante COQL con fin de resultados confirmado. Servicio `616617000161604260`: compra unitaria actual 1.243, cantidad 2, total compra 2.486. Estos valores actuales no prueban por sí solos un incremento histórico de 636.
- Proyecto y programa Ezus: 41 pasos, 93 líneas, todas las páginas recorridas; `items_count` coincide con las líneas devueltas en cada paso. Incluye comisión de agencia. La diferencia con 77 servicios CRM no acredita bajas ni omisiones del sincronizador.
- Muestra de timeline del servicio anterior: la cuenta ejecutora es `616617000000365001`; una entrada identifica la función de sincronización. Esta muestra no es una reconstrucción completa del timeline ni acredita el autor original en Ezus.

## Causas confirmadas en las funciones publicadas

1. `wmc_syncprojectfromezus` convierte antes y después a texto. Esto produce el falso cambio decimal.
2. Usa `ifnull(booking.get(campo), "")`: campo no obtenido, clave ausente y vacío quedan indistinguibles. Además acepta `args.booking` en su ruta interna. Las dos entradas públicas sí eliminan esa copia aportada por el cliente.
3. `bookingChanges` es una lista de memoria. En ejecución por fases, `project` devuelve y la siguiente petición vuelve a inicializarla. El checkpoint guarda el número de campos, pero no el detalle. El log de la fase `audit` puede perder los cambios de `project`.
4. Los servicios se leen y escriben por lotes; no aportan detalle de sus cambios al Activity Log del booking. Hay rutas de error antes de crear el log final.
5. El límite por valor de 200 caracteres descarta detalle. `actlog_create` envía `Changes_JSON` sin fragmentación ni validación de longitud y acepta `execution_id` aunque el esquema consultado no contiene `Execution_ID`.
6. Las entradas públicas obtienen el actor mediante `widget_authorizeRequest` y sobrescriben el email del navegador. En recuperación, `widget_workflowrecovery` pasa el email del usuario que reanuda; no se debe usar para sustituir al iniciador original conservado en el contexto del journal.
7. `sync_getBookingRecords` comprueba pertenencia, IDs repetidos y páginas; se detiene con error al agotar diez páginas de 200. Ese límite no equivale a fin de resultados.

El helper Deluge `getEzusStepsByProjectWithToken` tiene API name `getezustepsbyproject`. En la investigación inicial recorría `next_token` recursivamente, sin comprobar tokens repetidos, límite de recursión o `items_count`. La publicación descrita arriba sustituye esa lectura por paginación acotada y comprobaciones explícitas; no amplía las reglas que autorizan una baja.

## Implementación local

`app/js/sync-audit.js` contiene el contrato ejecutable v2, sin efectos remotos:

- Decimal exacto mediante representación canónica, sin redondear diferencias reales; fechas, instantes con zona, booleanos, conjuntos de selección y lookups por ID de texto. Mantiene el nombre del lookup en la evidencia.
- Estados `not_retrieved`, `absent`, `empty`, `value`, `invalid` y `record_absent`. Omitir una clave en una respuesta no permite inventar un antes vacío. `ZCRMTAREA` no se acepta como contenido.
- Mutaciones explícitas de creación, modificación, desactivación y baja; valores iniciales en altas. Nunca calcula bajas a partir de elementos que faltan en una lista.
- IDs de operación, intento y mutación; referencias Ezus; iniciador, ejecutor y autor original separados; origen `ezus_import`, `crm_direct` o `automation`. El autor original requiere evidencia y fecha explícitas aportadas por un adaptador de confianza.
- Solicitado, observado, confirmado y divergente por separado. Una divergencia posterior no se atribuye automáticamente a una automatización. Un acuse de escritura debe identificar el registro y el tipo de evidencia.
- Estados de resumen `no_changes`, `completed`, `partial`, `failed`, `uncertain`; recuento de una mutación confirmada una sola vez, conservando los intentos. Los fallos anteriores siguen visibles: el adaptador debe resolver los intentos mediante el journal antes de declarar completada una recuperación.
- Descripción legible con antes y después; deltas separados de compra unitaria, venta unitaria, cantidad y totales observados. No calcula una conciliación del presupuesto con los servicios.
- Fragmentación reversible del JSON completo en sobres de hasta 32.000 caracteres, sin cortar el JSON ni sustituir notas por marcadores. Manifiesto con cantidad de partes y longitud; rechaza partes ausentes o repetidas.
- Persistencia mediante adaptador: buscar la clave antes de crear, exigir confirmación, rechazar contenido contradictorio y no reintentar automáticamente una respuesta perdida. El adaptador necesita unicidad remota para evitar carreras.
- Lector paginado que exige fin de resultados verificado, IDs únicos y pertenencia correcta; errores, cursor repetido o límite agotado invalidan la instantánea.

El módulo JavaScript permanece como modelo local ejecutable; los helpers Deluge publicados implementan la ruta remota. Sus pruebas locales no validan la ejecución del código desplegado. El widget muestra localmente `activity_log_warning` después de una sincronización confirmada en las rutas de cola, booking, preparación de borrador y sincronización selectiva.

## Diseño autorizado y aplicado

Se reutiliza `Activity_Logs` con los dos campos adicionales autorizados y verificados:

| API propuesta | Tipo | Finalidad |
| --- | --- | --- |
| `Audit_Key` | Texto de 100 caracteres, único | Clave determinista de evento/parte; impide duplicados incluso con peticiones concurrentes. |
| `Operation_ID` | Texto de 100 caracteres, indexable/filtrable según CRM | Enlaza resumen, evidencia de booking, servicios, intentos y journal existente. |

Construir `Audit_Key` como SHA-256 de la tupla canónica operación/fase/registro/intento/tipo de evento/índice de parte (64 caracteres); no concatenar nombres largos dentro del campo. Conservar esa tupla en el detalle. Persistir intención y resultado como eventos distintos; las recuperaciones reutilizan las claves del intento confirmado. Un intento nuevo conserva otra identidad y no sobrescribe el anterior.

No usar el inexistente `Execution_ID`. La clasificación, versión, índice de parte y manifiesto quedan en JSON v2; no requieren picklists nuevas. `Source_System=CRM` indica el ejecutor compatible con la picklist actual; `origin=ezus_import` y `source=Ezus` identifican el origen dentro del detalle. No inventar la opción `Ezus` en la picklist actual.

El adaptador debe usar `Summary` <=255, `Details` <=2000, `Name` <=120 y `Changes_JSON` <=32000, límites confirmados por metadatos. El texto abreviado debe indicar que existe detalle en los registros enlazados; nunca truncar silenciosamente la evidencia.

Alcance de la adaptación, preparado leyendo de nuevo las funciones publicadas:

1. Entradas públicas y recuperación: conservar el actor autenticado con ID y email; tomar el iniciador del encabezado original de la operación, registrar separadamente quién reanuda y la identidad ejecutora. No confiar en campos de identidad del navegador.
2. `wmc_syncprojectfromezus`: refrescar el booking desde CRM y validar su ID; obtener campos largos completos antes de comparar. Persistir una evidencia de intención y del antes antes de invocar cada escritor. La fase final ensambla el resumen desde evidencia persistente, no desde listas de memoria. Conservar opciones efectivas y fechas de lectura/escritura.
3. `syncservicesfromezuswithtoken`: recibir contexto auditado interno de operación y fase; conservar estado anterior por ID y referencia; asociar cada resultado de lote con su payload e ID. Registrar éxitos y rechazos individuales. Confirmación insuficiente o respuesta perdida => incierto, sin repetición automática. Leer después los campos calculados y cualquier escritura que necesite comprobarse; no afirmar que la respuesta contiene valores que no devuelve.
4. Registrar por separado las modificaciones derivadas que ejecuta el propio flujo: comisión del booking, enlace de alternativa, metadatos de última sincronización y retirada confirmada de pasos. Los jobs asíncronos necesitan propagar el ID de operación y registrar sus propios resultados antes de afirmar su aplicación.
5. La ruta v2 está en `audit_syncevent`, con claves deterministas, validación de límites, fragmentación y confirmación. `actlog_create` se conserva intacta para sus llamadas v1; no se modifican logs históricos.
6. Checkpoints: almacenar referencias compactas a las evidencias y su estado. No introducir todo el contenido de notas en `Checkpoint_JSON`. Persistir el detalle antes de completar una fase; si falla el log después de la escritura de negocio, conservar el resultado confirmado y marcar la auditoría incompleta. Reparar el log sin repetir la escritura de negocio.
7. Mantener guardias, leases y revisión humana. Un intento nuevo solo puede seguir a un rechazo seguro o a la revisión explícita del resultado incierto. Una lectura actual no reconstruye el antes perdido.

La adaptación Deluge fue aceptada por el compilador de CRM y su publicación se verificó mediante lectura posterior. Se preparó íntegramente en memoria, sin guardar fuentes, copias ni respuestas de código de funciones en el proyecto. La verificación de publicación no constituye aceptación funcional de una sincronización real.

## Cobertura y límites

| Ruta | Estado actual de esta entrega |
| --- | --- |
| Sincronización completa, cola y selectiva | Instrumentación remota v2 publicada; avisos de fallo de log añadidos localmente al widget. |
| Booking y servicios importados | Escritores v2 publicados y fuente releída; ejecución funcional real no ejercitada. |
| Edición directa de servicios/notas/estados desde widget | No instrumentada por esta entrega; timeline nativo. |
| Otros widgets, edición manual, API externa, Blueprint y workflows | Timeline nativo; no se afirma cobertura universal. |
| Recalculo de settlements y jobs asíncronos | Requiere propagación y escritura de recibos desde cada job. |

Riesgos y coste: la evidencia aumenta registros y llamadas API. Para N mutaciones se necesitan lecturas completas, persistencia previa y posterior por mutación, lecturas posteriores cuando corresponda y al menos un registro por fragmento; no existe un coste fijo de una sola llamada por booking. Agrupar escrituras dentro del máximo real del API, confirmar cada resultado y detenerse con estado parcial al alcanzar un presupuesto. No reducir evidencia ni retirar registros para cumplir un límite. Diseñar retención y acceso a fragmentos junto al módulo; no guardar tokens, solicitudes completas ni respuestas con datos ajenos a los campos instrumentados. Las notas pueden contener datos personales sensibles: permisos de lectura restringidos y retención acordada antes de desplegar.

Las lecturas anterior y posterior no forman una transacción CRM: una edición concurrente o un workflow puede producir divergencias. Registrar esa limitación; no asignar autoría causal sin evidencia nativa. La fecha `updated_at` de Ezus o sus managers no acreditan quién modificó cada línea; conservarlos solo como datos de origen con su precisión, sin convertirlos en autor original.

## Validación

Pruebas locales: `node --test tests/sync-audit.test.cjs tests/workflow-recovery.test.cjs tests/booking-sync-refresh.test.cjs`.

Resultado: 54 pruebas pasadas, cero fallos.

Cubren formatos numéricos equivalentes y diferencias reales, antes desconocido, lookups con el mismo nombre, altas con venta cero, fechas y zonas, cantidades y totales, rechazo parcial, resultados inciertos, reintentos/deduplicación, límites del texto y paginación incompleta. Verifican además que los avisos de auditoría sobreviven al refresco y se conservan las reglas de continuación existentes.

Se comprobaron además contratos sobre la fuente remota releída: ninguna escritura directa restante de booking/servicios/pasos fuera del adaptador auditado, evidencia anterior previa al escritor, guardias de fallback y de fuente incompleta, y conservación del iniciador del journal. No se han usado copias Deluge locales como evidencia remota. La publicación sí está verificada; no se han ejecutado funciones de negocio para probarla ni hay aceptación funcional en navegador. No se han generado ZIP, imágenes, capturas ni previews.
