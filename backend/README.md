# Brief backend 1.3.0 (Android 0.7)

## Publicar en el proyecto existente
1. En Netlify, abrí el proyecto **brief-backend** > Project configuration > Environment variables. Agregá BRIEF_ADMIN_TOKEN con un código aleatorio privado de 32 o más caracteres, disponible para Functions. No lo publiques en GitHub ni dentro del APK. Conservá el código para ingresarlo en Brief. Los cambios de variables necesitan un nuevo deploy.
2. Reemplazá el contenido de la carpeta backend/ de tu repositorio por el contenido de este ZIP (no anidar backend/backend). Conservá el mismo proyecto, base directory backend, y URL. Dejá que Netlify haga deploy con Node 22 o superior.
3. Comprobá https://brief-backend.netlify.app/.netlify/functions/brief?mode=today : apiVersion 1.3.0, 37 fuentes configuradas con las nueve categorías iniciales, archive persistent. Algunas fuentes pueden no responder temporalmente. Si ya editaste la configuración, el número será el que hayas elegido.
4. Abrí la aplicación 0.7 > Fuentes > Vincular e ingresá el mismo código. Todas las modificaciones se guardan en Netlify Blobs, sin recompilar ni publicar la app. Configuración y archivo se mantienen en el mismo sitio entre deploys.

## API
- GET /.netlify/functions/brief?mode=today : hasta 15 titulares editoriales del día de Buenos Aires, widgetItems y radarItems independientes.
- GET /.netlify/functions/brief?mode=latest&limit=100&offset=0&categoryId=arg : archivo de hasta 48 h, paginado; categoryId opcional. ranked se conserva para clientes anteriores.
- GET / PUT /.netlify/functions/config : consultar estado y actualizar configuración. POST con {url,language} descubre una fuente. Authorization: Bearer <código privado>. Los cambios requieren la revisión actual; una edición concurrente devuelve 409.
- Las consultas ordinarias reutilizan resultados durante 30 minutos por fuente. Actualización manual del dueño: como mínimo 5 minutos entre consultas de una misma fuente. Una fuente nueva se consulta al solicitar noticias; una desactivada se excluye tanto de las consultas futuras como de los resultados. No agrega cron ni una API de pago. El volumen de tráfico y ejecución depende del uso, las fuentes activas y Netlify.
- El servicio preserva las publicaciones de la ventana de 48 h incluso si desaparecen del RSS, con límites de tamaño/retención. Agrupa títulos parecidos y diversifica. Las preferencias de Hoy y Para vos no dependen de clics.
- Fuentes iniciales: config-default.json. feeds.json es el catálogo histórico usado por las pruebas de compatibilidad, no la configuración activa. Los datos persistentes del usuario tienen prioridad. No editar config-default para cambiar una configuración ya personalizada: usar la app.
- Infobae Argentina: mapas de política, economía y sociedad, más filtro local conservador; mundo separado por ruta. Noticias Argentinas: secciones nacionales. Para sitios que no ofrecen RSS útil se usa búsqueda de Google News restringida al dominio (y sección cuando es posible). Las noticias pueden no tener imagen/resumen y algunos vínculos pasan por Google News. El filtrado de temas es aproximado, no una clasificación humana.
- Radar: Google Trends Argentina, independiente de Hoy y widget, no acceso directo a X/Twitter; puede activarse/desactivarse. No se extraen artículos completos ni se eluden restricciones de editores.
- HTTPS público, DNS y destinos de red acotados, validación de redirecciones, tamaño/tiempo máximos. Los nuevos dominios se prueban mediante RSS, RSS anunciado, sitemap de noticias o Google News. No todos los sitios son compatibles; no se garantiza disponibilidad continua.
- La API de noticias es de lectura pública como antes; el código protege edición y refresco manual acelerado, no constituye un sistema multiusuario.

## Pruebas
npm ci
npm test
Validación local: 19 pruebas automatizadas y lectura de respuestas reales de las 37 fuentes iniciales. El entorno Netlify del usuario debe verificarse después del deploy.
