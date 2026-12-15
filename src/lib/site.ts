// Datos del sitio que comparten el layout, el sitemap y los datos
// estructurados. El dominio vive aqui y en `site` de astro.config.mjs: si
// cambia, son los dos unicos sitios que hay que tocar.

export const SITE_URL = 'https://innvita.funconceptos.org';
export const SITE_NAME = 'Innvita';
// Palabra clave principal de la portada: "cartelera de eventos en Colombia y
// Latinoamerica". La cartelera ya no es solo de emprendimiento: entran meetups,
// fiestas, deporte, cultura y talleres de cualquier tema. Va primero en el
// title, con la marca al final, y se repite en la description, el H1 y el
// primer parrafo de index.astro. Las busquedas por ciudad ("eventos en
// Medellin") las cubren las paginas /?ciudad=X, con canonical propio.
export const SITE_TITLE = `Cartelera de eventos en Colombia y Latinoamérica | ${SITE_NAME}`;
export const SITE_DESCRIPTION =
  'Meetups, talleres, fiestas, conferencias y planes en Bogotá, Medellín y Latinoamérica. Encuentra eventos presenciales y virtuales y confirma tu asistencia.';

// Quien esta detras: Red Global, capitulo colombiano de GEN, de la Fundacion
// Conceptos. Son los perfiles que ya enlaza el pie de pagina.
export const ORGANIZATION = {
  name: 'Fundación Conceptos — Red Global Colombia',
  url: 'https://funconceptos.org',
  sameAs: [
    'https://www.instagram.com/redglobalcol/',
    'https://www.facebook.com/fundacionconceptos',
    'https://www.linkedin.com/company/funconceptos/',
    'https://x.com/funconceptos',
  ],
};

export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString();
}

// Un </script> dentro de los datos (un titulo de evento, por ejemplo) cerraria
// la etiqueta antes de tiempo: JSON.stringify no escapa "<".
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

// El <title> que ve Google se corta hacia los 60 caracteres. Los titulos de
// eventos importados traen separadores y comas colgando ("AULA IMPACTO |
// Premio ...,"): se limpian y se recortan en una palabra entera. Solo para el
// <title>; el H1 de la pagina sigue mostrando el titulo completo.
export function seoTitle(text: string, suffix = ` — ${SITE_NAME}`, max = 62): string {
  const limpio = text.replace(/\s+/g, ' ').trim().replace(/[\s,;:|·\-–—]+$/u, '');
  const espacio = max - suffix.length;

  if (limpio.length <= espacio) {
    return `${limpio}${suffix}`;
  }

  const corte = limpio.slice(0, espacio - 1);
  const ultimoEspacio = corte.lastIndexOf(' ');
  const recortado = (ultimoEspacio > espacio * 0.6 ? corte.slice(0, ultimoEspacio) : corte).replace(/[\s,;:|·\-–—]+$/u, '');
  return `${recortado}…${suffix}`;
}

// La meta description se muestra hasta ~160 caracteres. Las descripciones de
// eventos vienen en texto libre, a veces con saltos de linea y markdown.
export function seoDescription(text: string, max = 160): string {
  const limpio = text.replace(/[*_#>`]+/g, '').replace(/\s+/g, ' ').trim();

  if (limpio.length <= max) {
    return limpio;
  }

  const corte = limpio.slice(0, max - 1);
  const ultimoEspacio = corte.lastIndexOf(' ');
  return `${(ultimoEspacio > max * 0.6 ? corte.slice(0, ultimoEspacio) : corte).replace(/[\s,;:.]+$/, '')}…`;
}
