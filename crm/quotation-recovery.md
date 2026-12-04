# Ezus → Quotation: investigación y corrección

Verificado el 24-11-2026. Las funciones publicadas se consultaron directamente y se mantuvieron en memoria; este documento no contiene sus fuentes.

## Caso contrastado, sin modificarlo

Reserva `MFSP26111168`, Deals `616617000179961256`, proyecto Ezus `df19f8e6-cb5b-4e10-992f-888bf57d919d`.

- Creación y enlace del proyecto completados aproximadamente a las 13:03. Operación `616617000179979263`.
- Preparación `616617000179967281`: dos fallos de la fase `project`; no llegó a WorkDrive ni Desk. Los recibos antiguos guardaban que se podía reintentar, pero no el motivo.
- El historial de CRM registra Quotation a las 13:11:06 y un regreso a Request Qualified a las 13:28:44. Por tanto, el registro actual no reproduce por sí solo el bloqueo original.
- Una sincronización posterior cambió Arrival Date de 02-08-2027 a 01-08-2027. El proyecto consultado tiene como alternativa principal 01-08-2027 → 02-08-2027. Esto hace plausible un desacuerdo de fechas durante la preparación; los recibos antiguos no permiten demostrarlo como causa exacta.
- No se ejecutó ninguna función de negocio, transición, sincronización ni reparación sobre esta reserva durante la investigación.

## Orden real y brecha encontrada

Blueprint activo `Booking_Handling_1`, `616617000135728024`, layout Ezus Standard `616617000135016286`.

| Entrada | ID | Antes / durante | Después |
| --- | --- | --- | --- |
| Create Ezus Project | `616617000135728037` | Sin criterios ni entradas de transición configurados | Acción `616617000138835419`, función `updatedeskticketfields` (`616617000138661107`), delega en `bp_orchestratebookingtransition`, rama `create_project` |
| Move to Quotation | `616617000162599024` | Sin criterios ni entradas de transición configurados | Sin acciones |

En el widget, la creación con prefijo precedía a la preparación y a la llamada nativa del Blueprint. La creación podía terminar correctamente y la preparación fallar después. La preparación volvía a pasar por la función de creación, con validaciones y escrituras de agencia/contacto anteriores a la comprobación del proyecto enlazado. Además, recuperar la preparación solo refrescaba la pantalla: no continuaba Quotation. No existía un registro persistente que cubriera esa última transición.

La función asociada al Blueprint es una acción **posterior** al cambio de estado; no puede garantizar requisitos previos cuando se usa directamente desde CRM. La entrada Move to Quotation permite además omitir esa acción. La corrección del widget cubre ambas entradas, sin atribuir la transición al usuario de la conexión OAuth.

## Flujo corregido

1. Crear/enlazar el proyecto mediante el diario existente de creación. Si ya está enlazado, omitir el diálogo de creación y reutilizarlo.
2. Abrir una operación persistente `project_quotation`, vinculada a reserva, UUID y transición.
3. Consultar el estado de cualquier petición anterior antes de continuar. Una respuesta incierta no autoriza otra transición.
4. Completar proyecto, WorkDrive y Desk por fases. Un proyecto enlazado se verifica mediante lectura de Ezus: UUID, referencia, alternativa principal única y fechas. No se repite su creación, cambio de referencia ni sincronización de contactos durante esa verificación.
5. Volver a comprobar los permisos nativos y reclamar de forma exclusiva la fase `quotation`. El servidor exige recibos completos de preparación correspondientes a la misma reserva y a los enlaces actuales; también comprueba las fechas cuando el recibo las incluye.
6. Ejecutar una sola transición con la sesión nativa del usuario. La acción posterior reutiliza la preparación verificada cuando encuentra el recibo correspondiente; conserva la ruta anterior para usos directos de CRM.
7. Releer Stage en el servidor. Solo cerrar la operación si Quotation está confirmado, incluso si se perdió la respuesta del SDK. Un mensaje de éxito o guardado parcial no basta.

La recuperación continúa con la sesión nativa del usuario actual y sus permisos actuales. Los pasos completados se conservan; un rechazo explícito permite un reintento deliberado reutilizando la preparación. Las respuestas desconocidas permanecen pendientes de comprobación. La recuperación no retrocede estados más avanzados.

Se registran fase, mensaje, fecha, resultado, identidad de la operación y enlaces. El rechazo del SDK incluye código y campo cuando están disponibles. El usuario que reclamó la transición es quien puede registrar su respuesta nativa; otros usuarios pueden consultar el estado confirmado en CRM. Los diagnósticos persistidos se muestran escapados en Pending operations.

Las esperas tienen límite: 90 segundos para SDK nativo y 330 segundos para creación/solicitudes de fases. Vencer el plazo no cancela la ejecución remota ni implica que haya fallado; obliga a consultar su resultado antes de repetirla. La pantalla informa de proyecto, WorkDrive, Desk y comprobación de Quotation durante el proceso.

## Publicación verificada

| Función | ID | Cambio |
| --- | --- | --- |
| `widget_operationcheckpoint` | `616617000178181027` | Admite el diario `project_quotation` y conserva los controles existentes |
| `wmc_projectpreparationrun` | `616617000178279387` | Verifica proyectos existentes y conserva diagnósticos de fallos por fase |
| `wmc_quotationflow` | `616617000180026273` | Helper privado autenticado de intención, reclamación, comprobación y recuperación; no escribe Stage ni crea proyectos |
| `widget_workflowrecovery` | `616617000178214030` | Delega el protocolo y expone errores persistidos |
| `bp_orchestratebookingtransition` | `616617000169225147` | Evita repetir la preparación verificada en la acción posterior |

Las cinco funciones fueron releídas tras publicarlas: código coincidente salvo formato normalizado por Zoho, estado activo, sin borrador y REST API mode None. No se invocaron para comprobar su publicación.

Los cambios del widget son locales; no se ha publicado ni empaquetado el widget.

## Validación y límites

La batería dirigida cubre Blueprint nativo, permisos, errores, recuperación, creación con prefijo y confirmación del enlace. Incluye preparación fallida, reintento explícito, respuesta perdida con Stage confirmado, resultado desconocido sin repetición, respuesta parcial, cambio de permisos, identidad de otra reserva, cambio de booking durante la recuperación y SDK sin respuesta. Sus dobles de CRM comprueban el contrato del cliente; no sustituyen pruebas del runtime Deluge desplegado.

El barrido general inicial produjo 781 pruebas correctas de 797. Incluyó pruebas obsoletas que buscan fuentes Deluge locales eliminadas, una dependencia `linkedom` ausente y desajustes de otros fixtures. No se restauraron fuentes remotas locales ni se alteraron esos otros flujos para aparentar una validación completa. Se corrigieron los fixtures de las pruebas dirigidas para que inyecten las dependencias actuales del controlador.

Pendiente en Zoho:

- Publicar el código del widget mediante el procedimiento autorizado, sin generar ZIPs en este proyecto.
- Probar con una reserva de ensayo el flujo completo con usuario comercial y los fallos de Ezus, WorkDrive, Desk y respuesta nativa perdida. Verificar recibos, atribución y ausencia de duplicados en ambos sistemas.
- Revisar en el editor del Blueprint las entradas directas de CRM, especialmente Move to Quotation: siguen sin una garantía previa equivalente a la del widget. La API disponible no permite modificar un Blueprint que ya ha sido activado. Esta configuración no se ha cambiado ni se presenta como resuelta.
- No emplear la reserva histórica ya reparada como prueba destructiva del nuevo flujo.
