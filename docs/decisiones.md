# Decisiones técnicas — micro-landing-el-ancla

Registro de decisiones tomadas en el proyecto, con el problema que las
motivó y la alternativa descartada.

---

## 2026-09-20 — Multitenant por path: un deploy, N comercios

### Problema

El proyecto era single-tenant: nombre, paleta, textos y contactos en
`config/negocio.ts`, planilla en tres variables de entorno, imágenes en
`public/ofertas/`. Vender la pantalla a un segundo comercio implicaba clonar el
repo o un deploy separado con su propia config, y cada mejora habría que
replicarla a mano.

El cliente pidió "que esto sea multitenant". En julio se había explorado
convertirlo en un SaaS y se pausó en la primera pregunta de discovery.

### Decisión

**Un solo deploy, N comercios identificados por path** (`/<slug>`):

- `app/[tenant]/…` resuelve el comercio desde un **registro tipado en el repo**
  (`tenants/<slug>.ts` + `tenants/index.ts`). Slug desconocido → 404.
- La **URL del CSV de cada planilla va en una variable de entorno de Vercel**
  (`TENANT_<SLUG>_CSV_URL`), no en el archivo del tenant: el repo es público y
  esa URL da acceso a todas las pestañas de la planilla del cliente.
- Los diseños son un **catálogo de plantillas** (`templates/`) sin colores
  fijos: la paleta del comercio entra como CSS variables en `.screen`. Cada
  oferta elige su plantilla de cartel desde una columna `plantilla` en la
  planilla (desplegable); vacío = default del comercio.
- `/` **renderiza** el comercio `DEFAULT_TENANT`, no redirige.
- Sin auth, sin base de datos, sin panel.

### Por qué no un SaaS

Registro self-serve, panel, cobranza con Mercado Pago, soporte: meses de
trabajo y un producto distinto. El cuello de botella real para vender a
comercios de barrio es logístico (instalar la TV, configurar la planilla por
WhatsApp), no técnico. Con 5-20 clientes, "alta = un archivo + una env" es más
barato que cualquier panel.

### Por qué no un deploy por comercio

Sería el cambio de código más chico (parametrizar `config/negocio.ts` por env),
pero cada cliente es un proyecto de Vercel que hay que crear, configurar y
redeployar en cada mejora. Con path, agregar un cliente no toca Vercel salvo
una variable.

### Por qué path y no subdominio

`el-ancla.tuapp.com` necesita dominio propio con DNS wildcard. `tuapp.vercel.app/el-ancla`
funciona hoy con el dominio gratis. Quien ve la URL es un Fire TV, no una
persona. Migrar a subdominio después no toca el código de tenants.

### Por qué `/` renderiza y no redirige

La TV de El Ancla apunta a `/` y cambiarla requiere ir al local. El Service
Worker solo cachea respuestas `ok`; un 307 no lo es. Con redirect, la TV
perdería el fallback offline —justo el caso para el que existe el SW— hasta que
alguien le cambie la URL. Renderizando, `/` sigue siendo HTML cacheable. El
redirect queda como limpieza futura.

### Por qué el registro en el repo y no en una planilla maestra o DB

Tipado: si un tenant olvida un campo, no compila; `tenants/registro.test.ts`
valida slug y plantilla default. Cero infra. El logo y las imágenes ya no están
en el repo (ver ADR siguiente), así que el commit del alta es un archivo de 40
líneas.

### Trade-offs

- Un slug desconocido responde 404 **solo si no hay `loading.tsx` en la raíz**:
  ese boundary de Suspense hace que Next empiece a streamear con 200 antes de
  que el `notFound()` del layout corra (verificado: con el archivo 200, sin él
  404). Se sacó `app/loading.tsx`; `/` muestra ~0,6 s en blanco en cada reload
  en vez de "Cargando…". `app/[tenant]/loading.tsx` sí existe.
- `loading.tsx` de `[tenant]` es genérico (sin nombre ni paleta): Next no le
  pasa `params`.
- El desplegable de `plantilla` y el del catálogo de imágenes se configuran a
  mano en cada planilla al dar de alta. Es un paso del checklist, no código.

Spec: `docs/superpowers/specs/2026-09-20-multitenant-cloudinary-design.md`.

---

## 2026-09-20 — Imágenes en Cloudinary; se elimina el pipeline de `sharp`

### Problema

Las fotos de producto vivían en `public/ofertas/` y el logo en `public/`. Para
que no entraran pesadas al repo (causa documentada de freeze en el Fire TV,
ADR 2026-06-19) se construyó entre las sesiones 16 y 20 un pipeline de
compresión: `scripts/optimize-images.mjs` con `sharp` en `prebuild`, un hook
`pre-commit`, un workflow de GitHub Actions que commiteaba como bot, y una
suite de tests para que el bot no entrara en loop.

Con varios comercios eso no escala: cada cliente subiendo PNGs al repo, cada
uno con su carpeta, y el mismo corte fotografiado N veces. El cliente ya estaba
armando en Cloudinary un **catálogo con nomenclatura universal**
(`asado-de-tira`, `asado-completo`) para que todos los comercios usen la misma
imagen y elijan por desplegable, sin errores de tipeo.

### Decisión

**Todas las imágenes en Cloudinary; el repo no tiene PNGs salvo el favicon.**

- La planilla trae `imagen = asado-de-tira`; la app arma
  `https://res.cloudinary.com/<cloud>/image/upload/f_auto,q_auto,w_1200,d_placeholder.png/catalogo-comun/asado-de-tira`.
  `f_auto,q_auto` entrega WebP/AVIF comprimido al ancho justo — mejor que lo
  que hacía `sharp`, sin código propio. `d_placeholder.png` sirve una imagen
  genérica si el slug no existe.
- Logo: public_id `logos/<slug>` en `tenants/<slug>.ts`, servido con `w_400`.
- Íconos PWA: derivados del logo con `f_png,w_192,h_192,c_pad,b_white` (y 512)
  desde el manifest por tenant. Sin archivos.
- `<img crossorigin="anonymous">`: Cloudinary responde CORS, la respuesta no es
  opaca y el Service Worker la cachea sin el padding de cuota que Chrome aplica
  a respuestas opacas. `sw.js` v7 agrega `res.cloudinary.com` a los orígenes
  cacheables; sin eso, con la wifi caída el cartel mostraría precio sin foto.
- **Se elimina**: script, test, hook, workflow, scripts de npm, `sharp`,
  `public/ofertas/`, `public/logo.png`, `public/icons/`, `app/manifest.json`.

### Por qué borrar lo que se acababa de arreglar

En sesión 20 se encontró y arregló la causa de que el workflow fallara, se
probó de punta a punta y se agregó el hook. Dos días después se borra todo.
No fue en vano: destapó que el CI corría en otra versión de Node (arreglado
para el CI de código, que sigue) y dejó claro que el problema de fondo era
tener imágenes en el repo. Mantener cuatro mecanismos para cero archivos sería
peor que haberlos escrito.

### Qué no se hace

- **Leer el catálogo maestro desde la app.** El desplegable en la planilla del
  cliente se alimenta del catálogo maestro por `IMPORTRANGE`; la app confía en
  el slug que llega en la fila. Es configuración de Sheets, no código.
- **Migrar los slugs de El Ancla a la nomenclatura universal en el cutover.**
  Las 22 imágenes se suben a Cloudinary con los nombres que ya usa su planilla
  (`pechito`, `pata-muslo`, …). Renombrar después, de a una. Un cambio de
  producción por vez.
- **Imágenes propias por comercio fuera del catálogo.** Si aparece el caso:
  carpeta `clientes/<slug>/` y un prefijo en el slug.

### Dos efectos de `d_placeholder` que conviene conocer (2026-10-01)

1. **Un slug borrado puede seguir viéndose bien.** El CDN sirve la copia
   cacheada del archivo viejo (verificado: `pechito-x2` devolvía 200 con sus
   129.074 bytes originales horas después de borrarse de la cuenta). Cuando
   expira la caché, el cartel pasa al placeholder sin aviso. **"Se ve bien" no
   prueba que el asset exista.**
2. **Cada slug mal escrito deja un registro fantasma en la cuenta.** Pedir un
   public_id inexistente con `d_placeholder.png` hace que Cloudinary registre
   ese nombre con formato `unknown` y cero bytes. Los typos de las planillas de
   los clientes van a ensuciar el catálogo de a poco; hay que limpiarlo cada
   tanto.

Nada de esto cambia la decisión: `d_placeholder` sigue siendo correcto, porque
el objetivo es que la pantalla del local nunca muestre una imagen rota.

**Cómo verificar si un slug existe**: la Admin API de Cloudinary, no la URL. En
el repo del catálogo (`catalogo-comun`) hay un `npm run verificar` que compara
carpeta local, Cloudinary y hoja maestra. Probar la URL puede dar 200 por caché.

### Costo y cuota

Cloudinary free: 25 créditos/mes (~25 GB de transferencia). Una pantalla
recarga cada 30 min, ~20 ofertas, y el browser cachea las imágenes por su
`Cache-Control` largo: consumo despreciable. Vercel deja de servir PNGs de
`/public`.

---

## 2026-08-30 — Render dinámico: el reload manual tiene que traer el precio nuevo

### Problema

Pregunta directa del cliente: "si cambio un precio en el Sheets y aprieto
actualizar en el Fire TV, ¿toma el cambio?". La respuesta era **no**.

La pantalla es un display de precios de una carnicería. Cuando el cliente corrige
un precio mal cargado, el ciclo esperable es: edita la planilla, aprieta
actualizar en la TV, ve el precio nuevo. Lo que pasaba en cambio:

1. **ISR** (`export const revalidate = 60` en `app/page.tsx`): pasados los 60 s,
   el request siguiente **devuelve igual la página vieja** y recién entonces
   dispara la regeneración en background. Es el comportamiento documentado de
   stale-while-revalidate
   (`node_modules/next/dist/docs/01-app/02-guides/incremental-static-regeneration.md`,
   "the next request will still return the cached (now stale) page"). Efecto
   práctico: el precio nuevo aparecía en el reload **siguiente**.
2. **Data cache de `fetch`**: los tres lectores usaban
   `next: { revalidate: 60 }`, con la misma lógica de expiración.
3. **Cache de Google**: el CSV publicado se sirve con
   `Cache-Control: private, max-age=300` (medido con `curl` sobre la URL real).

Como la pantalla es el único tráfico del sitio (un reload cada 30 min), la
regeneración en background la disparaba ella misma — y el resultado de esa
regeneración lo veía recién el reload de 30 minutos después. La percepción del
cliente ("se actualiza dos veces por día") es consistente con este patrón:
siempre estaba mirando datos de una generación anterior.

### Decisión

Sacar todo el caching del lado de la app:

- `app/page.tsx` (y las dos rutas de desarrollo): `export const dynamic =
  'force-dynamic'` en vez de `revalidate = 60`. Render en cada request.
- `lib/sheets.ts`: los tres `fetch` pasan a `cache: 'no-store'`
  (`FETCH_SIN_CACHE`). Alcanza también a `/api/productos`, `/api/ofertas` y
  `/api/config`.
- `urlSinCache()`: `&_cb=<timestamp>` en la URL del CSV, para que ningún cache
  intermedio (CDN de Google, proxy del ISP, router del local) responda con una
  copia vieja. Verificado con `curl`: Google ignora el parámetro y devuelve 200
  con el mismo contenido.

### Por qué no un `revalidate` más corto

Bajar a 5 o 10 segundos no arregla el problema, solo lo achica: la semántica
sigue siendo stale-while-revalidate, así que el reload que cae justo después de
expirar **sigue viendo la versión vieja**. Para que el reload manual sea confiable
—que es el pedido— hay que sacar la cache, no acortarla.

### Por qué no revalidación on-demand (`revalidatePath`)

Sería lo correcto si el cliente publicara los cambios desde un panel nuestro:
guardar → invalidar cache. Pero acá la fuente es una planilla de Google que el
cliente edita directo; para enterarnos de la edición haría falta un webhook desde
Apps Script, o sea código que vive en la planilla del cliente y hay que mantener
por cada local. Complejidad desproporcionada para un sitio con un solo lector.

### Costo real de renderizar dinámico

Tres `fetch` a Google por request. El tráfico es una pantalla que se reloadea
cada 30 min, más los reloads manuales del dueño: del orden de 150 requests
diarios a Google en el peor caso. Nada cerca de un rate limit, y en Vercel es
tiempo de función, no ancho de banda. Medido en local contra el build de
producción: ~600 ms por request.

### Trade-off aceptado: se pierde la red de contención del ISR

