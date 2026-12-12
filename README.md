# Brief Kit v2

Incluye:
- `android/`: proyecto Android nativo Kotlin, app básica, caché local, WorkManager y widget Glance adaptable.
- `backend/`: función Netlify para agregar los 16 feeds RSS recuperados del OPML original, extraer imágenes disponibles, agrupar titulares y aplicar ranking heurístico.
- `GUIA-PASO-A-PASO.md`: instrucciones para principiantes, desde GitHub/Netlify hasta instalar en Motorola.

**No es todavía una versión final de producción.** Requiere desplegar el backend, colocar su URL en Android, sincronizar/compilar en Android Studio y conectar el código fuente de la PWA. La primera versión del widget muestra titulares; todavía no incorpora imágenes en el widget.
