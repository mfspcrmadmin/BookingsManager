# Límites de texto al importar pasos de Ezus

Publicado y releído en CRM el 09/12/2026: `buildbookingstepmapfromezusstep`, ID `616617000157853637`.

La conversión aplica un recorte final a los 48 campos de texto y texto largo que escribe, con los límites de la metadata de `Booking_Steps` consultada en esta fecha. Conserva los primeros caracteres hasta el máximo admitido. Los valores dentro del límite no cambian. Se mantienen los tratamientos previos, fechas, números y relaciones.

Incluye `PCM_Code` a 255 caracteres, `Name` a 120, los textos cortos a sus límites configurados y `Cancellation_Policy` e `Included` a 2000. Esto evita el rechazo por longitud del PCM de 1410 caracteres del paso de catamarán de MFSP2610976. No modifica los datos de Ezus.

Validación: publicación aceptada por Zoho y fuente publicada releída en memoria; 192 comprobaciones de límites en simulación restringida (vacío, inferior, igual y superior al máximo de los 48 campos), conservando el número de viajeros. No se ejecutó una sincronización real para probar la publicación. No se guardaron fuentes remotas ni se generaron ZIPs o previews.
