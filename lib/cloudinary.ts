/*
 * URLs de imagen en Cloudinary. Solo strings: sin SDK, sin credenciales.
 *
 * Todas las imagenes del proyecto (catalogo de productos, logos, iconos PWA)
 * viven en Cloudinary desde sesion 21. El repo no tiene PNGs salvo el
 * favicon. Ver docs/decisiones.md (ADR "Imagenes en Cloudinary").
 *
 * Las env son NEXT_PUBLIC_ porque estas funciones corren tambien en el
 * cliente (templates de cartel). No son secretos: las URLs resultantes son
 * publicas.
 */

const BASE = 'https://res.cloudinary.com'

function cloudName(): string {
  return process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ?? ''
}

function carpetaCatalogo(): string {
  return process.env.NEXT_PUBLIC_CLOUDINARY_CATALOGO ?? 'catalogo-comun'
}

/*
 * URL generica. Devuelve '' si falta el cloud name: un <img src=""> dispara
 * onError y el cartel se renderiza sin foto, en vez de romper la pantalla.
 */
export function urlImagen(publicId: string, transformaciones: string): string {
  const cloud = cloudName()
  if (!cloud) return ''
  return `${BASE}/${cloud}/image/upload/${transformaciones}/${publicId}`
}

/*
 * Version de la hora para la URL (`v2026100614`), con la hora de Argentina.
 *
 * Cloudinary manda las imagenes con `immutable, max-age=2592000` (30 dias):
 * el navegador no vuelve a preguntar mientras la URL sea la misma. Si el
 * usuario reemplaza una foto en Cloudinary con el MISMO nombre, la TV (o la
 * PC) sigue mostrando la copia vieja hasta que la URL cambie (paso con el
 * costillar sin fondo, 06/10/2026). Cloudinary acepta cualquier `v<numero>`
 * en la URL y entrega la version actual (verificado), asi que meter la fecha
 * y la hora hace que cada hora sea una URL nueva.
 *
 * Hasta el 20/12/2026 era la fecha sola (`versionDelDia`). Se paso a la hora
 * porque una foto reemplazada a la madrugada (asado-borde, 04:14) no aparecia
 * en todo el dia en un navegador que ya habia cargado el cartel despues de
 * medianoche. Ahora aparece en la proxima hora, mas lo que tarde el reload
 * de la pantalla (`RELOAD_INTERVAL_MS`, 10 min).
 *
 * Costo: cada pantalla vuelve a bajar las fotos una vez por hora. No gasta
 * transformaciones: Cloudinary reusa la derivada aunque cambie el numero de
 * version, solo cambia la URL que mira el CDN. El Service Worker borra la
 * copia de la hora anterior al guardar la nueva (ver `public/sw.js`).
 */
export function versionDeLaHora(fecha: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    // h23 y no h24: con h24 la medianoche sale como "24" del dia anterior.
    hourCycle: 'h23',
  }).formatToParts(fecha)

  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((parte) => parte.type === tipo)?.value ?? ''

  return `v${valor('year')}${valor('month')}${valor('day')}${valor('hour')}`
}

/*
 * Imagen de una oferta. `slug` es lo que el cliente escribe en la columna
 * "slug imagen" de su planilla (ej. "asado-de-tira"), sin carpeta ni
 * extension. El catalogo es plano (`catalogo-comun/<slug>`); el rubro va
 * como tag en Cloudinary, no en la ruta. `d_placeholder.png`: si el slug no
 * existe en Cloudinary, sirve la imagen `placeholder.png` de la raiz del
 * cloud en vez de 404.
 *
 * `t_margen8` recorta el transparente sobrante y deja 8% del lado mas largo en
 * los cuatro lados. Es una transformacion al vuelo: no modifica el asset.
 */
export function urlOferta(slug: string, fecha: Date = new Date()): string {
  return urlImagen(
    `${versionDeLaHora(fecha)}/${carpetaCatalogo()}/${slug}`,
    't_margen8/f_auto,q_auto,w_1200,d_placeholder.png',
  )
}

/*
 * Logo del header. Se ve a lo sumo a ~100px de alto: 400px de ancho sobra.
 * Lleva la version de la hora por el mismo motivo que las ofertas.
 */
export function urlLogo(publicId: string, fecha: Date = new Date()): string {
  return urlImagen(`${versionDeLaHora(fecha)}/${publicId}`, 'f_auto,q_auto,w_400')
}

/*
 * Imagen de preview para cuando se comparte el link (WhatsApp, Telegram, redes).
 * 1200x630 es la relacion que esperan: el logo va centrado sobre fondo blanco.
 * Sin esto, WhatsApp cae al apple-touch-icon del sitio — y ese era global, asi
 * que mostraba el logo del primer comercio en el link de cualquier otro.
 */
export function urlOg(publicId: string): string {
  return urlImagen(publicId, 'f_png,w_1200,h_630,c_pad,b_white')
}

/* Icono PWA derivado del logo: cuadrado, con padding blanco, siempre PNG. */
export function urlIcono(publicId: string, lado: 192 | 512): string {
  return urlImagen(publicId, `f_png,w_${lado},h_${lado},c_pad,b_white`)
}
