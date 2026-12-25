# Brief — motor editorial v0.5 (API 1.1.0)

## Publicar una sola vez, en el proyecto que ya funciona

1. Conservá el respaldo de tu repositorio. No borres la app Android ni el proyecto de Netlify.
2. Descomprimí el ZIP. Contiene solamente la carpeta `backend` (no toca Android).
3. En GitHub, abrí **la raíz** de `mcupancho/brief-backend`, en la rama `main`.
4. Usá **Add file → Upload files** y arrastrá la carpeta `backend` descomprimida. Confirmá
   que la lista de rutas empiece por `backend/`, no por `backend/backend/`.
   Los archivos existentes se actualizan en el mismo lugar. No subas el ZIP ni node_modules.
5. Hacé un único commit: **Brief v0.5 — motor editorial**.
6. Esperá a que Netlify publique ese commit (Live). Mantené la base directory en
   `backend`, Node 24 y las demás opciones actuales. No crees otro sitio, ni cambies la URL.
   Netlify instalará la nueva dependencia de almacenamiento desde package.json / package-lock.json.

## Probar

- Portada diaria:
  https://brief-backend.netlify.app/.netlify/functions/brief?mode=today
- Cronológico:
  https://brief-backend.netlify.app/.netlify/functions/brief?mode=latest&limit=50
- Compatibilidad con la app actual:
  https://brief-backend.netlify.app/.netlify/functions/brief?limit=30

En la respuesta, verificá que `archive` sea `persistent`, que `feedsConfigured` sea 16
y que haya noticias en `items`. Si `archive` es `unavailable`, hay que revisar los logs
de la función antes de decir que la memoria funciona. El API se mantiene operativo
con datos de la consulta si no puede leer/escribir Blobs. `day` usa hora de Buenos Aires.

Si el deploy falla, no hagas nuevos commits a ciegas: revisá el Deploy log. Si ya
publicó pero devuelve un error, revisá los logs de la función. Podés volver a publicar
el deploy anterior desde Netlify.

## API

Misma ruta y campos de artículos que la versión anterior. Los clientes viejos pueden
ignorar propiedades adicionales.

| Parámetro | Resultado |
|---|---|
| sin mode / mode=ranked | Hasta 30 por defecto (máx. 50); primero los titulares de Hoy, después noticias recientes adicionales, agrupadas |
| mode=today | Hasta 15 acontecimientos publicados hoy, agrupados y ordenados por relevancia |
| mode=latest | Últimos artículos de las últimas 48 h, por fecha descendente, sin agrupar por acontecimiento |
| limit | Cantidad por página (today máx. 15, latest máx. 100) |
| offset | Paginación solo de latest; continuar con nextOffset hasta null |

`coverageCount` es una aproximación basada en dominios distintos, no prueba de
independencia editorial. `relatedSources` y `relatedArticles` permiten examinar otras
coberturas (máximo 8 enlaces asociados). El agregador de Google no suma como medio
independiente. `score` es la puntuación base: 48% cobertura, 37% actualidad con caída
gradual en 48 horas, 15% peso de la fuente ya existente. La selección aplica además
penalizaciones suaves por concentración temática y por fuente. No se usa longitud
del titular, clics, permanencia, publicidad ni perfiles ocultos.

## Memoria y recursos

Se guarda un snapshot de todo el sitio (no uno por deploy) con Netlify Blobs.
Retención móvil de hasta 48 horas, con topes de 2.500 artículos y 4 MiB.
No se retroalimentan datos anteriores a la primera consulta exitosa: la memoria
crece con las consultas. Se capturan hasta 35 artículos por feed y se refrescan
las fuentes al primer acceso tras 30 minutos, no por cada solicitud.
No se agrega otra tarea programada: se aprovecha la actualización Android
existente. Si el sistema demora o suspende el worker, pueden faltar noticias
que desaparezcan del RSS antes de la siguiente consulta. El refresh manual
también respeta esa ventana. La API es pública y Netlify puede cobrar créditos
por solicitudes, computación y otros recursos según el plan; no se garantiza costo cero.
La caché HTTP es de 60 segundos. En un fallo total se mantiene historia válida
(si existe); de no haber datos devuelve 503 para que Android conserve su copia local.

## Limitaciones

- Heurística textual: puede agrupar mal dos noticias similares o no relacionar
  titulares redactados de forma diferente, especialmente en español e inglés.
- No traduce ni genera titulares, ni determina la importancia real de un hecho.
  La portada está limitada por las fuentes seleccionadas. Con una sola fuente de
  Argentina y otra internacional no se puede medir cobertura plural de esos ámbitos.
- Los artículos sin fecha válida no aparecen en Hoy; se conservan al final del modo
  cronológico, con retención desde su primera captura.
- Esta actualización no incluye todavía una UI para los tres modos, personalización
  de intereses, ni cambios del widget. La app instalada mantiene la ruta actual y
  recibe el modo ranked, de hasta 30 titulares.
- Comprobado con Node 24 y pruebas locales de ranking, persistencia simulada,
  concurrencia y una muestra RSS: 10 pruebas aprobadas. También se verificó el
  bundle esbuild y una ejecución con el SDK real de Blobs y respuestas de red
  simuladas. Falta probar el runtime de Netlify y feeds reales.

## Desarrollo

Node.js 22.12 o superior (recomendado 24). Ejecutar `npm ci` y `npm test`.
Para probar localmente con Blobs, usar Netlify Dev vinculado al proyecto.
Documentación: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
