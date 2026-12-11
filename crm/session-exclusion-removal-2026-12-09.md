# Retirada de exclusión entre sesiones

Publicado en CRM el 09/12/2026 por petición expresa del usuario.

- `widget_recordlease` (`616617000178011001`): las reservas se identifican por módulo, registro y token de sesión. Otra sesión del mismo registro no impide adquirir una reserva. Se mantienen la autenticación, los permisos, la identidad y el vencimiento de cada reserva. Las sesiones anteriores pueden terminar con su reserva original.
- `sync_simplelock` (`616617000181430013`): cada importación obtiene una reserva independiente. No consulta ni bloquea una clave compartida por booking. Los escritores siguen comprobando booking, identificador y token de su propia importación. Las reservas anteriores siguen siendo comprobables por sus propietarios.

Esto sustituye la exclusión compartida descrita en `editing-recovery.md` y `ezus-simple-sync.md`. Se permite edición e importación simultánea entre sesiones; esta política no ofrece serialización entre ellas. No se han retirado las comprobaciones de datos, pertenencia, permisos ni los controles de resultados inciertos de los escritores.

Zoho confirmó la publicación y se releyeron las dos fuentes publicadas en memoria. Coinciden con el cambio enviado salvo los paréntesis redundantes que normaliza Zoho. Una simulación limitada con la fuente publicada de `sync_simplelock` pasó cinco comprobaciones: dos adquisiciones independientes para el mismo booking, comprobación de ambas reservas y rechazo de un token ajeno. No se ejecutó ninguna función de negocio ni una sincronización real para validar la publicación.

No se modificó el frontend ni se generaron ZIPs, capturas o previews. El cambio remoto se aplica también a los clientes ya publicados. Los controles locales contra doble clic y guardados pendientes dentro de una misma instancia permanecen.
