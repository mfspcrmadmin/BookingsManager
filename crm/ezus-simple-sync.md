# Sincronizaci?n directa con Ezus

Estado: 04/12/2026. Alcance autorizado: eliminar las recoveries solo de la sincronizaci?n con Ezus. Preparaci?n, presupuestos y asignaciones conservan sus recoveries.

## CRM publicado

Las entradas autenticadas syncprojectfromezus y sync_runprojectfromezus ejecutan ahora una importaci?n directa. La segunda conserva la selecci?n de project/travelers/services y sus combinaciones. wmc_sync_runprojectfromezus distingue esta ruta de sus llamantes internos anteriores. No se ampl?an roles: la entrada completa exige miembro activo y la selectiva administrador.

Helpers internos nuevos, REST None:

| API | ID |
| --- | --- |
| sync_simplelock | 616617000181430013 |
| sync_simpleread | 616617000181475016 |
| sync_simplework | 616617000181422015 |
| sync_simpleimport | 616617000181411023 |

La importaci?n directa no utiliza Widget_Operation_Steps, presupuestos persistidos de lectura, manifiestos de recuperaci?n ni Activity_Logs. Reutiliza el parser y los escritores de negocio, con validaci?n de pertenencia, respuestas individuales y ausencia de fallbacks/reintentos autom?ticos. Conserva la lectura paginada y la comprobaci?n de integridad del itinerario, la protecci?n de alternativa, las reglas de viajeros, servicios, comisiones y trabajos contables existentes.

Un bloqueo temporal en Widget_Record_Leases, clave EzusSync:<booking>, impide dos importaciones directas simult?neas. Es distinto del bloqueo de edici?n Deals:<booking> que ya mantienen los clientes publicados; evita bloquearse contra la propia sesi?n. Caduca a los 30 minutos y se verifica antes de escribir. Tras ?xito o error acreditado anterior a cualquier escritor, se libera. Ante resultado parcial/incierto se conserva hasta caducar: revisar los datos de CRM antes de un nuevo clic. No se promete atomicidad ni reanudaci?n tras un l?mite de ejecuci?n de Zoho.

sync_writecontext incorpora exclusivamente este contexto interno autenticado mediante el bloqueo real. La ruta anterior de fases/guardias se conserva para los procesos fuera del alcance. sync_ezusitinerary y syncservicesfromezuswithtoken seleccionan la lectura directa solo con ese contexto. Los cambios se integraron sobre las fuentes actuales, conservando cambios remotos recientes de otros trabajos.

widget_workflowrecovery excluye cabeceras sync_* antes de leer sus pasos y rechaza acciones de recuperaci?n sobre ellas. Si no queda otra operaci?n, evita tambi?n la consulta de historial de etapa. No cierra ni modifica los estados hist?ricos como Completed. El usuario autoriz? ignorar las nueve operaciones antiguas.

La consulta de los 17 schedules no contiene un schedule enlazado a sync_background_schedule. No se ejecut? ni se cre? uno, ni se alteraron schedules de otros procesos. Los helpers hist?ricos se conservan para consumidores internos y operaciones anteriores; no se borran a ciegas.

## Widget local

api.js usa executeSimpleSync: una llamada al importador, sin status previo ni resume. Elimina execution_mode e identificadores de operaciones antiguas de los argumentos, conserva String/Map y opciones, muestra spinner y comprueba el resultado. Una respuesta incierta o parcial no lanza otra llamada. Las recargas tras sincronizar omiten el refresco del panel de recoveries. Los dem?s procesos mantienen ese panel y su controlador.

Para widgets ya abiertos se conserva un recibo de ?xito compatible: operation_id identifica el bloqueo temporal, execution_mode=direct y sync_progress enumera las fases ya completadas. No representa una operaci?n reanudable ni un registro de Widget_Operation_Steps. Esto permite que las versiones publicadas que validan el recibo antes de Booking Won sigan funcionando durante la publicaci?n del frontend.

Los cambios de frontend permanecen locales, pendientes de publicar. No se generaron ZIPs, capturas ni previews.

## Validaci?n

- Compilaci?n de Zoho y relectura de funciones publicadas; sin ejecutar funciones de negocio para probarlas.
- 155 pruebas locales: importaci?n directa, refresco, edici?n y recoveries de otros workflows.
- 57 contratos de escritores con fuentes remotas actuales en memoria; los contratos anteriores de desactivaci?n inicialmente no coincid?an con una lectura previa, y se repitieron con las fuentes remotas finales.
- 20 contratos nuevos en simulaci?n restringida: bloqueo real, contexto, respuestas inciertas, exclusi?n de repeticiones y ausencia de dependencias de recoveries. Runner tests/simple-sync.contract.cjs; no contiene fuentes Deluge.

La simulaci?n no sustituye al runtime Deluge. La aceptaci?n en uso real y la medici?n del ahorro quedan pendientes. No se cuantifica un porcentaje.

## Asignaciones nuevas

El 04/12/2026 se activ? direct_v1 en las nuevas asignaciones: su fase sync utiliza una importaci?n directa sin recovery hija. Sus propios recibos y notificaciones permanecen; las operaciones hist?ricas conservan su modo. V?ase reservation-assignment-orchestration.md para alcance y validaci?n.
