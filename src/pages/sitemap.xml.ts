import type { APIRoute } from 'astro';
import { getEventSlugs } from '../lib/firebase/events';
import { getCommunities } from '../lib/firebase/communities';
import { SITE_URL } from '../lib/site';

interface Entrada {
  path: string;
  lastmod?: Date;
}

const staticPaths: Entrada[] = [
  { path: '/' },
  { path: '/calendario' },
  { path: '/comunidades' },
  { path: '/acerca' },
  { path: '/contacto' },
];

function escaparXml(valor: string): string {
  return valor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const GET: APIRoute = async () => {
  // Cada lectura por separado: si una falla, el sitemap sale igual con el
  // resto en vez de quedarse sin eventos por culpa de las comunidades.
  const [eventos, comunidades] = await Promise.all([
    getEventSlugs().catch((error) => {
      console.warn('No se pudo generar el sitemap con eventos:', error);
      return [];
    }),
    getCommunities().catch((error) => {
      console.warn('No se pudo generar el sitemap con comunidades:', error);
      return [];
    }),
  ]);

  const urls: Entrada[] = [
    ...staticPaths,
    ...comunidades.map((comunidad) => ({ path: `/comunidades/${comunidad.slug}` })),
    ...eventos.map((evento) => ({ path: `/eventos/${evento.slug}`, lastmod: evento.updatedAt })),
  ];

  // La portada va con barra (https://dominio/), igual que su canonical.
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(({ path, lastmod }) => `  <url><loc>${escaparXml(`${SITE_URL}${path}`)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : ''}</url>`)
  .join('\n')}
</urlset>
`;

  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
