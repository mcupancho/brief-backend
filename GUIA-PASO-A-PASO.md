# Brief: guía paso a paso (sin asumir que sabés programar)

Vamos despacio. No intentes hacer todo el mismo día. Primero dejamos funcionando el servicio de noticias; después conectamos Android; al final integramos la PWA.

## Antes de empezar: qué vas a necesitar
- Una computadora (Windows, Mac o Linux). Hacer todo esto desde el celular sería bastante más engorroso.
- Una cuenta de GitHub gratuita.
- Una cuenta de Netlify (podés usar la misma con la que publicaste la PWA).
- Android Studio instalado.
- El ZIP de este proyecto.

## PARTE A — Preparar el backend de noticias

El backend es el servicio que lee tus 16 fuentes y le entrega a la app una lista unificada.

1. Descargá y descomprimí `Brief_Kit_v2.zip`.
2. Dentro vas a encontrar la carpeta `backend`.
3. Creá un repositorio nuevo en GitHub llamado `brief-backend`. Dejalo vacío (sin README ni archivos iniciales).
4. En GitHub, elegí **Add file → Upload files** y arrastrá el CONTENIDO de la carpeta `backend` (no la carpeta contenedora).
5. Confirmá con **Commit changes**.
6. Entrá a Netlify e iniciá sesión.
7. Elegí **Add new project → Import an existing project**.
8. Conectá GitHub y elegí `brief-backend`.
9. En la configuración de build, dejá el comando de build vacío. Si te pide directorio de publicación, usá `.`. La función ya está configurada en `netlify.toml`.
10. Publicá el sitio.
11. Netlify te va a dar una dirección parecida a `https://brief-backend-xxxx.netlify.app`.

### Comprobar que funciona
Abrí esta dirección en el navegador, agregando:
`/.netlify/functions/brief`

Ejemplo:
`https://brief-backend-xxxx.netlify.app/.netlify/functions/brief`

Si funciona, vas a ver un texto largo que empieza con algo parecido a:
`{"generatedAt":"...","feedsConfigured":16,...}`

Si aparece un error, no sigas con Android todavía: copiame el mensaje o mandame una captura.

## PARTE B — Preparar Android Studio

1. Descargá e instalá Android Studio desde el sitio oficial: https://developer.android.com/studio
2. Descomprimí el ZIP en una carpeta fácil de encontrar, por ejemplo `Documentos/Brief`.
3. Abrí Android Studio.
4. Elegí **Open** y seleccioná la carpeta `android` que está dentro de `Brief_Kit_v2`.
5. Esperá a que termine la sincronización de Gradle. La primera vez puede tardar y descargar componentes.
6. Si Android Studio pregunta si confiás en el proyecto, aceptá porque son los archivos que acabás de descargar.
7. Abrí el archivo:
   `app/src/main/java/com/brief/news/data/BriefApi.kt`
   En esta versión la dirección se configura en `app/build.gradle.kts`, en `BRIEF_API_BASE_URL`.
8. Abrí `app/build.gradle.kts` y reemplazá:
   `https://TU-SITIO-BACKEND.netlify.app/.netlify/functions/`
   por la dirección real de tu backend, manteniendo al final `/.netlify/functions/`.
9. Guardá el archivo y tocá **Sync Now** si aparece la barra de sincronización.
10. Conectá el Motorola Edge 30 Fusion por USB. En el teléfono activá Opciones de desarrollador y Depuración USB (si no sabés hacerlo, te guío cuando lleguemos a ese paso).
11. En Android Studio, seleccioná el teléfono en la lista de dispositivos y tocá el triángulo verde **Run**.

## PARTE C — Agregar el widget

1. Mantené apretado un espacio vacío de la pantalla de inicio del Motorola.
2. Entrá en **Widgets**.
3. Buscá **Brief**.
4. Mantené apretado el widget y arrastralo a la pantalla.
5. Redimensionalo desde los bordes para probar el formato compacto, mediano y grande.

## PARTE D — Generar el APK para instalarlo sin Android Studio

Cuando la app ya funcione:
1. En Android Studio abrí **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
2. Esperá a que termine.
3. Tocá **locate** en la notificación de resultado.
4. El archivo APK se puede copiar al teléfono e instalar. Android puede pedir autorización para instalar desde esa fuente.

## ¿Y la PWA que ya tenés?

El backend ya queda preparado para compartir el mismo listado, pero la PWA publicada no cambia automáticamente. Para conectarla necesito que me compartas el proyecto fuente de la PWA: un ZIP con los archivos HTML, CSS, JavaScript, manifest y demás recursos, o el enlace a su repositorio GitHub.

No hace falta que entiendas esos archivos. Yo hago la modificación y te devuelvo el proyecto listo para volver a publicar.

## Importante
Este paquete es una base de desarrollo. No está compilado ni verificado en un teléfono real todavía. El backend es una primera versión funcional de agregación RSS con ranking heurístico. La app Android tiene caché local básica y widget de titulares; las imágenes dentro del widget y una caché persistente más avanzada quedan para la siguiente iteración. No te saltees la comprobación del endpoint antes de compilar Android.