Antes, si Google fallaba, Vercel seguía sirviendo la última página buena
generada. Ahora los lectores devuelven `[]` ante un error y la pantalla muestra
el empty state hasta el reload siguiente (hasta 30 min con un cartel de "no hay
precios" en el local).

Se aceptó porque el fallo tiene que ser específico —Vercel arriba pero Google
caído o rechazando— y porque el caso frecuente que ya está cubierto es otro: si
se cae la wifi del local, el Service Worker sirve la última pantalla buena desde
su cache (ADR 2026-05-25).

Mitigación disponible si el caso llega a aparecer: guardar la última data buena
en `localStorage` y renderizarla cuando las props llegan vacías. No se
implementó ahora — sería resolver un problema que todavía no se observó.

> **2026-09-19 — descartada definitivamente.** Se le propuso al cliente y la
> rechazó: prefiere pantalla vacía a un precio potencialmente desactualizado.
> No es un pendiente, es una decisión de producto.

### Lo que este cambio no puede resolver

> **Medido el 2026-09-20:** una edición de celda tardó ~4-5 min en aparecer en
> el CSV publicado (208 s de poll + el rato previo). Es el techo del F5 hoy.

La URL configurada es `/pub?output=csv` ("publicar en la web"). Ese endpoint
tiene un pipeline de publicación propio de Google: la edición tiene que pasar por
él antes de existir en el CSV, y ninguna cache nuestra interviene ahí. Si tras
este cambio el cliente sigue viendo demora, el paso siguiente es migrar a
`/d/<ID_REAL>/export?format=csv&gid=<GID>` con la planilla compartida como
"cualquier persona con el enlace puede ver" — sirve el estado actual del
documento, sin publicación intermedia. Requiere el **ID real** de la planilla (el
que aparece en `/pub` es un ID de publicación distinto, verificado: pedir
`/export` con ese ID devuelve 404) y cambiar `GOOGLE_SHEETS_CSV_URL` en Vercel.

---

## 2026-08-25 — Optimización de imágenes en CI: trigger por `push`, commit del bot a `master`

### Problema

El pipeline de compresión (ADR 2026-07-03) corre en el hook `prebuild`, o sea
dentro del contenedor efímero de Vercel. Vercel sirve la imagen liviana ✓, pero
**el resultado nunca vuelve al repo**. Eso quedó registrado como trade-off
aceptado en ese ADR ("el objetivo es que el Fire TV nunca sirva la versión sin
comprimir, no mantener el repo liviano"), y esta sesión revisa esa postura.

El problema es **prospectivo**, no actual: hoy el repo está razonablemente
liviano porque en sesiones 9 y 16 se corrió el pipeline a mano y se commitearon
los resultados. Pero la próxima imagen pesada que se commitee queda pesada en la
historia de git para siempre, y eso ya pasó dos veces por olvido (ver ADR
2026-07-03). Consecuencias: clonar más lento, cada build recomprime desde el
original pesado, y en local el dev server sirve el archivo sin comprimir.

Pedido original del cliente: **correr el script una vez por día**.

### Decisión

Un workflow de GitHub Actions (`.github/workflows/optimize-images.yml`, el
primero del proyecto) que corre el pipeline y **commitea el resultado a
`master`**. Trigger por `push` a `master` que toque `public/ofertas/**.png` o
`public/logo.png`, más `workflow_dispatch` para forzar una pasada a mano.

Orden de pasos deliberado: `npm ci` → `npm test` → `npm run optimize:images` →
commit. Los tests corren **antes** de optimizar: si el pipeline está roto, el job
falla sin haber tocado un archivo del repo.

### Por qué no un cron diario (el pedido original)

Las imágenes de `public/ofertas/` **solo cambian cuando alguien commitea una
imagen nueva**: no se suben por panel, no vienen del Sheets, no se generan en
runtime. Un job diario encontraría trabajo únicamente el día en que se commiteó
una imagen — y ese día el trigger por `push` ya lo cubre. Las otras 364 corridas
serían ruido.

### Por qué commit directo y no un PR

Va contra la regla del proyecto de que **los commits los hace el usuario**. Se
planteó explícitamente la alternativa (abrir un PR para aprobación manual) y el
usuario eligió el commit directo del bot. Queda registrado como decisión
consciente, no como descuido.

### El bug que destapó el test de idempotencia

`scripts/optimize-images.mjs` no era testeable: paths hardcodeados y `main()`
ejecutándose al importar el módulo. El refactor mínimo fue exportar
`optimizar(filePath, resizeWidth)` y poner `main()` detrás de un guard de
entrypoint (`import.meta.url === pathToFileURL(process.argv[1]).href`) — sin eso,
importar el módulo desde un test correría la compresión real sobre `public/`.

Ese refactor no cambiaba comportamiento. El test de idempotencia sí obligó a
cambiarlo:

```
316320 !== 316324
```

Recomprimir un PNG **ya comprimido** sigue raspando unos pocos bytes en cada
pasada: `sharp` elige filtros levemente distintos sobre la imagen ya
redimensionada. Con la guarda original (`buf.length < before`), un ahorro de 4
bytes bastaba para reescribir el archivo — y con el workflow commiteando en
automático eso significa **commit + deploy de Vercel + recarga de todas las
pantallas del local para ahorrar 4 bytes**.

Fix: `MIN_AHORRO_BYTES = 1024`. El archivo se reescribe solo si la compresión
ahorra más de 1 KB. Es el **único cambio de lógica** del script en esta sesión, y
era condición necesaria para que la automatización sea segura: sin umbral el
pipeline no es idempotente. Verificado sobre datos reales tras el fix: ninguna de
las 21 imágenes de entonces se reescribió y `git status` quedó limpio.

### Tests: `node --test`, cero dependencias

Runner incorporado de Node 18+, sin sumar Vitest ni Jest. Decisión deliberada por
tamaño del proyecto (~1.700 líneas). `scripts/optimize-images.test.mjs` trabaja
sobre un directorio temporal con imágenes generadas al vuelo — **nunca toca
`public/`**. Seis casos: comprime una imagen grande, respeta el ancho máximo, es
idempotente, no agranda una imagen ya chica, no corrompe el PNG, deja intacto lo
que no es imagen. El test de idempotencia es el que sostiene la segunda defensa
contra el loop de commits (ver abajo).

### Riesgos aceptados

- **Loop infinito de commits**: el commit del bot es un `push` a `master`, que
  volvería a disparar el workflow. Dos defensas, ambas necesarias:
  `if: github.actor != 'github-actions[bot]'` en el job, y la idempotencia del
  script (cubierta por test). No se depende de una sola.
- **Deploy automático**: el commit del bot dispara deploy de Vercel, y las
  pantallas se recargan con el build nuevo dentro de la ventana de 30 min del
  `location.reload()`. Interrupción visual de 1-2 s. Mitigación: como el trigger
  es `push` y no un cron nocturno, esto solo ocurre cuando el usuario ya estaba
  commiteando una imagen — o sea, ya iba a haber deploy igual. El workflow no
  agrega deploys que no fueran a ocurrir de todos modos.

### Qué no entra

- **`prebuild` se mantiene** como segunda línea de defensa: si Actions se
  desactiva o el workflow falla, Vercel igual sirve imágenes optimizadas.
- **Parámetros de compresión intactos** (`resize` 1200px, `compressionLevel: 9`,
  `effort: 10`).
- **Umbral de 500 KB sigue siendo warning, no bloqueante**: `costillar.png` (576
  KB) ya está en ese estado de forma aceptada desde el ADR 2026-07-03, y hacerlo
  bloqueante rompería deploys por un caso conocido.
- **WebP/AVIF descartado**: cambiaría el contrato `/ofertas/{slug}.png` que usa
  el cliente al subir imágenes.

### Configuración requerida en GitHub (una sola vez)

**Settings → Actions → General → Workflow permissions → `Read and write
permissions`**. Sin eso, el `git push` del job falla con `403`.

### Estado: fallaba en cada corrida (resuelto el 2026-09-19)

`cortes-de-cerdo.png` (3,35 MB, sin comprimir) se commiteó a `master` el
2026-08-25 y no hubo commit de `github-actions[bot]` detrás. La sospecha inicial
(permiso de escritura sin setear) **era falsa**: el permiso estaba bien. La API
de GitHub mostró 3 corridas, las 3 en `failure` en el paso de tests.

Causa: `node --test "scripts/**/*.test.mjs"` — Node 20 (el del workflow) no
expande globs en `node --test`; en local pasaba porque la máquina corre Node 25.
Fix en sesión 20: `"test": "node --test"` sin argumentos (descubrimiento por
convención, funciona en 20/22/25) y `node-version: 22` (20 está EOL desde abril
2026). Prueba completa el mismo día: `pechito.png` entró con 804 KB, el bot
commiteó la versión de 231 KB y ese commit no re-disparó el workflow.

**Ajuste posterior (misma sesión)**: el commit del bot deja el clon local un
commit atrás en cada imagen nueva. Se agregó `.githooks/pre-commit` que comprime
los PNG staged antes de que entren al commit, activado por el script `prepare`
de `package.json` (`git config core.hooksPath .githooks`). Con eso el caso
normal es: la imagen ya entra liviana y el workflow no commitea nada. El
workflow sigue existiendo como red de seguridad para clones sin el hook. Lección: **el CI corre en otra versión de Node que la máquina de
desarrollo; cuando un workflow "no hace nada", mirar la pestaña Actions antes de
teorizar.**

Diseño completo:
`docs/superpowers/specs/2026-08-09-optimizacion-imagenes-programada-design.md`.

---

## 2026-07-27 — Auditoría Fire TV parte 2: PWA manifest + memoización de subárboles estáticos

### Contexto

Pedido explícito del cliente: "transformar y optimizar el proyecto para
funcionar como pantalla de precios 24/7 en un Fire TV". El pedido traía una
lista larga de siete frentes (anti-freeze, PWA, caching, watchdog, imágenes,
carrusel, kiosk mode).

Antes de tocar código se releyó todo este archivo y `docs/progreso.md`: la
gran mayoría de esos siete frentes **ya estaban resueltos** en sesiones
anteriores (6, 7, 8, 9, 10, 11, 12, 14, 16) — watchdog vía Service Worker,
reload preventivo, eliminación de polling/`router.refresh()`,
`useReducer` para evitar nested setState, pipeline automático de
optimización de imágenes, `HealthIndicator`, `DimOverlay`. Ver las
entradas correspondientes más abajo en este archivo para el detalle de
cada una — no se repite acá.

El delta real de trabajo, tras la auditoría, fue mucho más chico que el
pedido original: dos frentes.

### 1) PWA: manifest + iconos (frente que faltaba por completo)

No existía ningún `manifest.json` ni set de íconos. Agregado:

- **`app/manifest.json`**: convención de archivo de Next 16
  (`app/manifest.(json|webmanifest)`, ver
  `node_modules/next/dist/docs/.../metadata/manifest.md`) — Next lo sirve y
  lo linkea solo, sin tocar `metadata` en `layout.tsx`. `display:
  "fullscreen"` (con fallback automático a `standalone` si el navegador no
  lo soporta) y `orientation: "landscape"`, acorde al layout fijo 16:9.
  `theme_color`/`background_color` tomados de `config/negocio.ts`.
- **`app/icon.png`** (192×192) y **`app/apple-icon.png`** (180×180)**:
  convención de archivo de Next (`app/icon.png`, `app/apple-icon.png`) —
  se auto-detectan y generan los `<link>` correctos en `<head>`, sin código
  adicional.
- **`public/icons/icon-192.png`** y **`public/icons/icon-512.png`**:
  referenciados desde `manifest.json` (el manifest necesita rutas propias,
  no puede apuntar a los archivos de convención de `app/`).
- Todos generados con el mismo pipeline de `sharp` que ya usa
  `scripts/optimize-images.mjs`, redimensionando `public/logo.png`
  (400×400 ya optimizado a 60KB). No se agregó un script nuevo porque el
  logo cambia con frecuencia mucho menor que las imágenes de ofertas — se
  regeneran a mano si el logo cambia. `scripts/optimize-images.mjs` no
  toca `public/icons/` ni `app/icon.png`/`app/apple-icon.png` (solo
  procesa `public/ofertas/*.png` y `public/logo.png`), así que el
  `prebuild` no los pisa.
- **Limitación conocida del ícono de 512**: el logo fuente es 400×400, así
  que `icon-512.png` está **escalado hacia arriba**. Cumple el requisito de
  instalabilidad de PWA (el archivo es 512×512 real) pero pierde algo de
  nitidez. Corregirlo requiere un logo fuente de ≥512px, que hoy no existe
  en el repo — si aparece uno, regenerar los cuatro íconos desde ahí.
- **`app/layout.tsx`**: agregado `export const viewport: Viewport = {
  themeColor: '#E31E24' }` — es el único campo de PWA que sí requiere
  código (Next 14+ lo separó de `metadata` a un export propio, confirmado
  en la doc de `generateViewport`).

**Por qué esto importa para Fire TV / Fully Kiosk Browser concretamente**:
Fully Kiosk Browser puede configurarse para verificar/usar el manifest al
cargar una URL (nombre, ícono, color de tema de la barra de progreso de
carga). Sin manifest, esos campos quedaban en blanco/genéricos.

**Qué NO se hizo**: no se migró a un Service Worker basado en Workbox con
precache completo del app shell. El SW actual (network-first +
watchdog, ver ADR de sesión 6/11) ya cubre el caso real (pantalla ya
andando + wifi cae). Agregar precaching completo es una complejidad nueva
(hashes de build, lista de precache) sin un problema real que resuelva hoy
— se deja señalado, no implementado.

### 2) Memoización de subárboles estáticos con `React.memo`

`Header`, `Footer`, `DimOverlay` y `HealthIndicator` se montan dentro de
`PantallaRotativa`, que re-renderiza en cada tick de la rotación (cada 3-12s,
configurable) vía el `dispatchRotation` del reducer. Ninguno de estos cuatro
componentes cambia su output entre ticks (sus props — cuando las tienen —
son la misma referencia hasta el próximo reload completo), pero sin `memo`
React igual volvía a ejecutar la función y reconciliar el subárbol
(2 SVGs inline en `Footer`) en cada tick, miles de veces a lo largo de una
jornada de 10+ horas.

Se envolvieron los cuatro con `memo()`. Es seguro para `DimOverlay` y
`HealthIndicator` a pesar de que internamente usan `useSyncExternalStore`:
`memo` solo bloquea re-renders disparados por el padre con props iguales,
no bloquea que el propio hook fuerce un re-render cuando cambia el store
externo (reloj para `DimOverlay`, eventos `online`/`offline` para
`HealthIndicator`). Verificado sirviendo la página real contra el Sheets
de datos reales: la pantalla renderiza idéntico a antes.

**Por qué no se tocó `CartelOferta`**: se remonta a propósito en cada
cambio de oferta (`key={oferta.nombre}`) para disparar la animación de
entrada (`pulseScale`). Es un trade-off intencional documentado (sesión 3
en adelante), no un descuido — cambiarlo rompería la animación. Fuera de
alcance de este cambio.

### Por qué no se tocó nada más de la lista del cliente

- **Anti-freeze / cleanup de efectos**: revisados los ~9 `useEffect` con
  timers del proyecto (`PantallaRotativa` ×3, `DimOverlay`, `HealthIndicator`
  vía suscripción, `error.tsx`, `ServiceWorkerRegistrar`) — todos tienen
  cleanup correcto (`clearInterval`/`removeEventListener`/flag `cancelled`).
  No se encontró ningún leak nuevo.
- **Caching de assets estáticos**: `_next/static/*` ya se sirve
  inmutable por Next/Vercel por defecto; las imágenes de `public/ofertas/`
  deliberadamente NO tienen cache largo porque el cliente las reemplaza
  bajo el mismo slug (cache largo mostraría la imagen vieja). Sin cambios.
- **`next/image`**: sigue descartado por costo en la capa gratuita de
  Vercel (decisión de sesión 2, reafirmada en sesión 9/16). No se
  reconsideró sin pedido explícito del cliente.
- **Watchdog**: ya implementado (sesión 11). Pendiente real: validarlo
  contra el navegador Silk de un Fire TV físico — no se puede simular
  desde este entorno (ver sesión 16, mismo pendiente).
- **Carrusel**: ya monta un solo modo (tabla o cartel) por vez, no la
  lista completa — no había desmontaje innecesario que resolver más allá
  de `CartelOferta` (trade-off intencional, ver arriba).
- **Kiosk mode**: ya no usa blur/sombras complejas/filtros; las
  animaciones ya usan `transform`/`opacity` (`pulseScale`, `will-change:
  transform`). Nada que cambiar.

### Validación

`tsc --noEmit` ✓, `npm run lint` ✓, `npm run build` ✓ (incluye el
`prebuild` de optimización de imágenes).

**Verificado contra un build de producción** (`npm start`), no contra
`npm run dev`: `ServiceWorkerRegistrar` está gateado a `NODE_ENV ===
'production'`, así que **en dev el SW no se registra y la PWA no se puede
validar**. Esto se pasó por alto en la primera pasada de esta sesión
(se probó en dev) y se corrigió al re-auditar.

Resultados medidos en producción:

- Service Worker `activated` y **controlando** la página
  (`navigator.serviceWorker.controller` poblado, scope `/`).
- `manifest.json` → 200 con el JSON esperado. `<link rel="icon">` (192×192),
  `<link rel="apple-touch-icon">` (180×180) y `<meta name="theme-color">`
  presentes en `<head>`.
- Criterios de instalabilidad de PWA cumplidos: contexto seguro, manifest
  con `name`/`start_url`/`display`, íconos de 192 y 512, SW con handler
  `fetch`.
- **Prueba de resiliencia end-to-end**: con el servidor de producción
  **apagado**, un reload sirvió la pantalla completa desde el cache del SW
  (header + tabla de precios con datos reales + footer), la rotación siguió
  cambiando de vista, y la consola quedó sin errores.

### Hallazgo medido: el cache arranca casi vacío tras bootear

Al instrumentar el cache del SW apareció un dato que hasta ahora era
teórico. El SW toma control **después** de que el HTML/JS/CSS de la carga
inicial ya se descargaron, así que esos recursos no pasan por su handler
`fetch` en el primer load:

| Momento | Entradas en `caches['micro-landing-v6']` |
|---|---|
| Después del primer load | **1** (solo `/manifest.json`) |
| Después del primer reload | **14** (HTML, chunks JS, CSS, fuente, logo) |

Consecuencia práctica para el local: **durante los primeros ~30 minutos
después de encender la TV, la protección offline es parcial** — si la wifi
se cae en esa ventana, el SW puede no tener el HTML cacheado todavía. El
`RELOAD_INTERVAL_MS` de 30 min cierra la ventana solo, sin intervención.

Es la contracara concreta de la "limitación honesta" que ya documentaba el
ADR de sesión 6 ("el SW se instala después del primer load exitoso") —
ahora está medida en vez de estimada.

**No se cambió nada por esto.** La solución sería precachear el app shell
en el evento `install` del SW, pero eso requiere conocer los hashes de los
chunks de cada build (los genera Turbopack), lo que implica generar la
lista de precache en build time. Es exactamente la complejidad que el ADR
de sesión 6 decidió no asumir. Queda registrado como el siguiente paso
lógico **si** aparece un reporte real de pantalla blanca en los primeros
minutos tras encender la TV.

Adicional del mismo hallazgo: las imágenes de `public/ofertas/` se cachean
**progresivamente**, a medida que la rotación las va mostrando — no todas
de entrada.

---

## 2026-07-03 — Automatizar el pipeline de optimización de imágenes (`prebuild`)

### Problema

El pipeline de compresión de imágenes con `sharp` (ADR 2026-06-19) se
corrió **a mano** la primera vez y quedó documentado el riesgo de que
volviera a pasar si alguien subía una imagen nueva sin pasarla por ahí.
Pasó exactamente eso **dos veces**:

1. `lechon.png` en sesión 9 (1.33 MB sin optimizar).
2. Esta vez, **4 imágenes a la vez**: `rabito-huesito-cuerito.png` (3.2
   MB), `mondongo.png` (2.0 MB), `pechitox2.png` (1.6 MB), `rabo.png`
   (762 KB) — 7.3 MB sin comprimir sobre 12 MB totales en la carpeta.

Se detectó durante una auditoría de rendimiento pedida explícitamente
para verificar estabilidad 24/7 en Fire TV, no por un reporte de freeze
puntual — pero reproduce con precisión la hipótesis de causa raíz más
fuerte que tiene el proyecto sobre los freezes históricos (presión de
memoria/decodificación de imágenes pesadas en hardware débil).

### Decisión

Convertir el pipeline manual en un **paso automático del build**:

- `scripts/optimize-images.mjs`: mismo pipeline de `sharp`
  (`resize({width:1200}).png({compressionLevel:9, effort:10})`) aplicado
  a `public/ofertas/*.png` y `public/logo.png` (400px, alcanza para su
  tamaño en pantalla). Sobreescribe el archivo solo si el resultado es
  más liviano.
- `"prebuild": "npm run optimize:images"` en `package.json` — Vercel
  corre `prebuild` automáticamente antes de `next build` en cada deploy.
- `sharp` pasó a ser **devDependency real** (antes `npm install
  --no-save`, no versionado — cada máquina/CI tenía que reinstalarlo a
  mano y nunca quedaba registrado en `package-lock.json`).
- Umbral de advertencia en 500 KB (el mismo criterio informal que ya se
  usaba en sesión 9): si algo queda por encima tras comprimir, el script
  **advierte pero no falla el build**. Se decidió no bloquear porque una
  imagen real (`costillar.png`, 576 KB) ya estaba en ese estado desde la
  optimización original y `sharp` no la comprime más sin pérdida visible
  — fallar el build por un caso límite pre-existente arriesgaba romper un
  deploy de producción sin aviso previo.

### Por qué esto y no una regla más estricta

- **CI que bloquee hard** (exit code 1 si algo supera el umbral): se
  consideró y se descartó por el motivo de arriba. Si en el futuro se
  quiere ese nivel de estrictez, hay que primero resolver el caso
  `costillar.png` (recortar la imagen en vez de solo comprimir) para que
  el umbral no tenga excepciones conocidas.
- **Rangos protegidos / validación en el Sheets**: no aplica acá, el
  problema es el peso de los archivos de imagen en el repo, no la
  estructura de columnas (ver el ítem de "rangos protegidos" ya pendiente
  en `docs/progreso.md` para ese otro problema).

### Trade-offs

- El `prebuild` corre en cada build, incluso si ninguna imagen cambió
  — recomprime y descarta si ya está optimizada (`sharp` es rápido, no es
  un costo real en el tiempo de deploy).
- Sigue sin haber una defensa que impida commitear una imagen pesada al
  repo en sí — el pipeline la comprime en el próximo build, pero mientras
  tanto el repo tiene el archivo pesado en su historia de git. Aceptable:
  el objetivo es que el Fire TV nunca sirva la versión sin comprimir, no
  mantener el repo liviano.

---

## 2026-07-02 — Badge de aclaración de oferta: separar "condición" de "descripción del producto"

### Problema

El pedido inicial ("agregar columnas a la hoja ofertas", "quiero agregar
una descripción") fue ambiguo durante varias vueltas de la conversación:
no estaba claro si se trataba de la hoja de Ofertas o de Productos, si
las columnas nuevas eran separadores visuales o campos de datos, ni qué
representaba el campo "descripción" hasta que el cliente lo aclaró
explícitamente: **no es una descripción del producto, es una aclaración o
condición de la oferta** (ej. "Solo efectivo", "Válido de lunes a
viernes").

### Decisión

- Campo `Oferta.descripcion: string`, columna opcional en el Sheets
  (alias: `descripcion`, `aclaracion`, `condicion`, `detalle`, `nota`),
  posicionada después de `tamaño` si esa columna existe, o después de
  `estado` si no — mismo patrón tolerante que ya usaba `tamaño`.
- Visualmente: badge azul marino (`var(--c-secundario)`, el mismo color
  que el título) con **borde blanco de 3px**, ubicado debajo del badge
  "SUPER OFERTA", dentro de la franja diagonal. El borde blanco fue
  necesario porque la franja diagonal **ya es del mismo azul marino** —
  sin borde, el badge era invisible contra su propio fondo.
- El texto se corta en líneas explícitas por comas
  (`descripcion.split(',').map(...)`) en vez de depender del word-wrap
  automático del CSS, para que el cliente controle el corte desde el
  Sheets sin depender de cómo se vea el ancho del contenedor.
- Iterado en vivo contra un servidor de desarrollo corriendo con datos
  reales (`/vistaCartel?index=N`), no con mockups — ver el ADR de rutas
  de desarrollo más abajo.

### Alternativas descartadas durante la conversación

- **Ensanchar la franja diagonal roja**: se probó como parte de una
  opción de diseño visual pero el cliente la rechazó explícitamente
  ("no quiero esos cambios") — la franja quedó en su ancho/color
  original (22%, azul marino). Se revirtió dos veces por miscomunicación
  sobre qué elemento se estaba pidiendo cambiar ("el cartel" se usó para
  referirse a distintas piezas visuales en distintos momentos).
- **Companion visual de brainstorming** (mockups en navegador aparte):
  el cliente lo probó y prefirió explícitamente iterar contra su propio
  servidor de desarrollo corriendo, mirando los cambios él mismo y dando
  feedback en texto — no capturas de pantalla ni mockups separados.

### Rutas de desarrollo (`/vistaCartel`, `/vistaLista`)

Para iterar sobre el diseño del cartel/tabla sin esperar el timer de
rotación (`segundosCartel`/`segundosTabla`, hasta 12s cada uno, con
varias tablas antes de llegar a la de interés), se agregaron dos rutas
Server Component (`app/vistaCartel/page.tsx`, `app/vistaLista/page.tsx`)
que reusan `getPantallaData()` y pasan `modoFijo`/`indiceFijo` a
`PantallaRotativa`. Cuando `modoFijo` está definido, los efectos de
reload/rotación/heartbeat no corren — la pantalla queda estática en el
índice pedido. La ruta `/` (cliente final) no pasa esta prop, así que su
comportamiento no cambia un bit.

Alternativa descartada: parámetro de query en la misma ruta `/`
(`?vista=cartel&index=2`). El cliente prefirió rutas con nombre simple
(`/vistaCartel`, `/vistaLista`) en vez de query params.

---

## 2026-06-24 — Escala de tamaño: rango 55%-120% (permitir exceder el wrapper)

### Pedido

Tras ampliar a 1-10 (escala 55%-100%), el cliente pidió que el
máximo llegara a **120%**, manteniendo 1=55% y progresión lineal en
los intermedios. Motivo: algunas imágenes necesitan ser más grandes
que el contenedor para tener impacto visual en el cartel.

### Cambio

Solo se tocó el mapeo en `PantallaRotativa.tsx`
(`TAMANO_OFERTA_A_ESCALA`). Rango pasó de 55-100% a **55-120%**, paso
lineal ~7,22% redondeado a entero:

`1=55%, 2=62%, 3=69%, 4=77%, 5=84%, 6=91%, 7=98%, 8=106%, 9=113%, 10=120%`

El default (nivel 6) pasó de 80% a **91%** como consecuencia del
nuevo rango. En la práctica no afecta porque todas las ofertas del
cliente tienen un valor de tamaño explícito.

### Trade-off importante: imágenes >100%

Los niveles 8-10 hacen que la imagen sea **más grande que su
wrapper** (`.cartelImageWrap`). Con `object-fit: contain` la imagen
mantiene proporción pero ocupa más espacio del previsto, y **puede
solaparse con el título de la oferta o el círculo de precio**.

Es intencional (el cliente lo pidió), pero queda documentado que:
- Esos valores altos hay que usarlos con criterio, solo en imágenes
  cuya composición lo tolere (ej. producto centrado con aire
  alrededor).
- Si en el futuro molesta el solape, la solución sería recortar con
  `overflow: hidden` en `.cartelImageWrap` o reposicionar los
  elementos del cartel. No se hizo ahora porque el cliente quiere
  justamente que la imagen "se desborde".

### Por qué no se tocó el parser

El rango de valores válidos sigue siendo 1-10 (`lib/sheets.ts` sin
cambios funcionales). Solo cambió cómo cada nivel se traduce a
porcentaje, que vive enteramente en el componente. Buena separación:
el "qué valores acepta" (parser) y el "cómo se ve cada valor"
(mapeo visual) están desacoplados.

---

## 2026-06-24 — Ampliar escala de tamaño de oferta de 1-5 a 1-10

### Problema reportado

El cliente reportó que la columna "Tamaño" de las ofertas "no tomaba
los valores" y sospechaba de la ñ. Verificación contra el CSV real
(descargado con las env vars y corrido contra la lógica real de
`findOfertasTableOffsets` / `esHeaderTamano` / `parseTamanoOferta`):

- **La ñ no era el problema.** Las 3 tablas (RES, CERDO, POLLO)
  detectaban "Tamaño" → "tamano" → `tieneTamano=true` correctamente.
  El fix del PR #2 (matching por substring + `quitarAcentos`) ya
  funcionaba bien.
- **El problema real**: el cliente había cargado valores fuera de la
  escala 1-5 — varios `10`, un `7`, un `6`. El parser los descartaba
  (correctamente, según el contrato vigente) y aplicaba el default
  `3`. Para el cliente esto era indistinguible de "no toma el valor".

### Decisión

El cliente eligió **ampliar la escala de 1-5 a 1-10** (en vez de
corregir la planilla a 1-5), porque quería más granularidad y ya
estaba pensando en términos de "10 = lo más grande".

Cambios:
- `lib/sheets.ts`: `TAMANO_OFERTA_MAX` 5 → 10. `TAMANO_OFERTA_DEFAULT`
  3 → 6 (mantiene el neutral en 80%).
- `PantallaRotativa.tsx`: `TAMANO_OFERTA_A_ESCALA` redefinido a 10
  niveles, mapeo lineal 55%→100% con paso de 5%.

### Mapeo elegido

| Valor | % | | Valor | % |
|---|---|---|---|---|
| 1 | 55% | | 6 (default) | 80% |
| 2 | 60% | | 7 | 85% |
| 3 | 65% | | 8 | 90% |
| 4 | 70% | | 9 | 95% |
| 5 | 75% | | 10 | 100% |

- **Rango 55%-100%**: por debajo de 55% la imagen pierde impacto
  visual; 100% es el máximo físico (llena el wrapper sin salirse).
- **Default 6 = 80%**: equivalente al viejo default (3 = 80% en la
  escala 1-5), para que ofertas sin configurar se vean igual que antes.
- **Lineal con paso de 5%**: predecible para el cliente, fácil de
  ajustar.

### Trade-off

Las ofertas que el cliente ya tenía configuradas en la escala vieja
cambian de tamaño con el nuevo mapeo (ej. antes 4=90%, ahora 4=70%).
Aceptable porque el cliente está reconfigurando activamente y los
valores 6/7/10 que ya tenía cargados pasan a ser válidos y a
aplicarse como espera. Se le mostró la tabla de cómo quedan sus
valores actuales antes de cerrar.

### Lección de diagnóstico

"El cliente dice que X no funciona" no siempre es un bug de código.
Acá el código funcionaba perfecto; el problema era input fuera de
rango. La verificación correcta fue **correr la lógica real contra
los datos reales** (descargar el CSV con las env vars), no leer el
código y suponer. Esa técnica ya había servido antes (sesión del
bug de las tablas que no renderizaban — celda vacía entre headers).

---

## 2026-06-24 — Atenuado de pantalla por horario (overlay, no backlight)

### Pedido

El cliente quiere atenuar la pantalla en las horas muertas (ej. la
siesta del mediodía, 13 a 16hs) sin apagarla del todo, con horarios
configurables desde la pestaña CONFIG del Sheets en formato 24hs, y
que vuelva sola al brillo normal al terminar el rango.

### Implementación

`components/DimOverlay.tsx`: un velo negro `position: absolute` sobre
todo el `.screen`, con `opacity` 0.94 durante el rango y 0 fuera de
él, transición suave de 2s. Dos claves nuevas en `ConfigNegocio`:
`atenuarDesde` y `atenuarHasta` (strings `"HH"` o `"HH:MM"`).

- La hora se toma del **reloj del dispositivo** (Stick TV), no del
  servidor. Asume que Android tiene la hora sincronizada por NTP.
- Soporta rangos que cruzan medianoche (`estaEnRango` maneja
  `desde > hasta`).
- Usa `useSyncExternalStore` para suscribirse al paso del tiempo
  (re-evalúa cada 30s) sin disparar el lint `set-state-in-effect`
  de React 19.
- Si falta alguna clave o el formato es inválido, la atenuación
  queda desactivada (fail-safe: ante la duda, no atenúa).

### Aclaración importante sobre "ahorro de energía"

El cliente mencionó el ahorro de energía como motivación. Hay que
ser honesto sobre el alcance real:

- **En TVs LED/LCD** (la gran mayoría, y casi seguro la del local):
  el overlay negro **oscurece la imagen pero NO apaga el backlight**.
  El backlight es una lámpara detrás del panel que consume lo mismo
  esté la imagen blanca o negra. **El ahorro de energía real es
  prácticamente nulo.** Lo que sí se logra: menos luz molesta en
  horas muertas, descanso visual, y potencialmente algo de vida útil
  del panel.
- **En TVs OLED**: cada píxel emite su propia luz, así que negro =
  píxel apagado = ahorro real. Si la TV del local es OLED, sí ahorra.

Para **ahorro de energía real garantizado**, la única vía es cortar
la corriente de la TV (ej. el enchufe inteligente que ya se evaluó
para el tema del freeze, programado para apagar la TV en el rango de
siesta). Pero eso apaga la pantalla del todo, que es justo lo que el
cliente dijo NO querer.

La feature se implementó igual porque tiene valor (menos luz, menos
desgaste, ahorro real si es OLED) y porque era un pedido explícito.
La expectativa de ahorro quedó aclarada con el cliente.

### Por qué una web no puede controlar el backlight

Las APIs del navegador no exponen control del brillo de hardware de
la pantalla. `Screen Brightness API` existe pero es experimental,
solo en algunos contextos (PWA instalada, ciertos Android) y no
disponible en el browser de un Stick TV genérico. El overlay es lo
máximo que se puede hacer desde una web normal.

---

## 2026-05-25 — Server Component + polling cliente sobre `router.refresh()`

### Problema

La página inicial era `'use client'` y cargaba los datos en un
`useEffect` golpeando `/api/productos`, `/api/ofertas` y `/api/config`.
Cada uno de esos handlers, internamente, leía el CSV de Google Sheets.
La cadena era:

```
browser ──fetch──▶ /api/productos ──fetch──▶ Google Sheets CSV
```

Tres saltos para datos que el servidor podía resolver en uno. Además,
existía un componente `AutoRefresh` que llamaba `router.refresh()` cada
5 minutos en paralelo al `setInterval` interno de la página — pero
como la página era cliente, ese `router.refresh()` no aportaba data
nueva. Polling duplicado y sin efecto.

### Decisión

**1. `app/page.tsx` pasa a ser Server Component asíncrono.** Llama
directo a `getListasPrecios()`, `getOfertas()` y `getConfig()` en
paralelo, y pasa los resultados como props al primer render. La cache
de `fetch` de Next (`{ next: { revalidate: 60 } }` dentro de
`lib/sheets.ts`) se encarga del rate-limit hacia Sheets.

**2. La rotación se aísla en `components/PantallaRotativa.tsx`
(Client Component).** Recibe `listas`, `ofertas` y `configRemota` por
props. Mantiene el estado de rotación (`modo`, `cartelIndex`,
`listaIndex`) y dispara `router.refresh()` cada `minutosActualizacion`
para re-renderizar el Server Component con datos frescos (si la cache
del `fetch` ya expiró, vuelve a Sheets).

**3. `AutoRefresh` se elimina.** Su rol queda absorbido por el
intervalo interno de `PantallaRotativa`, esta vez con efecto real
porque arriba hay un Server Component que sí re-fetchea.

### Alternativas descartadas

- **Mantener cliente + `useEffect` fetch.** Es lo que había. Funciona
  pero deja un round-trip extra en cada visita y obliga a duplicar la
  lógica de polling. Descartado.
- **Server Actions con `refresh()` de `next/cache`.** En Next 16,
  `refresh()` (importado de `next/cache`) solo se permite dentro de
  Server Actions y no desde Client Components ni Route Handlers.
  Habría que envolver el tick del intervalo en una server action sin
  argumentos, lo cual agrega ceremonia sin beneficio sobre
  `router.refresh()` que sí funciona desde el cliente y revalida lo
  mismo. Descartado.
- **`revalidatePath('/')` desde un endpoint propio.** Idem: agrega un
  endpoint solo para invalidar cache. `router.refresh()` ya lo hace
  desde el cliente sin endpoint extra.

### Trade-offs

- `router.refresh()` no invalida la cache del `fetch` server-side por
  sí mismo (lo aclara la doc de `useRouter` en Next 16). Sí dispara un
  nuevo render del Server Component, que reusará la cache si todavía
  no expiró. En este caso conviene: el `revalidate: 60` de
  `lib/sheets.ts` actúa como techo de frecuencia hacia Sheets, y
  `minutosActualizacion` (1 min por default) define cada cuánto el
  cliente intenta. La combinación da "datos frescos como mucho cada
  60 s, intentando refrescar la pantalla cada 1 min", sin martillar
  Sheets.
- La página quedó `prerendered as static content` con `Revalidate 1m`
  en el output del build (antes era dinámica por ser cliente). Mejor
  TTFB en cold-start.

### Notas para mantener

- Si el cliente quiere bajar la frecuencia (ej. cada 10 min), basta
  con cambiar `minutosActualizacion` en su pestaña CONFIG de Sheets.
  No requiere redeploy.
- Si en algún momento se necesita forzar invalidación del cache server
  (ej. botón "actualizar ya" desde una UI admin), se puede agregar una
  Server Action que llame a `revalidatePath('/')`. Hoy no hace falta.

---

## 2026-06-23 — Watchdog vía Service Worker (recovery del freeze)

### Problema

Después del deploy de sesión 10 (eliminación de polling + reload horario
+ refactor con useReducer + HealthIndicator), el freeze del Stick TV
**siguió pasando**. Datos críticos del reporte del cliente:

- Freeze ocurrió **más de 1 hora** después de cargar la página → el
  reload preventivo del main thread **no se ejecutó** porque el
  thread ya estaba muerto cuando le tocaba el turno.
- El HealthIndicator estaba en **verde** al momento del freeze
  (foto del cliente) → no es problema de red. El browser pensaba
  que estaba online.
- El control remoto **no respondía** ni siquiera para salir de la
  página → confirmación absoluta de main thread completamente muerto.
- Único recovery actual: power-cycle de la TV.

### Diagnóstico arquitectónico

Hay un techo técnico que descubrimos: **JavaScript corre todo en un
solo thread del browser**. Si ese thread muere (por bug del browser,
acumulación, etc.), nada hecho en JS puede revivirlo. Ni
`setInterval`, ni `setTimeout`, ni `location.reload()`, ni listeners
de eventos. Todos los mecanismos que armamos hasta ahora corrían en
el main thread y eran inútiles una vez que el thread se freezaba.

Las **únicas dos cosas** que pueden actuar cuando el main thread está
muerto son:

1. **El Service Worker**, que corre en otro thread del browser.
2. Algo a nivel sistema operativo (ej. una app kiosko).

El cliente descartó la opción de app kiosko (sesión 6), así que la
única salida puramente código es el SW.

### Decisión

Implementar **watchdog via Service Worker con heartbeats**:

1. **Main thread envía heartbeat al SW cada 20s** vía
   `navigator.serviceWorker.controller.postMessage({ type: 'heartbeat' })`.
2. **SW registra el timestamp** del último heartbeat por cliente
   (`Map<clientId, timestamp>`).
3. **SW dispara `checkDeadClients()`** después de cada heartbeat,
   con un retraso de `HEARTBEAT_TIMEOUT_MS + grace` (60s + 5s) usando
   `event.waitUntil(setTimeout)`. Esto mantiene al SW vivo el tiempo
   suficiente para detectar si los heartbeats subsiguientes paran.
4. **Si un cliente lleva más de 60s sin enviar heartbeat**, el SW
   asume que está freezado y dispara `client.navigate(client.url)`.
   Esto es un reload forzado que el browser ejecuta **a nivel motor,
   sin depender del main thread**. El Stick se recupera solo.

### Por qué esto sí puede funcionar cuando el reload del main thread no

| Mecanismo | Thread donde corre | Funciona con main thread muerto |
|---|---|---|
| `window.location.reload()` | Main thread | ❌ No |
| `window.setTimeout/setInterval` | Main thread | ❌ No |
| Cualquier listener (`online`, etc.) | Main thread | ❌ No |
| `client.navigate()` desde SW | SW (otro thread) | ✅ Sí |
| Push notification → SW | SW | ✅ Sí (pero requiere infra) |

El SW es la única ruta sin infra externa.

### Limitación honesta

El SW también puede ser dormido por el browser cuando está idle. Si:
- El main thread muere → no manda más heartbeats
- El SW estaba durmiéndose en ese momento → puede no despertarse a tiempo

Mitigación: el `waitUntil` con `setTimeout` mantiene al SW vivo por
65 segundos después de cada heartbeat. Mientras el main thread esté
sano, el SW está siempre "fresco". Cuando el main thread muere, el
último heartbeat sigue manteniendo al SW vivo 65s adicionales —
suficiente para detectar la ausencia del próximo heartbeat (que
debería llegar a los 20s) y disparar el navigate antes de que el SW
se duerma.

**No es 100% garantizado** (el browser puede matar al SW antes de
los 65s en algunos casos), pero cubre la gran mayoría de escenarios
reales.

### Reload preventivo bajado a 30 minutos

Adicional: bajamos `RELOAD_INTERVAL_MS` de 60 → 30 min. Reduce la
ventana de exposición al freeze. Como sigue corriendo en el main
thread, no es recovery — pero suma prevención.

### Plan B documentado si esto tampoco alcanza

Si el watchdog SW + reload de 30min no resuelve el freeze, llegamos
al techo de soluciones JS-only. Próximo paso lógico: **Fully Kiosk
Browser en el Stick** (la opción que se descartó en sesión 6). Tiene
a nivel browser:
- "Reload on idle / on no response": detecta freeze del JS sin
  depender de JS para detectarlo.
- "Restart on crash": si el browser entero muere, lo levanta solo.

Es la solución industrial estándar para cartelería digital. Quedan
registradas las razones por las que se descartó originalmente y las
razones por las que se reabriría: si llegamos a ese punto, ya hay
evidencia de que JS-only no es suficiente para este hardware.

### Cómo testear el watchdog (sin esperar a un freeze real)

En Chrome de escritorio:
1. Abrir la página deployada.
2. DevTools → Application → Service Workers: confirmar que `v5` está
   activated and running.
3. Console: ejecutar `while(true){}` para freezear el main thread.
4. Esperar ~65-70 segundos.
5. La página debería reloadearse sola gracias al watchdog del SW.

Si esto funciona en Chrome de escritorio, hay alta probabilidad de
que funcione también en el Stick TV.

---

## 2026-06-23 — Eliminar polling, reload horario y HealthIndicator

### Problema

Después de las sesiones 7-9, el freeze del Stick TV seguía apareciendo
en producción: ~2 veces en 4 horas. Tres datos del reporte que cambian
el diagnóstico:

1. **Freeza también en tablas de texto puro** (sin imágenes). Descarta
   memoria de decodificación de imágenes como causa única.
2. **Sin corte total de red** en el momento del freeze. Descarta los
   bugs de network handling que arreglamos en sesiones 6-8.
3. **Periodicidad de ~2 horas**. Sugiere acumulación gradual de algo
   (memoria, listeners, timers, estado de React) en lugar de un evento
   puntual.

Conclusión: hay un leak o acumulación que el Stick TV (Android TV
genérico, CPU/RAM justas) no puede sostener en sesiones largas.

### Decisión

Sin posibilidad de profilear el Stick remotamente, atacamos el síntoma
con dos mecanismos en capas:

**1. `location.reload()` cada 1 hora**. Si el main thread está vivo,
un reload completo libera toda la memoria/estado/listeners acumulados
y empieza limpio. Si el thread ya está freezado, no se ejecuta — el
reload funciona como **prevención**, no recovery. La interrupción
visual son 1-2 segundos por hora, imperceptible en una vidriera.

**2. Eliminar el polling client-side de `/api/*`**. Antes hacíamos 3
fetches paralelos cada minuto = 4.320 fetches/día. Eso es trabajo
constante para el JS engine del Stick (parseo de respuestas, creación
de Response objects, GC pressure). Ahora los datos vienen **solo
desde el Server Component vía props**, y se refrescan en cada reload
horario. Total: **~25 fetches/día** (12 reloads × 3 endpoints, vía
SSR del Server Component). **Reducción del 99.4%**.

Como efecto secundario, eliminar el polling también elimina cualquier
posible leak nuestro en el `fetchAll` loop, las múltiples llamadas a
`setListas`/`setOfertas`/`setConfigRemota` por minuto, o los closures
de `mounted` que pudieran sobrevivir entre re-renders.

**3. Refactor del rotation state a `useReducer`**. El código anterior
llamaba a `setCartelIndex(0)` y `setModo('cartel')` *dentro* del
updater de `setListaIndex`. Es un anti-patrón de React: las funciones
updater corren durante el cálculo de estado y no son lugar para
disparar más updates. Puede causar dispatches duplicados o estados
inconsistentes acumulativos — exactamente el tipo de cosa que se
agrava con horas de uso. Con `useReducer`, cada tick es un solo
dispatch atómico que calcula el siguiente estado completo
(`modo + listaIndex + cartelIndex`) en una transición pura.

### Sobre el webhook que se descartó

El cliente propuso reducir peticiones a 1-2 por día y usar webhook
para updates inmediatos. La reducción quedó implementada, pero el
webhook se descartó por dos razones técnicas:

- **El Stick TV no es alcanzable desde internet** (sin IP pública,
  detrás de NAT). Un webhook clásico server → client no funciona.
- **Vercel free tier no soporta conexiones long-lived** (WebSocket,
  SSE), que serían las alternativas para empujar datos al cliente.

Para tener push real-time habría que sumar un servicio externo (Pusher,
Ably). No vale la pena para precios de carnicería que cambian poco;
si en algún momento se justifica, queda como camino documentado.

**Mecanismo para updates urgentes hoy**: el operador del local
power-cycla la TV (15 segundos) cuando edita Sheets y quiere ver el
cambio inmediato. Caso contrario, espera hasta el próximo reload
horario.

### HealthIndicator

Pauta del cliente: un indicador visual chico arriba a la derecha que
muestre el estado de la pantalla. Implementado en
`components/HealthIndicator.tsx`:

- 🟢 Verde: `navigator.onLine === true`
- 🔴 Rojo: `navigator.onLine === false`
- ⚪ Gris: durante SSR / antes de hidratar

Usa `useSyncExternalStore` (patrón moderno de React 18+) en vez de
`useState + useEffect`, para evitar el lint `set-state-in-effect` y
porque es el patrón idiomático para suscribirse a estado externo del
browser. Cero polling, cero overhead — solo reacciona a los eventos
`online`/`offline` del browser.

Posición: `absolute` arriba a la derecha del `.screen` (que pasó a
`position: relative` para crear el contexto). Diámetro ~10-14px,
opacidad 0.6. Discreto para el público, visible para el operador.

### Trade-offs

- **Datos pueden tener hasta 1 hora de retraso** entre la edición en
  Sheets y la aparición en pantalla (cota superior dada por
  RELOAD_INTERVAL_MS). Aceptable para el caso de uso.
- **El reload horario no es recovery**: si el main thread ya está
  freezado cuando llega el momento del reload, no se ejecuta.
  Resultado: en el peor caso, el freeze dura hasta el próximo reload
  (1 hora máximo si se reactiva) o hasta el reinicio diario de la
  TV. Si esto no alcanza, la siguiente iteración sería un watchdog
  via Service Worker (capaz de forzar `client.navigate()` desde un
  thread independiente).
- **Sin polling, perdemos los endpoints `/api/*` como vía de
  actualización**. Siguen funcionando (no se borraron), siguen
  documentados en `docs/api.md` — solo no los consumimos desde el
  cliente de la pantalla.

### Hipótesis sobre la causa raíz del freeze

Con tres frentes atacados (memoria de imágenes en sesión 9, polling
y nested setState en sesión 10), si el freeze desaparece no vamos a
saber con certeza cuál era el responsable. Mi sospecha más fuerte:
**la combinación de polling cada 1min + nested setState en el
reducer de rotación**, que cada hora acumulaba cientos de
re-renders y updates fuera de orden hasta que el reconciler de
React quedaba en un estado no recuperable.

Si el freeze persiste, la próxima hipótesis es algo del Service
Worker o del propio browser del Stick TV, que requeriría escalación
a un watchdog SW o eventualmente cambiar de modelo de hardware.

---

## 2026-06-19 — Header "Tamaño" tolerante a anotaciones extra (no era un bug de la ñ)

### Problema reportado

El cliente reportó que la columna "Tamaño" de la pestaña de ofertas
"no soporta la ñ" y por eso no se aplicaba el tamaño de imagen
(quedaba siempre en el default `3`).

### Diagnóstico

Se revisó `findOfertasTableOffsets` en `lib/sheets.ts`. El header se
normalizaba con `.normalize('NFD').replace(COMBINING_DIACRITICS,
'')` antes de comparar — y se confirmó con un test aislado que
**"Tamaño" ya normalizaba correctamente a "tamano"** y matcheaba el
`Set` de headers aceptados. La ñ, en sí misma, **nunca fue el
problema**: `normalize('NFD')` descompone la ñ en `n` + marca de
tilde combinatoria (U+0303), que cae dentro del rango
`COMBINING_DIACRITICS` (U+0300-U+036F) y se elimina igual que un
acento en una vocal.

El problema real, reproducido con casos de prueba: la comparación
exigía **igualdad exacta** contra un `Set` de 6 frases fijas
(`'tamano'`, `'tamano imagen'`, `'escala'`, etc.). Si el cliente
agregaba **cualquier anotación extra** al header — algo muy típico
en un usuario no técnico que quiere dejarse una nota, ej. `"Tamaño
(1-5)"` o `"Tamaño:"` — la igualdad exacta fallaba aunque la ñ se
normalizara perfectamente bien. Esto es indistinguible para el
cliente de "no soporta la ñ": en ambos casos la oferta cae al
tamaño default y parece que la columna no se lee.

### Decisión

**Dos cambios en `lib/sheets.ts`:**

1. **Matching por palabra clave en vez de igualdad exacta** para la
   5ta columna. `esHeaderTamano()` ahora chequea si el header
   normalizado **contiene** `'tamano'`, `'escala'` o `'size'`, en
   vez de exigir que sea exactamente igual a una de 6 frases. Cubre
   `"Tamaño (1-5)"`, `"Tamaño:"`, `"Escala de imagen aprox"`, etc.,
   sin falsos positivos posibles (ninguna de las otras columnas
   obligatorias — `titulo`, `precio`, `slug imagen`, `estado` —
   contiene esas palabras).
2. **Normalización sin acentos extendida a las 4 columnas
   obligatorias** (`Título`, `Precio`, `Slug Imagen`, `Estado`).
   Antes solo la 5ta columna (opcional) se normalizaba; las 4
   obligatorias se comparaban con `.trim().toLowerCase()` puro. Si
   el cliente escribía `"Título"` con tilde (ortografía correcta en
   español), la tabla de ofertas **completa** no se detectaba. Ahora
   usan el mismo helper `quitarAcentos()`.
3. **Refactor**: `quitarAcentos()` se extrajo como helper compartido
   (antes la cadena `.normalize('NFD').replace(COMBINING_DIACRITICS,
   '')` estaba duplicada en `findOfertasTableOffsets` y
   `normalizarClave`). Mismo comportamiento, una sola fuente de
   verdad.

### Validación

Casos de prueba ejecutados contra la lógica real (ver commit): "Tamaño",
"Título" con tilde, "Tamaño (1-5)", "Tamaño:", "Escala Imagen", header
sin 5ta columna, y una 5ta columna ajena (`"Estado Otra Tabla"`, para
confirmar que no matchea por error). Los 7 casos dieron el resultado
esperado. `tsc --noEmit`, `npm run lint` y `next build` sin errores.

### Trade-offs

- El matching por substring es deliberadamente permisivo. Si en el
  futuro aparece una columna real cuyo nombre contenga
  casualmente "tamano", "escala" o "size" como palabra dentro de un
  texto más largo no relacionado, podría matchear por error. Dado
  que es la 5ta columna de un bloque ya delimitado por las 4
  columnas obligatorias inmediatamente a la izquierda, el riesgo
  práctico es bajo.
- No se pudo probar contra el Sheets real del cliente (sin acceso a
  la URL/credenciales desde este entorno). La validación es por
  lógica + casos sintéticos que reproducen el patrón reportado.

---

## 2026-06-19 — Optimizar peso de imágenes de ofertas (sospecha de freeze por memoria/decodificación)

> **Nota de procedencia (restaurado el 23/06/2026)**: este ADR lo escribió
> originalmente una sesión Claude paralela el 19/06 y se mergeó a `master`
> remoto vía PR #1. Un `git pull` local posterior generó un merge
> mal-resuelto que revirtió tanto este texto como las imágenes
> optimizadas. Lo restauré en sesión 9 (23/06) junto con las imágenes
> y dejé este aviso para que quede trazabilidad.

### Problema

El cliente reportó nuevamente que el Stick TV "se tilda en una
oferta". A diferencia de los freezes de las sesiones 6-8:

- La wifi del local **no tuvo un corte total**, a lo sumo
  intermitencias o señal débil.
- **No es siempre la misma oferta** la que queda congelada — varía.

Ambos datos descartan el mecanismo ya resuelto (RSC fetch +
`router.refresh()` rompiendo el reconciler de React ante
`NetworkError`, sesiones 6-8): si fuera ese bug, el patrón sería
"se cae cuando se corta la red", no "varía cuál oferta".

### Diagnóstico

Revisando `public/ofertas/*.png`: 17 imágenes, varias de **1.5 a
3 MB** sin comprimir (1536×1024, pinta de exports de IA sin
optimizar — bordes/fondo difuso típico). Algunas se agregaron en
sesiones recientes junto con la baja de `segundosCartel` a 3
segundos (commit `6b71805`).

Hipótesis: el Stick TV (Android TV genérico, CPU/GPU muy débil)
decodifica una imagen pesada nueva cada 3 segundos, indefinidamente,
sin pausa entre ofertas. Esto es un patrón conocido de agotamiento
de memoria/GPU en hardware débil — el navegador no libera memoria de
decodificación lo bastante rápido y eventualmente el main thread (o
el compositor) se traba. Como la presión es acumulada (no depende
de una imagen específica), el punto exacto donde se traba **varía**
según qué tan rápido el dispositivo recicló memoria esa vuelta —
coincide con el síntoma reportado.

No se pudo reproducir el freeze localmente (depende del hardware
real del Stick), así que esto es la hipótesis más fuerte disponible,
no una causa confirmada con repro.

### Decisión

**Recomprimir y redimensionar las imágenes de `public/ofertas/`**
con `sharp` (instalado temporalmente con `npm install --no-save
sharp`, no quedó como dependencia del proyecto):

```js
await sharp(input)
  .resize({ width: 1200, withoutEnlargement: true })
  .png({ compressionLevel: 9, effort: 10 })
  .toBuffer()
```

- `width: 1200` con `withoutEnlargement`: el wrapper del cartel
  (`.cartelImageWrap`) ocupa como máximo ~72% del ancho de una
  pantalla 16:9, así que 1200px de lado mayor cubre output 1080p sin
  pérdida perceptible. Las imágenes ya menores a 1200px (ej.
  `patamuslo.png`) no se agrandan.
- `compressionLevel: 9, effort: 10`: máxima compresión PNG sin
  pérdida. Sharp eligió automáticamente PNG indexado (8-bit
  colormap) en la mayoría de los casos porque el rango de colores
  real de estas fotos (fondo difuso + producto) lo permite sin
  pérdida visible.
- **Mismo formato y path** (`/ofertas/{slug}.png`) — cero cambios de
  código, cero riesgo de romper el contrato con el Sheets del
  cliente.

**Resultado original (19/06)**: 33.3 MB → 4.4 MB total (-87 %).
Verificación visual pixel a pixel de `costillar.png` y `lomo.png`
(antes vs. después): sin artefactos ni banding detectable.

**Resultado tras la restauración (23/06)**: incluyendo `lechon.png`
(agregado el 20/06 sin pasar por el pipeline original), 4.08 MB
total en 19 archivos.

### Alternativas descartadas

- **Migrar a `next/image`.** Ya descartado en sesión 2 por costo en
  la capa gratuita de Vercel — sigue aplicando, este problema no
  cambia esa decisión.
- **Convertir a WebP/AVIF.** Más liviano todavía, pero cambia la
  extensión del archivo y rompe el contrato `/ofertas/{slug}.png`
  que ya usan `CartelOferta` y el cliente al subir imágenes. Si la
  optimización de PNG no alcanza, es la siguiente opción a evaluar
  (requiere tocar `CartelOferta` para probar `.webp` con fallback a
  `.png`).
- **Bajar `segundosCartel` de vuelta.** Reduciría la frecuencia de
  decodificación, pero es un cambio de UX (rotación más lenta) que
  el cliente eligió a propósito. Se prueba primero la optimización
  de imágenes, que no tiene trade-off de UX, antes de tocar timing.

### Trade-offs

- **No hay forma de confirmar el fix sin el Stick real en el
  local.** Si el freeze vuelve a pasar después de este deploy, el
  patrón "varía cuál oferta" + sin corte de red sigue siendo
  consistente con presión de memoria, pero también podría ser otra
  causa (ej. acumulación de listeners, memory leak en el propio
  `useEffect` de polling). Revisar primero si el problema persiste
  con la misma frecuencia o se redujo notablemente antes de invertir
  en la siguiente hipótesis.
- **Imágenes nuevas que suba el cliente a futuro no pasan por este
  pipeline de optimización automáticamente.** Si el cliente sube un
  PNG de varios MB directo a `public/ofertas/`, el problema puede
  reaparecer. **Pasó exactamente eso entre el 19/06 y el 23/06**:
  se agregó `lechon.png` (1.33 MB) sin optimizar. Documentar en el
  onboarding del cliente: pre-optimizar imágenes antes de subir
  (ya existía esta recomendación para el logo, sesión "Mantener
  `<img>` en vez de `next/image`" — ahora aplica con más fuerza a
  las ofertas).

### Cómo se detecta este bug en el futuro

Si vuelve "se tilda en una oferta" sin corte de red y sin oferta
fija: sospechar memoria/decodificación antes que red. Primer chequeo:
`ls -la public/ofertas/` — si alguna imagen pesa más de ~500 KB,
recomprimir con el mismo script de esta sesión antes de seguir
investigando.

---

## 2026-06-18 — Sacar `router.refresh()` y pasar a fetch + useState

### Problema

Después del deploy del SW v2 (mismo día), el cliente reportó que el
bug de freeze del Stick TV **seguía pasando**:

- La rotación volvía a quedar congelada en una vista del ciclo (esta
  vez una tabla de precios, antes una oferta).
- El control remoto seguía sin responder.
- Confirmado por el cliente: la TV se apaga al fin de la jornada y
  se enciende al día siguiente, así que la página se recarga limpia
  cada mañana. **No era un problema de SW viejo cacheado** — el v2
  estaba activo y aún así el bug ocurría.

### Diagnóstico ampliado

El SW v2 ya no servía HTML como fallback para RSC fetches (que era
mi hipótesis inicial). Aún así el freeze volvió. Conclusión: el
problema no estaba solo en cómo el SW manejaba el fallback, sino
en cómo Next/React reaccionaban internamente cuando una RSC fetch
fallaba con `NetworkError`.

`router.refresh()` es una caja negra: no devuelve promesa, no se
puede catchear, y el manejo de errores del fetch interno depende
de la versión de Next. En este caso específico, parece que algún
estado en el reconciler de React quedaba inconsistente cuando
la RSC fetch fallaba con la red caída, **bloqueando el main
thread del browser**.

### Decisión

**Eliminar `router.refresh()` del flujo y reemplazarlo por
`fetch + useState` con los endpoints `/api/*` que ya existen**.

Cambios concretos en `PantallaRotativa.tsx`:

1. Datos pasan a estado local: `useState(listasIniciales)`,
   `useState(ofertasIniciales)`, `useState(configRemotaInicial)`.
   El Server Component sigue pasando los datos iniciales por
   props (primer paint instantáneo desde el SSR).
2. Un `useEffect` único maneja:
   - Polling cada `minutosActualizacion` minutos.
   - Listener `online` para refrescar al volver la red.
3. La función `fetchAll`:
   - Skip si `navigator.onLine === false`.
   - `Promise.all` a `/api/productos`, `/api/ofertas`,
     `/api/config` con `.catch(() => null)` por endpoint.
   - Validación defensiva del shape antes de aplicar
     (`Array.isArray`, `typeof === 'object'`).
   - `try/catch` global que silencia cualquier error de
     parseo. **Nunca actualiza estado si algo falló.**
4. Removidos `useRouter` y `startTransition`.

### Por qué esto resuelve el bug

| Aspecto | Con `router.refresh()` | Con `fetch + useState` |
|---|---|---|
| Manejo de errores | Caja negra de Next | Try/catch explícito |
| Si la red falla | Next decide qué hacer | No actualizamos estado, fin |
| Si la respuesta viene mal | Puede romper React | Validamos antes |
| Impacto en main thread | Posible bloqueo | Cero |
| Datos viejos en pantalla | Sí (sin saber por qué) | Sí (por diseño explícito) |
| Recovery cuando vuelve la red | Implícito | Próximo tick o evento `online` |

El cambio clave: **el fetch normal devuelve una Promise que podemos
catchear**. `router.refresh()` no. Esa diferencia es la que nos
permite garantizar que un error de red NUNCA toque los internals
de Next.

### Trade-offs

- **Doble fetch en cada poll** (cliente al server, server al
  Sheets). Antes era uno solo: el RSC fetch hacía que el server
  re-renderizara y el server llamaba a Sheets. Ahora el cliente
  llama a `/api/*` y cada handler llama a `lib/sheets.ts`. Pero
  los handlers reusan la cache `fetch({ next: { revalidate: 60 } })`
  de `lib/sheets.ts`, así que la llamada real a Sheets sigue
  siendo cada 60s máximo.
- **La pantalla nunca re-renderiza el Server Component después
  del primer load.** Si en algún momento queremos cambios de
  layout/estructura via Server Component, hay que volver a meter
  router.refresh (con su riesgo). Para este proyecto no aplica:
  el layout es fijo, solo los datos cambian.
- **El `revalidate: 60` del page.tsx queda academicamente
  configurado**. Sigue aplicando para visitas frescas (cuando
  el Stick se enciende a la mañana), no para la app corriendo.

### SW bumpeado a v3

Cambio de comportamiento en cliente → bump de cache version. Eso
garantiza que la próxima vez que el Stick boote, descargue el
HTML/JS nuevo (sin `router.refresh()`) en vez de servir el
cacheado v2.

### Cómo verificar que el bug se fue

Después del deploy + reload del Stick:

1. Dejar la pantalla andando con la rotación normal.
2. Apagar el router 30-60 segundos.
3. **Resultado esperado**:
   - Pantalla blanca: NO (SW sirve cache).
   - Rotación: SIGUE funcionando con los datos en memoria.
   - Control remoto: RESPONDE normalmente.
4. Prender el router.
5. En el próximo tick del intervalo (o inmediatamente por el
   `online` listener), `fetchAll` se ejecuta, trae datos
   frescos, los aplica.

---

## 2026-06-18 — Service Worker v2: distinguir RSC requests para no freezar el browser

### Problema descubierto en producción

Al día siguiente del deploy del SW v1 (sesión 6), el cliente reportó un
nuevo comportamiento en el Stick TV cuando la wifi del local se cayó:

- ✅ Ya **no** se mostraba la pantalla blanca de Chrome
  (`ERR_INTERNET_DISCONNECTED`). El SW estaba haciendo su trabajo
  principal.
- ❌ Pero la rotación entre tabla de precios y carteles de oferta
  **se congelaba en una sola muestra del ciclo**.
- ❌ Y el control remoto del Stick TV **dejaba de responder**: no
  pasaba al cursor de la app, ni al botón "atrás". El browser
  quedaba completamente bloqueado.

### Diagnóstico

El SW v1 interceptaba **todos** los GET same-origin con la misma
estrategia: network-first, fallback a cache, último recurso = HTML
de `/`.

Eso era OK para navegaciones HTML reales, pero Next.js dispara
también **RSC requests** (router.refresh() y navegación
client-side). Los RSC requests:

- Llegan con `?_rsc=...` en la URL.
- O traen header `RSC: 1` / `Next-Router-State-Tree`.
- Esperan un **payload binario serializado** (`text/x-component`),
  NO HTML.

Cuando la wifi cayó:

1. El timer de `router.refresh()` disparó un RSC fetch.
2. Network falló (no hay wifi).
3. SW v1 no encontró un RSC cacheado específico para esa URL.
4. SW v1 cayó al "último recurso": devolvió el HTML de `/`.
5. El cliente Next recibió HTML donde esperaba un payload RSC.
6. El parser de React intentó deserializar HTML como RSC →
   estado inconsistente.
7. El main thread del browser quedó bloqueado intentando
   "recuperarse" / loopeando.
8. El `setInterval` de rotación seguía tickeando, pero
   `setState` no causaba re-render (React stuck) → rotación
   congelada visualmente.
9. Los eventos de input del control remoto se encolan en el main
   thread y nunca se procesan → botones no responden.

El usuario tuvo que reiniciar el Stick físicamente.

### Decisión

**SW v2** distingue RSC requests de navegaciones HTML, y aplica
estrategias separadas:

```js
function esRscRequest(req, url) {
  if (url.searchParams.has('_rsc')) return true
  if (req.headers.get('RSC')) return true
  if (req.headers.get('Next-Router-State-Tree')) return true
  return false
}
```

- **Navegación HTML normal**: red → cache propio → `/` cacheado
  como último recurso (igual que v1).
- **RSC request**: red → cache propio. Si no hay cache → **dejar
  fallar**. NUNCA servir HTML como fallback.

La consecuencia: cuando la wifi cae, los `router.refresh()`
periódicos fallan limpio. Next maneja ese error internamente
(simplemente no actualiza la data, mantiene la última versión que
tenía en memoria). El main thread no se bloquea. La rotación sigue
funcionando con los datos cacheados en estado de React.

### Defensa extra en el cliente

Para reducir aún más la chance de error, agregamos un guard antes
de disparar `router.refresh()`:

```ts
if (typeof navigator !== 'undefined' && navigator.onLine === false) return
```

Si el browser sabe que está offline, no disparamos el refresh. Si
sabemos que viene un fallo, mejor no intentarlo. El listener
`window.online` (de la sesión 6) se encarga del refresh apenas
vuelve la red.

`navigator.onLine` es notoriamente poco confiable cuando dice
`true` (puede haber wifi pero sin internet), pero cuando dice
`false` es de fiar — el browser detectó pérdida total de
conectividad de red.

### Versionado del cache

Bumpeamos `CACHE_VERSION` de `'micro-landing-v1'` a
`'micro-landing-v2'`. El `activate` del SW v2 borra todas las
caches que no coincidan con `v2`, eliminando cualquier RSC mal
cacheado del v1 que pudiera tener mezcla de HTML.

### Trade-offs

- Cuando la wifi cae, los datos quedan en el estado que estaban en
  el último refresh exitoso. Si pasaron varias horas sin red, los
  precios podrían ser viejos. Aceptable — la alternativa (browser
  congelado, requerir reinicio físico del Stick) es claramente peor.
- Si Next.js cambia el formato de los headers/query params que
  usan los RSC requests en una versión futura, `esRscRequest`
  podría dejar de detectarlos. Mitigación: chequear esos
  identificadores cuando se haga `next` upgrade major.

### Cómo se detecta este bug en el futuro

Si vuelve a pasar (rotación congelada + inputs muertos), el patrón
es casi siempre el mismo: **algún fetch está devolviendo contenido
del tipo equivocado al cliente Next**. Revisar el SW y agregar
más checks de tipo de request si aparecen nuevos endpoints.

---

## 2026-05-25 — Service Worker para resistir caídas de wifi en el Stick TV

### Problema

En producción, la pantalla del local (Stick TV con Android TV genérico)
quedaba mostrando la página de error del navegador Chrome:

```
Página web no disponible
No ha sido posible cargar la página web https://precios-el-ancla.vercel.app/ porque:
net::ERR_INTERNET_DISCONNECTED
```

Cuando la wifi del local se cae (señal inestable común en
comercios), el navegador descartaba nuestra app y mostraba su propio
error. JavaScript no podía recuperarse porque ya no estaba corriendo
— alguien físicamente tenía que agarrar el control remoto y recargar.

### Decisión

Implementar un **Service Worker** que intercepta todos los fetches
same-origin y los cachea, con estrategia **network-first con fallback
a cache**:

- **Online**: pasa el request a la red, cachea la respuesta, devuelve
  al cliente. Comportamiento idéntico al actual.
- **Offline / red caída**: el `fetch` tira, el SW devuelve la copia
  cacheada. El navegador ve un response 200 OK y nunca muestra
  ERR_INTERNET_DISCONNECTED.
- **Último recurso** para navegaciones (`req.mode === 'navigate'`):
  si el path específico no está cacheado, devolvemos la home cacheada
  para que al menos algo se renderice.

Combinado con dos defensas complementarias:

1. **Listener `online` en `PantallaRotativa`**: cuando el navegador
   detecta que volvió la red sin que la app haya muerto, fuerza un
   `router.refresh()` inmediato para no esperar al próximo tick.
2. **Auto-retry en `error.tsx`** cada 10s: si caemos al boundary
   nuestro (no al del browser), se recupera solo sin operador.

### Alternativa descartada

- **Instalar un navegador kiosko (Fully Kiosk Browser) en el Stick
  TV.** Es la solución estándar de la industria para cartelería
  digital y resuelve también el caso de cold-start con red caída.
  El cliente la descartó: no quiere mantener una app extra en el
  Stick, prefiere que el problema viva dentro del código del
  proyecto.

### Limitación honesta

El Service Worker se instala **después** del primer load exitoso.
Esto significa:

- **Caso resuelto**: pantalla ya estaba andando + wifi se cae → SW
  sirve cache → no se ve pantalla blanca. **Es el caso real
  reportado.**
- **Caso NO resuelto**: Stick TV se enciende desde cero con la wifi
  caída → no hay SW instalado todavía → Chrome muestra error. Si
  esto se vuelve problema, la solución es la app kiosko (ya
  descartada) o una solución a nivel del Stick (router con UPS,
  cron de reboot, etc.).

### Estrategia de cache: network-first vs cache-first

Elegimos **network-first** para TODO (incluyendo assets estáticos
de `_next/static/*`). Pros y contras:

- **Pros**: garantiza que online siempre vemos data fresca. Si el
  cliente subió un precio nuevo, lo vemos en el próximo
  `router.refresh()`, no en el siguiente boot.
- **Contras**: cada request paga el round-trip a la red incluso si
  está cacheado. Para assets hasheados de Next esto es un poco
  redundante (los hashes ya garantizan inmutabilidad), pero la
  pérdida es marginal en una pantalla 16:9 que carga 1 sola vez por
  boot y después solo refresca data via RSC.
- **Por qué no cache-first para `/_next/static/*`**: agregaría
  complejidad al SW (path matching, dos estrategias) sin beneficio
  real para este caso de uso. La simplicidad gana.

### Riesgo: SW pegajoso con código bugueado

Service Workers son notoriamente difíciles de "desinstalar" en
producción. Si shipeo un SW bugueado, queda atascado en el Stick
TV indefinidamente hasta que alguien limpie cache manualmente.

**Mitigaciones aplicadas:**

1. **Versionado del cache** (`CACHE_VERSION = 'micro-landing-v1'`).
   Cada bump invalida todas las caches viejas en el `activate`.
2. **`skipWaiting()` + `clients.claim()`** en `install`/`activate`:
   cuando un SW nuevo se descarga, toma control inmediatamente sin
   esperar a que se cierren tabs (en el Stick no hay multiples
   tabs).
3. **Headers en `next.config.ts`**: `/sw.js` se sirve con
   `Cache-Control: public, max-age=0, must-revalidate` para que el
   navegador revalide el SW en cada navegación. Sin esto, Vercel
   podría cachear `/sw.js` con TTL largo y el SW viejo seguiría
   vigente días/semanas.
4. **Registro solo en producción**: en dev (`NODE_ENV !==
   'production'`) el SW no se registra. Evita pesadillas de cache
   stale durante desarrollo.

### Kill switch de emergencia

Si en algún momento el SW genera problemas serios y necesitamos
desactivarlo en producción rápido, el camino es:

1. Reemplazar `public/sw.js` por un script que se auto-desinstala:

```js
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', async (event) => {
  const keys = await caches.keys()
  await Promise.all(keys.map((k) => caches.delete(k)))
  const clients = await self.clients.matchAll()
  clients.forEach((c) => c.navigate(c.url))
  await self.registration.unregister()
})
```

2. Deploy a Vercel.
3. La próxima vez que el Stick recargue, este SW reemplaza al
   anterior, limpia todas las caches, se desregistra y recarga la
   página. Después de eso, la app vuelve al estado pre-SW.

Documentado por si llega ese momento — no se aplica todavía.

---

## 2026-05-25 — Tamaño de imagen por-oferta: escala discreta 1-5 vía Sheets

### Problema

El layout del cartel está pensado para imágenes con proporción
aproximadamente cuadrada o ligeramente apaisada. Algunas imágenes
(carnes con cortes muy alargados, productos altos, packs envueltos
en bolsas) tienen proporciones distintas y se ven mal con el 80% de
tamaño que aplica a todas. El cliente necesitaba poder **ajustar
el tamaño por oferta sin tocar el código**.

### Decisión

Agregar una **columna opcional** al bloque de ofertas del Sheets,
con un valor entero entre **1 y 5**, mapeado a porcentajes del
wrapper de la imagen:

| Valor | Porcentaje | Uso típico |
|---|---|---|
| `1` | 60 % | Imagen que se ve demasiado grande |
| `2` | 70 % | Levemente más chica |
| `3` (default) | 80 % | Comportamiento previo a la feature |
| `4` | 90 % | Levemente más grande |
| `5` | 100 % | Imagen muy chica que necesita llenar el wrapper |

**Backwards compatible:** si la columna no existe o el valor es
inválido (no entero, fuera de rango, vacío), se aplica `3` y la
oferta se ve igual que antes de la feature.

**Headers aceptados** para la 5ta columna (normalizados sin acentos):
`tamano`, `tamano imagen`, `tamano de imagen`, `escala`, `escala
imagen`, `size`.

### Por qué escala discreta y no porcentaje libre

- **Audiencia es no técnica.** El dueño del local edita Sheets a
  mano; pedirle valores como `87%` o `1.2` agrega fricción. `1 a 5`
  es inmediato.
- **Cubre los casos reales.** El layout es fijo (16:9 del display)
  y el wrapper está en una posición determinada. Hay un rango útil
  estrecho — más allá de 100 % la imagen se sale del cartel; debajo
  de 60 % se pierde el impacto visual. Cinco pasos son suficientes.
- **Limita el espacio de pruebas.** Si en el futuro alguien ve que
  un valor no funciona bien, hay solo cinco mapeos a revisar en
  un único lugar (`TAMANO_OFERTA_A_ESCALA` en
  `components/PantallaRotativa.tsx`).

### Por qué CSS variable inline y no clase

La escala se aplica como `style={{ '--cartel-image-scale': '90%' }}`
sobre el `<img>`, y `.cartelImage` consume `var(--cartel-image-scale,
80%)`. Esto es consistente con la decisión previa sobre **CSS
variables inyectadas en `.screen`** (ver ADR del 25/05/2026):
el JSX solo emite variables, el layout entero vive en CSS.

Alternativa descartada: tener cinco clases `.cartelImage1` …
`.cartelImage5` y elegir cuál aplicar. Más bullets en el CSS, sin
ganancia.

### Trade-offs

- Si el cliente carga `7` (fuera de rango), la oferta cae a `3`
  silenciosamente. No se loguea. Si en el futuro queremos detectarlo
  podemos sumar un `console.warn` en dev como ya hacemos con el slug
  (ver ADR "Re-slugify de oferta.imagen con warning en dev").
- El parser está acotado al rango 1-5. Si más adelante se necesita
  un valor intermedio (75 %, 85 %), hay que decidir si granular más
  el mapeo (1-10) o cambiar a porcentaje libre. Ambas opciones tocan
  solo dos lugares: el parser (`lib/sheets.ts`) y el mapeo
  (`PantallaRotativa.tsx`).

### Instrucciones para el cliente

En la pestaña de ofertas del Google Sheets, agregar una **5ta
columna** después de `ESTADO` con cualquiera de estos nombres:
`tamaño`, `escala`, `size`. Llenar con un número de 1 a 5 solo
para las ofertas que necesitan ajuste — las demás pueden quedar en
blanco y se renderizan al tamaño normal.

---

## 2026-05-25 — Mapper tipado en `getConfig` (parsers por clave con `satisfies`)

### Problema

`getConfig` en `lib/sheets.ts` usaba dos estructuras paralelas para
parsear el CSV de configuración:

1. `CONFIG_KEYS_NUMERICOS: Set<string>` — qué claves son números.
2. `CONFIG_ALIASES: Record<string, keyof ConfigNegocio>` — qué alias
   mapean a qué clave canónica.

Y el loop asignaba con casts:

```ts
if (CONFIG_KEYS_NUMERICOS.has(clave)) {
  ;(config[clave] as number) = num
} else {
  ;(config[clave] as string) = valor
}
```

Los `as number` / `as string` desactivaban el chequeo de TypeScript.
Si mañana alguien agregaba una clave booleana a `ConfigNegocio` (ej.
`modoMantenimiento?: boolean`), TS no avisaba que faltaba el parser:
la clave quedaba ignorada silenciosamente, o peor, se le asignaba el
string crudo del CSV.

### Decisión

Reemplazar el `Set` + casts por un **mapper tipado por clave** validado
con `satisfies`:

```ts
type ConfigParser<K extends keyof ConfigNegocio> = (raw: string) => ConfigNegocio[K] | undefined

const parseNum = (raw: string): number | undefined => {
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}
const parseStr = (raw: string): string | undefined => (raw === '' ? undefined : raw)

const CONFIG_PARSERS = {
  segundosCartel: parseNum,
  segundosTabla: parseNum,
  minutosActualizacion: parseNum,
  horarios: parseStr,
  whatsapp: parseStr,
  instagram: parseStr,
} satisfies { [K in keyof Required<ConfigNegocio>]: ConfigParser<K> }
```

Y un helper genérico `asignarConfig<K>(...)` que aplica el parser
correcto y asigna con el tipo preservado.

### Por qué `satisfies` y no anotación de tipo

- Con `: Record<keyof ConfigNegocio, ConfigParser<keyof ConfigNegocio>>`
  perderíamos el estrechamiento por clave: TS asumiría que cualquier
  parser puede recibir cualquier clave, y la asignación
  `config[clave] = parser(valor)` requeriría casts de vuelta.
- Con `satisfies`, TS conserva el tipo literal por clave (TS sabe que
  `CONFIG_PARSERS.segundosCartel` devuelve `number | undefined`,
  no `number | string | undefined`).

### Validación de que funciona

Antes de cerrar la sesión, probé agregar `modoMantenimiento?: boolean`
a `ConfigNegocio` y reverificar:

```
lib/sheets.ts(241,3): error TS1360: Type '{ ... }' does not satisfy
the expected type '{ ..., modoMantenimiento: ConfigParser<...>; }'.
Property 'modoMantenimiento' is missing.
```

Build rompe en compilación. Exactamente lo que queríamos. Revertí el
cambio en `types/index.ts` después de confirmar.

### Trade-offs

- El cast interno en `asignarConfig` (`parser as ConfigParser<K>`) es
  necesario porque TS no puede estrechar el genérico `K` en runtime.
  Es seguro porque el `satisfies` en `CONFIG_PARSERS` ya validó que
  cada clave tiene su parser del tipo correcto.
- `parseStr` ahora retorna `undefined` para strings vacíos (antes
  asignaba el string crudo). Mejora: claves vacías ya no contaminan
  el objeto config. Mismo efecto que el `if (!valor) continue` que ya
  existía afuera, redundancia defensiva.

---

## 2026-05-25 — Re-slugify de `oferta.imagen` con warning en dev

### Problema

`CartelOferta` re-slugificaba el campo `oferta.imagen` antes de
construir el path al PNG:

```ts
const slug = oferta.imagen.toLowerCase().trim().replace(/\s+/g, '-')
```

Pero la columna del CSV ya se llama **"slug imagen"** — el contrato
con el cliente es cargar un slug, no un nombre con espacios. El
re-slugify era defensivo: si el cliente cargaba `"Asado Especial"`,
lo convertía a `"asado-especial"` y la pantalla seguía funcionando.

El problema era que **el cliente nunca se enteraba** de que estaba
cargando mal. Y si en algún momento queremos cambiar el uso del campo
(ej. usar el string completo como descripción, o como URL), el
silencio juega en contra.

### Decisión

**Mantener el re-slugify como red de seguridad** + **loguear en
desarrollo** cuando el original difiere del slugificado:

```ts
if (process.env.NODE_ENV !== 'production' && slug !== oferta.imagen) {
  console.warn(
    `[ofertas] "${oferta.imagen}" se re-slugify como "${slug}". ` +
      `Cargar el slug correcto en la planilla (columna "slug imagen").`,
  )
}
```

Tres comportamientos posibles según el contexto:

| Contexto | Comportamiento |
|---|---|
| Cliente carga slug correcto | Sin warning, todo igual |
| Cliente carga mal en producción | Pantalla funciona, sin warning visible |
| Desarrollador prueba localmente | Warning en consola al detectar el patrón |

### Alternativas descartadas

- **Opción A — Confiar en el contrato.** Usar `oferta.imagen` tal
  cual, sin slugificar. Si el cliente carga mal, no se ve la imagen
  (cae al `onError`). Más simple, pero hostil al cliente real que
  carga la planilla a mano.
- **Opción C — Validar en `lib/sheets.ts`** y filtrar las ofertas
  con slug inválido. Más estricto: la oferta no aparecería hasta
  cargarla bien. Descartado porque "no se ve la oferta" es peor que
  "se ve la oferta pero el nombre del archivo no es perfecto".

### Notas para mantener

- El warning vive en `NODE_ENV !== 'production'`. Vercel lo desactiva
  en builds productivos automáticamente (`process.env.NODE_ENV ===
  'production'` está hardcoded en `next build`).
- Si más adelante se quiere ver el warning en producción para detectar
  cargas mal hechas a distancia, conectar a un logger remoto (Sentry,
  LogTail). Hoy sería over-engineering.

---

## 2026-05-25 — Empty state con texto amable y datos de contacto

### Problema

Cuando los fetch a Sheets devolvían `[]` (planilla vacía, CSV
malformado, columna renombrada), la pantalla mostraba `Sin productos
disponibles` en gris pelado. El público que pasaba por la vidriera
veía un mensaje técnico y sin acción posible.

Los bordes ya estaban cubiertos:
- HTTP error → `error.tsx` (sesión 2)
- Mientras los fetch resuelven → `loading.tsx` (sesión 2)

Pero el caso "200 OK con array vacío" caía en la tabla y mostraba el
texto seco.

### Decisión

Reemplazar el `Sin productos disponibles` por un mensaje en dos líneas
con tono al público y datos de contacto del local:

```
Estamos actualizando la lista de precios.
Consultá por 11 6000 7394
```

El WhatsApp se toma del config remoto con fallback al local:
`configRemota.whatsapp ?? negocioConfig.whatsapp ?? negocioConfig.telefono`.

### Alternativas descartadas

- **Opción B — Throwear desde el Server Component cuando todo está
  vacío.** Llevaría al usuario al `error.tsx`. Trade-off: pasa a un
  mensaje más alarmista ("Estamos actualizando los precios. Volvé en
  unos minutos."). Descartado porque empty state ≠ error: la planilla
  puede estar vacía a propósito.
- **Opción C — Clave de mantenimiento explícita en CONFIG.**
  Agregar `modoMantenimiento?: boolean` a `ConfigNegocio` y mostrar
  una pantalla dedicada. Descartado por YAGNI: no hay caso de uso
  real todavía. Si en el futuro aparece, el mapper tipado de
  `getConfig` ya está preparado (la decisión de mapper de esta misma
  sesión hizo que agregar una clave booleana sea seguro).

### Notas para mantener

- El texto está hardcoded en español neutro AR. Si se vende el
  proyecto a otro local con copy distinto, mover a `negocioConfig` o
  a la pestaña CONFIG remota como clave `mensajeMantenimiento`.

---

## 2026-05-25 — Colores de marca via CSS variables inyectadas en `.screen`

### Problema

`CartelOferta` y la tabla de precios tenían los colores (`primario`,
`secundario`, `textoPrimario`, etc.) repetidos como `style={{ background:
negocioConfig.colores.primario }}` en una docena de elementos. Eso:

1. Inflaba el JSX con bloques `style={{...}}` de 10-14 propiedades
   cada uno.
2. Recreaba los objetos de estilo en cada render.
3. Hacía imposible cambiar el branding sin tocar el JSX en N lugares.
4. Acoplaba el CSS module al componente de manera frágil (el CSS no
   conocía los colores y dependía del JSX para que se aplicaran).

### Decisión

**Inyectar los colores como CSS custom properties** en el contenedor
`.screen` y consumirlas desde `page.module.css` con `var(--c-*)`:

```tsx
const screenVars = {
  '--c-primario': negocioConfig.colores.primario,
  '--c-secundario': negocioConfig.colores.secundario,
  '--c-fondo': negocioConfig.colores.fondo,
  '--c-texto-primario': negocioConfig.colores.textoPrimario,
  '--c-texto-secundario': negocioConfig.colores.textoSecundario,
  '--c-fila-impar': negocioConfig.colores.filaImpar,
  '--table-font-scale': `${negocioConfig.tipografia.tabla / 100}`,
} as CSSProperties

<div className={styles.screen} style={screenVars}>
```

```css
.cartelDiagonal { background: var(--c-secundario); }
.cartelBadge   { background: var(--c-primario); color: #fff; }
.row:nth-child(even) { background: var(--c-fila-impar); }
.priceValue { color: var(--c-primario); }
```

El único `style={}` que sobrevive es ese contenedor: pasa las
variables. El resto del JSX usa solo `className`.

### Por qué esta forma y no otras

- **CSS variables vs. clases hardcoded**: si en algún momento el
  cliente pide variantes (ej: paleta "navidad", "fiestas patrias",
  "halloween"), solo hay que cambiar el objeto que define
  `screenVars`. El CSS no se toca.
- **CSS variables vs. CSS-in-JS runtime**: cero peso de runtime, cero
  hidratación de estilos. El CSS module se compila estático y solo
  las variables viajan como `style=` mínimo. Funciona idéntico en
  Server Components.
- **CSS variables vs. Tailwind**: ya está descartado Tailwind del
  reset (ver decisión "Reset CSS centralizado"). Mantener el proyecto
  con un solo enfoque (CSS modules + variables) es más simple para
  vender.

### Trade-offs

- Si alguien edita `config/negocio.ts` y agrega un color nuevo, tiene
  que recordar dos pasos:
  1. Inyectarlo como variable en `screenVars`.
  2. Usarlo desde el CSS con `var(--c-...)`.
  Si solo hace (1), no afecta nada (no rompe). Si solo hace (2),
  cae al default que se ponga en `var(--c-x, #fallback)`. La regla
  está documentada arriba del CSS module y al lado de `screenVars`
  en el TSX.
- Los selectores `:nth-child(odd/even)` para alternar fondos de
  filas funcionan porque el `<tr>` empty-state está en otra rama del
  ternario y no entra en el mismo `<tbody>`. Si en el futuro se
  intercalan filas de otro tipo dentro del listado, hay que revisar.

### Impacto medible

- `components/PantallaRotativa.tsx`: pasó de 303 líneas con ~12
  bloques `style={{...}}` a 199 líneas con 0 inline literals (solo
  `style={screenVars}` en el contenedor).
- `app/page.module.css`: pasó de 161 a ~270 líneas, pero esas líneas
  ahora son CSS legible con secciones comentadas (Tabla / Cartel /
  Animaciones) en vez de strings JS.
- CSS muerto eliminado en el mismo paso: `.headCell`, `.priceHead`,
  `.rowEven`, `.rowOdd`.

---

## 2026-05-25 — Mantener `<img>` en vez de `next/image`

### Problema

ESLint marcaba warning sobre `<img>` en `components/Header.tsx` (logo) y
`components/PantallaRotativa.tsx` (imagen de oferta) sugiriendo migrar a
`<Image />` de `next/image` para optimizar LCP/bandwidth.

### Decisión

**No migrar a `next/image`. Mantener `<img>` y desactivar la regla
`@next/next/no-img-element` en `eslint.config.mjs`.**

### Por qué

1. **Costo en capa gratuita de Vercel.** El optimizador de imágenes
   incluido en `next/image` consume cuota del plan (Image
   Optimization). Este proyecto se vende como micro-landing barata y
   tiene que correr indefinidamente en el plan gratis sin sorpresas de
   facturación.
2. **Los assets ya están bajo control.** El logo es un PNG fijo y
   chico en `public/logo.png`. Las imágenes de oferta son PNGs que el
   cliente sube a `public/ofertas/` con un slug conocido — pueden
   pre-optimizarse manualmente al subir.
3. **Audiencia única y estable.** La pantalla corre en un display
   dentro del local, con una sola resolución conocida. Las ventajas de
   `next/image` (srcset responsivo, lazy loading off-screen) no
   aplican: la imagen activa siempre está visible.

### Alternativas descartadas

- **Loader propio (`unoptimized: true`).** Saca el costo pero
  obligaría a importar `next/image` y tipar dimensiones explícitas en
  cada uso, sin ganar nada respecto a `<img>`. Descartado.
- **`<img>` con `loading="lazy"` y `decoding="async"`.** Podría
  sumarse si en el futuro hay más de una imagen visible
  simultáneamente. Por ahora innecesario.
- **Migrar solo el logo a `next/image` con `priority`.** Beneficio
  marginal en LCP (el logo carga rápido igual desde `/public`) y el
  costo se prorratea.

### Reglas para mantener esta decisión

- Si alguien agrega un nuevo `<img>`, no hay warning que lo frene
  (regla off). Documentar acá si la decisión cambia.
- Si el proyecto migra a un plan pago de Vercel u otro hosting que no
  cobre por optimización, reabrir la decisión.
- Pre-optimizar PNGs antes de subir (TinyPNG, Squoosh) — sigue siendo
  la mejor herramienta gratis y predecible.

---

## 2026-05-25 — `loading.tsx` y `error.tsx` con branding del local

### Problema

La pantalla se ve en la vidriera de Granja El Ancla. Si Sheets tarda o
falla, la audiencia (público final caminando por la calle) vería:

- Pantalla en blanco mientras se resuelven los tres `fetch` iniciales.
- El error genérico de Next con stack trace si algún `fetch` falla.

Ambos casos son malos: rompen la imagen del local sin necesidad,
porque los datos de contacto (WhatsApp, Instagram, horarios) viven en
`config/negocio.ts` y siempre están disponibles, aún sin Sheets.

### Decisión

**Crear `app/loading.tsx` y `app/error.tsx` con el branding del local
y fallback a datos locales.**

- `loading.tsx` (Server Component): muestra el nombre del local +
  "Cargando ofertas…" + spinner. Mismo layout 16:9 que el resto, para
  que el cambio sea visualmente continuo.
- `error.tsx` (Client Component, por contrato de Next): muestra el
  nombre + "Estamos actualizando los precios. Volvé en unos minutos." +
  WhatsApp / Instagram / horarios desde `config/negocio.ts` + botón
  "Reintentar" cableado a `reset()`. Loguea el error a consola para
  diagnóstico (Vercel lo captura en producción).

### Alternativas descartadas

- **`notFound()` desde el Server Component cuando los fetch devuelven
  vacío.** Es más agresivo que un boundary y no distingue "Sheets
  caído" de "Sheets devolvió 0 productos legítimos" (puede pasar
  cuando se reformatea la planilla). Descartado.
- **No tener `loading.tsx`.** Mostraría pantalla negra hasta el
  primer render. En cold-start con red lenta se nota.
- **Mensaje técnico al usuario final.** Descartado — el público no
  necesita saber que falló Sheets.

### Trade-offs

- `error.tsx` solo captura errores del segmento `/`. Si en el futuro
  hay rutas nuevas, cada una necesita el suyo o uno global en
  `app/error.tsx` (ya es global porque está en la raíz del segmento).
- El botón "Reintentar" hace `reset()` del boundary. Si la causa del
  error sigue presente (ej. variable de entorno faltante), volverá a
  fallar inmediatamente. Es aceptable: la mayoría de los casos reales
  son red transitoria.

---

## 2026-05-25 — `formatPrecio` tolerante a formato AR

### Problema

`formatPrecio` hacía `Number(precio)` directo sobre el string del CSV.
Si el cliente cargaba el precio en formato argentino (`1.500` con
punto de miles), `Number("1.500")` devolvía `1.5` y la pantalla
mostraba `$1,5` en vez de `$1.500`. Bug silencioso porque no tira
error: solo muestra un número incorrecto.

### Decisión

Normalizar antes de parsear:

```ts
const limpio = precio.trim()
const normalizado = limpio.includes(',')
  ? limpio.replace(/\./g, '').replace(',', '.')
  : limpio
const num = Number(normalizado)
```

Heurística: **si hay coma, asumimos formato AR** (`1.500,50` →
`1500.50`). **Si no hay coma**, lo dejamos como está, lo cual funciona
tanto para enteros (`"1500"`) como para formato JS/US (`"1500.50"`).

### Alternativas descartadas

- **Forzar al cliente a usar siempre un formato.** Imposible de
  garantizar — el cliente escribe en Sheets a mano, sin validación.
- **`Intl.NumberFormat` con parser inverso.** No existe parser oficial;
  habría que escribir el inverso manualmente. La heurística cubre los
  casos reales.
- **Detectar formato por regex compleja.** Suma complejidad para los
  mismos casos. La regla "coma = decimal AR" cubre 100% de lo que
  vemos.

### Convención documentada

El cliente puede cargar precios en cualquiera de estos formatos y la
pantalla los mostrará bien:

| Entrada en Sheets | Render en pantalla |
|-------------------|--------------------|
| `1500`            | `$1.500`           |
| `1500.50`         | `$1.500,5`         |
| `1.500`           | `$1.500`           |
| `1.500,50`        | `$1.500,5`         |

Si la entrada no es numérica, se renderiza literal con `$` adelante
(no se rompe la pantalla).

---

## 2026-05-25 — Reset CSS centralizado en `globals.css`

### Problema

`app/layout.tsx` tenía `<body className="m-0 p-0 overflow-hidden">`,
clases de Tailwind v4. Pero `app/globals.css` ya define el mismo
reset:

```css
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 100%; height: 100%; overflow: hidden; background: #000; }
```

Las clases en JSX eran redundantes con el CSS. Peor: dependían de que
Tailwind v4 las siga exponiendo bajo esos nombres (la API cambió
respecto a v3).

### Decisión

**Quitar las clases Tailwind del `<body>` en `layout.tsx`.** El reset
queda 100% en `globals.css`, sin depender de utilidades de framework.

### Trade-offs

- Si en el futuro se quiere meter clases utilitarias de Tailwind,
  perfecto — pueden agregarse. Pero el reset base ya no se rompe si
  Tailwind v4 cambia el nombre de la utilidad o si se desactiva
  Tailwind por completo.

---

## 2026-05-25 — Regex de diacríticos con `new RegExp` + escapes Unicode

### Problema

`lib/sheets.ts` normalizaba las claves de la pestaña CONFIG haciendo
`normalize('NFD').replace(/[̀-ͯ]/g, '')`, pero la regex
estaba escrita con los caracteres **literales** del rango (U+0300 a
U+036F: marcas combinatorias de acentos). Estos caracteres son
invisibles en la mayoría de los editores y se pegan a la letra
anterior, así que el código se veía como `replace(/[̀-ͯ]/g, '')` y era
muy fácil destruir la regex con un copy/paste o un reformateo. Algunos
editores incluso normalizan el archivo al guardar.

### Decisión

Reemplazar la regex literal por una construcción explícita:

```ts
const COMBINING_DIACRITICS = new RegExp('[\\u0300-\\u036f]', 'g')
```

Con un comentario que explica para qué sirve y por qué se escribe así
en vez de con el literal. La regex se exporta como constante
nombrada, no como expresión inline, para que sea obvio que es
intencional y reusable.

### Alternativas descartadas

- **`/[̀-ͯ]/g` como literal.** Sintaxis válida en JS y
  funciona idéntico. La preferí en `new RegExp` solo para evitar la
  ambigüedad visual de las barras y dejar el rango como string puro,
  que sobrevive mejor a herramientas que toquetean el archivo.
- **Usar `\p{M}` (categoría Unicode "Mark").** Requeriría flag `u` y
  capturaría más de la cuenta (marcas no espaciadoras, espaciadoras y
  encierros). Para "quitar acentos" el rango U+0300–U+036F es
  exactamente lo que queremos. Descartado.

---

## Decisiones previas (heredadas del proyecto)

Estas decisiones ya estaban tomadas antes de la sesión 1; las dejo
documentadas porque condicionan cómo se trabaja sobre el código.

### Google Sheets publicado como CSV (no API)

El cliente edita los precios en su Google Sheets habitual. En vez de
integrar con la API de Sheets (que requiere OAuth o service account),
el cliente publica cada pestaña como CSV (`Archivo → Compartir →
Publicar en la web → CSV`) y nos pasa la URL.

**Pros:** sin credenciales, sin cuotas de API, edición transparente
para el cliente.

**Contras:** parser CSV propio (en `lib/sheets.ts`), latencia del
"publicar" de Sheets (~1-2 min hasta que los cambios aparecen),
estructura tabular rígida.

### Defaults locales en `config/negocio.ts` con override remoto

Los valores de timing, contactos y horarios están duplicados:

- `config/negocio.ts`: defaults que viajan con el código.
- Pestaña CONFIG en Sheets: overrides que el cliente puede editar sin
  redeploy.

`PantallaRotativa` lee siempre el remoto y cae al local si está
ausente: `configRemota.segundosCartel ?? negocioConfig.segundosCartel`.

Esto permite que el cliente ajuste velocidad de rotación o cambie su
número de WhatsApp sin tocar código, pero la app sigue funcionando si
la planilla está caída o sin esa clave.

### Sin DB, sin auth, sin sesiones

La página es de "broadcast" — la mira cualquiera que pase por la
vidriera del local. No hay usuarios. El único actor con permisos es el
cliente, que edita su Sheets.

## Sesión 24 — Último dato bueno, acotado a 2 horas

La sesión 19 descartó el fallback en `localStorage` ("mostrar un precio
viejo es peor que no mostrar nada"). Con varios comercios, una falla de
Google deja todas las TVs vacías a la vez. Se reabre acotado: cada TV
muestra su último dato bueno **hasta 2 horas**; pasado eso, vuelve al empty
state de siempre. Guardado en la TV (no en el servidor) para no sumar
servicios. Detalle en `docs/superpowers/specs/2026-10-08-ultimo-dato-bueno-design.md`.

## Sesión 28 — Alta express: OAuth, copia y CSV por `/export`

### Problema

El alta de un cliente copiaba la planilla modelo a mano, escribía la
configuración, subía el logo y creaba tenant/env/fila de Supabase en varios
pasos. Con más clientes, el cuello de botella pasa a ser operativo.

### Decisión

`npm run alta-express -- cliente.json` automatiza copia, permisos, config,
gids, CSV, logo, tenant, env y Supabase. Quedan manuales el commit/push y la
activación de teles.

- **OAuth con refresh token, no service account**: una service account no
  tiene cuota de Drive para ser dueña de la copia.
- **CSV por `/export?format=csv&gid=`**, con link sharing. Evita “Publicar en
  la web” y permite validar los encabezados antes de escribir archivos.
- **Planilla existente sin cambios de permisos** salvo `compartir: true`:
  cambiar permisos de una planilla ajena es destructivo.
- **Pestaña de listas por nombre**, no por orden; se prioriza “tabla” sobre
  “precio” y se excluyen ofertas, config y `_catalogo`.
- **Configuración con `RAW`**: evita que Sheets interprete fórmulas o fechas.
- **Slugs `api*`, `admin*`, `activar*` rechazados**: el matcher de `proxy.ts`
  no les renueva la cookie de la tele.

### Alternativas descartadas

- **Service account**: sin cuota de Drive para la copia.
- **Publicar cada pestaña en la web**: un paso manual más y no necesario para
  leer el CSV con link sharing.
- **Cambiar permisos siempre**: podía romper una planilla existente del
  cliente.
- **Primera pestaña como listas**: frágil si el cliente mueve pestañas.

### Ajustes tras la revisión (31/10/2026)

- **Planilla existente: config también opt-in** (`escribirConfig: true`), igual
  que los permisos. Puede estar en uso y se pisaría lo que ven sus teles.
- **Vercel antes que los archivos del repo**, y el token se prueba en el
  preflight. Un token vencido dejaba tenant, registro y `.env.local` escritos
  con la planilla ya copiada. Aplicado también a `npm run alta`.
- **HTML no es CSV**: `/export` de una planilla no compartida responde 200 con
  la página de login; se detecta y se informa como "no compartida".
- **Reintentos del CSV solo mientras propaga**: copia nueva o recién
  compartida reintenta 16 s; planilla existente corta ante 4xx o login.
- **I/O de los scripts en `lib/alta-io.ts`**: Vercel, archivos y Supabase
  estaban copiados en `alta` y `alta-express`; un arreglo en uno no llegaba al
  otro. `lib/alta.ts` sigue siendo puro.
- **`fail()` tira en vez de `exit()`** en `alta-express`: en Windows, `exit()`
  justo después de un `fetch` dispara un assert de libuv y sale con 127.

Detalle técnico, flujo y riesgos: [`docs/alta-express.md`](alta-express.md).

---

## Sesión 31 — Las URLs de las fotos cambian cada hora, no cada día

### Problema

El 20/12 se reemplazó la foto de `asado-borde` a las 04:14. Cloudinary ya
servía la nueva, pero el cartel de El Látigo en la PC seguía mostrando la
vieja. La URL llevaba `versionDelDia` (`v20261220`) y Cloudinary manda las
imágenes con `immutable, max-age=2592000`: un navegador que cargó el cartel
después de medianoche y antes de las 04:14 se quedó con la foto vieja bajo esa
URL y no la volvió a pedir en todo el día. Era el comportamiento previsto
("aparece sola en menos de 24 h"), pero 24 h es mucho para un cambio que el
dueño hace a la vista.

### Decisión

`versionDeLaHora` en `lib/cloudinary.ts`: la versión de la URL pasa a ser
fecha y hora de Argentina, `vAAAAMMDDHH` (`v2026122014`). Aplica a
`urlOferta` y `urlLogo`. Una foto reemplazada aparece en la próxima hora,
más lo que tarde el reload de la pantalla (`RELOAD_INTERVAL_MS`, 10 min).

El Service Worker pasa a **v9** y, al guardar una imagen de Cloudinary, borra
las otras versiones de la misma imagen (`podarVersionesViejas`). Sin eso,
Cache Storage juntaría 24 copias por foto por día: solo se vaciaba al bumpear
`CACHE_VERSION`. El bump además tira las copias diarias acumuladas desde v7.

Sin red, si la URL de esta hora no está guardada, el SW sirve la copia de la
misma foto con otra versión (`buscarOtraVersion`). Hace falta porque la
pantalla arma la URL con la hora del momento al rotar: con la wifi caída a las
14:30, a las 15:00 pediría `v...15`, que nunca se guardó, y la foto saldría
rota. Con la versión del día eso pasaba solo a medianoche, con el local
cerrado; con la de la hora pasaría en cada cambio de hora durante un corte.

Riesgo menor aceptado: si justo en el cambio de hora la misma foto se pide con
las dos versiones a la vez, cada poda puede borrar la copia de la otra y la
foto queda sin guardar hasta el próximo pedido con red.

### Alternativas descartadas

- **La versión real del asset** (`v<timestamp>` de Cloudinary): sería exacta,
  pero la planilla solo trae el slug. Saberla exige la Admin API, con
  credenciales, en cada render.
- **Quedarse con el día**: cubre el caso de las teles que se prenden de
  mañana, no el de una pantalla que ya estaba cargada cuando se cambió la foto.
- **Bloques de varias horas**: mismo mecanismo con menos beneficio; el costo
  de la hora ya es chico.

### Costo

Cada pantalla vuelve a bajar las fotos una vez por hora: unos 20 carteles de
~77 KB, cerca de 1,5 MB por hora. No gasta transformaciones: verificado el
20/12 con `asado-borde`, la derivada `t_margen8/...` tiene el mismo `crt`
pedida con `v20261220`, con la versión real y con `v2026122010`. Cloudinary
la reusa; lo único que cambia es la URL que cachea el CDN.
