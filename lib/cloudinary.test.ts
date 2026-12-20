import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import { urlImagen, urlOferta, urlLogo, urlIcono, urlOg, versionDeLaHora } from './cloudinary.ts'

// 06/10/2026 00:30 en Argentina (UTC-3).
const DIA = new Date('2026-10-06T03:30:00Z')

beforeEach(() => {
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'demo-cloud'
  process.env.NEXT_PUBLIC_CLOUDINARY_CATALOGO = 'catalogo-comun'
})

test('urlImagen arma la URL base de Cloudinary con transformaciones', () => {
  assert.equal(
    urlImagen('logos/x', 'w_400'),
    'https://res.cloudinary.com/demo-cloud/image/upload/w_400/logos/x',
  )
})

test('versionDeLaHora: fecha y hora de Argentina como vAAAAMMDDHH', () => {
  // 00:30 en Argentina: la medianoche sale como "00", no como "24" del dia anterior.
  assert.equal(versionDeLaHora(DIA), 'v2026100600')
  // 23:30 del 05/10 en Argentina, aunque en UTC ya sea 06/10.
  assert.equal(versionDeLaHora(new Date('2026-10-06T02:30:00Z')), 'v2026100523')
  // 14:59 en Argentina.
  assert.equal(versionDeLaHora(new Date('2026-10-06T17:59:00Z')), 'v2026100614')
})

test('versionDeLaHora: misma hora, misma version', () => {
  assert.equal(
    versionDeLaHora(new Date('2026-10-06T17:00:00Z')),
    versionDeLaHora(new Date('2026-10-06T17:59:59Z')),
  )
})

test('urlOferta prefija version de la hora y carpeta del catalogo, y usa placeholder', () => {
  assert.equal(
    urlOferta('asado-de-tira', DIA),
    'https://res.cloudinary.com/demo-cloud/image/upload/t_margen8/f_auto,q_auto,w_1200,d_placeholder.png/v2026100600/catalogo-comun/asado-de-tira',
  )
})

test('urlOferta cambia de URL al cambiar la hora (fuerza a bajar la foto de nuevo)', () => {
  const ahora = urlOferta('costillar', new Date('2026-10-06T17:59:00Z'))
  const enUnaHora = urlOferta('costillar', new Date('2026-10-06T18:00:00Z'))
  assert.notEqual(ahora, enUnaHora)
})

test('urlLogo comprime a 400px', () => {
  assert.equal(
    urlLogo('logos/granja-elancla', DIA),
    'https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto,w_400/v2026100600/logos/granja-elancla',
  )
})

test('urlIcono genera PNG cuadrado con fondo blanco', () => {
  assert.equal(
    urlIcono('logos/granja-elancla', 192),
    'https://res.cloudinary.com/demo-cloud/image/upload/f_png,w_192,h_192,c_pad,b_white/logos/granja-elancla',
  )
})

test('urlOg genera la imagen 1200x630 para compartir el link', () => {
  assert.equal(
    urlOg('logos/granja-elancla'),
    'https://res.cloudinary.com/demo-cloud/image/upload/f_png,w_1200,h_630,c_pad,b_white/logos/granja-elancla',
  )
})

test('sin cloud name, las URLs quedan vacias en vez de romper el render', () => {
  delete process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
  assert.equal(urlOferta('asado'), '')
})
