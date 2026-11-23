# Originales de las animaciones de sincronización

Se conservan aquí los cinco GIF que existían al optimizar el widget. No se
recuperaron los GIF borrados por el usuario. Esta carpeta está fuera de `app`.

Los activos optimizados mantienen sus nombres en `app/assets`. Se ajustaron
a un máximo de 224 × 126 píxeles, manteniendo proporción, para el espacio de
112 × 63 del widget y pantallas de doble densidad. Usan una paleta común de
128 colores por animación. Se conservaron duración y bucle; la codificación
puede fusionar fotogramas consecutivos que quedan iguales al reducirlos.

`optimization.json` contiene tamaños, dimensiones, fotogramas, duración,
comparación de píxeles a la resolución de salida y SHA-256 de originales y
optimizados. Total: 6.449.501 → 2.550.906 bytes, reducción del 60,45 %.

La herramienta `scripts/optimize-sync-gifs.py` procesó solo los GIF presentes,
validó todos los resultados antes de escribir y conserva estos originales.
Rechaza una repetición si encuentra el informe. Para revertir, comparar los
hashes y copiar a `app/assets` únicamente los originales que se quieran
recuperar, sin sobrescribir cambios posteriores.

Verificación: hashes y duración/bucle de los cinco archivos comprobados tras
la escritura; 16 pruebas locales de feedback y tooltips pasadas. No se generó
ZIP, captura, imagen de preview ni PDF. Cambio local, sin publicación del widget.
