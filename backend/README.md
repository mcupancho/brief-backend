# Brief 0.6 — recopilador híbrido (API 1.2.0)

## Instalar sobre el backend que ya existe

1. Descomprimí el ZIP. En GitHub abrí la raíz de `mcupancho/brief-backend`, rama main.
2. Add file → Upload files: arrastrá la carpeta `backend` descomprimida (no el ZIP).
   Las rutas deben empezar por `backend/`, nunca por `backend/backend/`.
3. Hacé un único commit: **Brief 0.6 — recopilación híbrida y refresh manual**.
4. Esperá que Netlify indique Published / Live. Conservá la base de build `backend`, Node 24, la URL y el sitio actuales.
5. Abrí:
   https://brief-backend.netlify.app/.netlify/functions/brief?mode=today&refresh=1
   Verificá `apiVersion: "1.2.0"`, `feedsConfigured: 24`, `archive: "persistent"` e `items`.
   La cantidad que responde puede ser menor si un proveedor no está disponible.
6. Probá el archivo:
   https://brief-backend.netlify.app/.netlify/functions/brief?mode=latest&limit=100
7. Después instalá Brief Android 0.6. No cambies la URL.

## Qué cambia

- Se mantienen las 16 entradas anteriores. Se agregan 5 consultas temáticas de Google News
  (Argentina, internacional, tecnología, música y Zona Norte) y 3 mapas de noticias web
  publicados directamente por La Nación, Perfil y Ámbito.
- Los mapas XML de noticias aportan título, vínculo directo, fecha y, si existe, imagen.
  No se descarga el texto de cada noticia, no se eluden paywalls ni se inventan resúmenes.
  Se excluyen secciones fuera del interés editorial, con límite de 25 artículos por mapa
  y 10 por temática. Las búsquedas aportan hasta 18 artículos y 4 por editor.
- Cada fuente de búsqueda muestra el editor real informado por Google; conserva el campo
  `feed` para las preferencias de Brief. Se quita el sufijo redundante del titular.
  Las búsquedas sirven para uso personal, no comercial; no se supone una API oficial con SLA.
- Noticias Argentinas y los sitios generalistas se clasifican por la sección de la URL
  (o categoría RSS explícita cuando no se reconoce la sección), no por país del editor.
  Una sección desconocida queda en Actualidad. Los artículos ya archivados se reclasifican.
  Las secciones de los medios y las búsquedas pueden tener errores editoriales; no es un clasificador semántico.
- Para el mismo título y editor, se prefiere el enlace directo al duplicado de Google.
  Las coincidencias de titulares parecidos alimentan Hoy. Como antes, los enlaces de Google
  no suman como medios independientes verificados; el puntaje y agrupamiento son aproximados.
- Se conserva la memoria de 48 horas de Netlify Blobs, hasta 2.500 artículos y 4 MiB.
  Sin cambios de clave persistente ni borrado de historial. El primer acceso tras desplegar
  esta versión vuelve a consultar las fuentes aunque haya un snapshot anterior reciente.

## API

| Parámetro | Resultado |
|---|---|
| sin mode / ranked | Hasta 30 por defecto (máx. 50), priorizando Hoy |
| mode=today | Hasta 15 titulares agrupados y diversos del día en Buenos Aires |
| mode=latest | Archivo cronológico |
| limit | Hasta 15 en today, 100 en latest |
| offset | Siguiente página de latest; usar nextOffset hasta null |
| refresh=1 | Consulta manual (solo primera página), evita caché HTTP, revisa proveedores si pasaron 5 min desde el último intento |

Las consultas automáticas conservan 30 minutos de caché de proveedores; la manual
puede volver a consultarlos a partir de 5 minutos. Si se toca el botón antes, se
devuelve la misma edición sin volver a consultar cada sitio. Se mantiene el horario real
de generación de la edición. La app muestra aparte la hora de consulta del widget.
No se agrega un cron ni un servicio pago. El backend público usa recursos de Netlify:
más fuentes y actualizaciones pueden consumir más créditos; revisá el plan y las métricas.
El límite de consultas reutiliza el snapshot persistente, no es un sistema de seguridad
contra abuso público ni garantiza que solicitudes concurrentes no consulten a la vez.

En un fallo total se conserva la historia mientras sea válida; sin historia devuelve 503.
Los medios pueden cambiar sus mapas, filtros o disponibilidad. Los artículos de búsqueda
pueden abrir primero Google News y redirigir al sitio original. No traducimos noticias.

## Validación

Se probaron los tres mapas y las cinco consultas nuevas con XML real descargado.
Pruebas locales con Node 24: clasificación, mapas, atribución, deduplicación, caché manual,
persistencia simulada, fallos, modos y concurrencia. Ejecutar `npm ci && npm test`.
La prueba de integración con el runtime real de Netlify requiere publicar.
