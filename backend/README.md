# Backend de Brief (Netlify Functions)

Este servicio recopila los 16 feeds configurados, normaliza artículos, intenta extraer imágenes, agrupa titulares similares y aplica un ranking heurístico con diversidad de fuentes y categorías.

## Ejecutar localmente
1. Instalar Node.js 20 o superior.
2. Abrir una terminal dentro de esta carpeta.
3. Ejecutar `npm install`.
4. Instalar Netlify CLI: `npm install -g netlify-cli`.
5. Ejecutar `netlify dev`.
6. Abrir `http://localhost:8888/api/brief`.

## Publicar
Subir esta carpeta a un repositorio GitHub y crear un sitio nuevo en Netlify conectado a ese repositorio. Netlify detecta `netlify.toml` y publica la función. El endpoint será:
`https://NOMBRE-DEL-SITIO.netlify.app/.netlify/functions/brief`

También queda disponible `/api/brief`.

## Limitaciones honestas de esta primera versión
- Algunas fuentes pueden bloquear solicitudes automáticas, cambiar su RSS o no publicar imágenes.
- El ranking es una heurística inicial, no un modelo semántico de IA. Agrupa titulares parecidos y pondera actualidad, corroboración, longitud del título y peso de la fuente.
- La función consulta los feeds al recibir una solicitud y aplica caché HTTP de 5 minutos. Para producción conviene agregar almacenamiento persistente y una tarea programada.
- No reemplaza ni modifica por sí sola el código de la PWA. Para que la PWA consuma este endpoint hay que modificar su JavaScript y volver a publicarla.

- Actualización de configuración del backend.
