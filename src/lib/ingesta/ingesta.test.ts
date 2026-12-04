import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolverCiudad } from '../catalogo/ciudades';
import { inferirCategoria } from '../catalogo/categorias';
import { limpiarEtiqueta, limpiarEtiquetas } from '../catalogo/etiquetas';
import { parsearFecha } from './fechas';
import { parseRobots, permitido } from './robots';
import { crearClienteHttp, ErrorRobots } from './http';
import { parseIcal } from './adaptadores/ical';
import { adaptadorJsonLd, extraerEventosJsonLd } from './adaptadores/jsonld';
import { normalizarEvento } from './normalizar';
import { buscarDuplicado, similitudTitulos } from './deduplicar';
import { crearRepositorioMemoria, soloLectura } from './repositorio';
import { sincronizarFuente, sincronizarTodas } from './sincronizar';
import type { EventSource } from '../../types/source';
import type { EventoCrudo } from './tipos';

const fixture = (nombre: string) => readFileSync(fileURLToPath(new URL(`./__fixtures__/${nombre}`, import.meta.url)), 'utf8');
const fuente: EventSource = { id: 'uno', name: 'Fuente', type: 'json_ld', url: 'https://ejemplo.test/lista', trustLevel: 'trusted', isActive: true };
const ahora = new Date('2026-12-03T00:00:00Z');
const crudo: EventoCrudo = { externalId: 'a', title: 'Encuentro de Tecnología', start: '2027-01-15T18:00:00-05:00', url: 'https://ejemplo.test/a', city: 'Bogota DC', countryCode: 'CO', tags: ['Tecnología'] };
const normal = (v: Partial<EventoCrudo> = {}, f = fuente) => {
  const r = normalizarEvento({ ...crudo, ...v }, f, { ahora });
  if (!r.ok) throw new Error(r.motivo);
  return r.evento;
};

describe('catalogo', () => {
  it('resuelve alias y pais', () => {
    for (const s of ['Bogotá D.C.', 'Bogota DC', 'Santa Fe de Bogotá', 'Bogotá, Colombia']) expect(resolverCiudad(s)?.id).toBe('bogota');
    expect(resolverCiudad('Medellin')?.id).toBe('medellin');
    expect(resolverCiudad('Córdoba', 'AR')?.id).toBe('cordoba-ar');
    expect(resolverCiudad('Córdoba', 'CO')).toBeNull();
    expect(resolverCiudad('Desconocida')).toBeNull();
  });
  it('limpia etiquetas e infiere categoria', () => {
    expect(limpiarEtiqueta('#GEW2026 🚀')).toBe('GEW2026');
    expect(limpiarEtiquetas(['Tecnología', 'tecnologia'])).toHaveLength(1);
    expect(inferirCategoria({ tags: ['Tecnología'], title: 'Evento', description: '' })).toBe('tecnologia');
    expect(inferirCategoria({ tags: [], title: 'familia', description: '' })).toBeUndefined();
    expect(inferirCategoria({ tags: [], title: 'Sin coincidencias', description: '' })).toBeUndefined();
  });
});
describe('fechas', () => {
  it('respeta offset, floating, Z y fecha sola', () => {
    expect(parsearFecha('2027-01-15T18:00:00-05:00', { timezone: 'UTC' }).toISOString()).toBe('2027-01-15T23:00:00.000Z');
    expect(parsearFecha('2027-01-15T18:00:00', { timezone: 'America/Bogota', floating: true }).toISOString()).toBe('2027-01-15T23:00:00.000Z');
    expect(parsearFecha('2027-01-15T18:00:00Z', { timezone: 'America/Bogota' }).toISOString()).toBe('2027-01-15T18:00:00.000Z');
    expect(parsearFecha('2027-01-15', { timezone: 'America/Bogota', allDay: true }).toISOString()).toBe('2027-01-15T05:00:00.000Z');
  });
  it('usa la zona historica con horario de verano', () => {
    expect(parsearFecha('2021-07-01T12:00:00', { timezone: 'America/Santiago' }).toISOString()).toBe('2021-07-01T16:00:00.000Z');
    expect(parsearFecha('2021-01-01T12:00:00', { timezone: 'America/Santiago' }).toISOString()).toBe('2021-01-01T15:00:00.000Z');
  });
});
describe('robots', () => {
  const reglas = parseRobots('User-agent: *\nDisallow: /privado\nUser-agent: InnvitaBot\nDisallow: /eventos/*\nAllow: /eventos/publico\nDisallow: /archivo/*.pdf$');
  it('elige grupo especifico, comodines y Allow mas largo', () => {
    expect(permitido(reglas, 'InnvitaBot/1.0', '/eventos/otro')).toBe(false);
    expect(permitido(reglas, 'InnvitaBot/1.0', '/eventos/publico')).toBe(true);
    expect(permitido(reglas, 'InnvitaBot/1.0', '/archivo/a.pdf')).toBe(false);
    expect(permitido(reglas, 'InnvitaBot/1.0', '/archivo/a.pdf/more')).toBe(true);
    expect(permitido(reglas, 'Otro', '/privado')).toBe(false);
    expect(permitido(reglas, 'InnvitaBot/1.0', '/privado')).toBe(true);
  });
  it('cachea robots y deniega cuando no se puede consultar', async () => {
    const llamadas: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      llamadas.push(String(url));
      if (String(url).endsWith('/robots.txt')) return new Response('User-agent: InnvitaBot\nDisallow: /privado', { status: 200 });
      return new Response('ok');
    }) as typeof fetch;
    const http = crearClienteHttp({ fetchImpl, pausaMs: 0 });
    await expect(http.obtenerTexto('https://ejemplo.test/publico')).resolves.toBe('ok');
    await expect(http.obtenerTexto('https://ejemplo.test/privado')).rejects.toBeInstanceOf(ErrorRobots);
    expect(llamadas.filter(x => x.endsWith('/robots.txt'))).toHaveLength(1);
    const fallido = crearClienteHttp({ fetchImpl: (async () => { throw new Error('sin red'); }) as typeof fetch });
    await expect(fallido.obtenerTexto('https://ejemplo.test/publico')).rejects.toBeInstanceOf(ErrorRobots);
  });
});
describe('adaptadores', () => {
  it('lee iCal con zonas, escapes y recurrencia', () => {
    const eventos = parseIcal(fixture('eventos.ics'));
    expect(eventos).toHaveLength(3);
    expect(eventos[0]).toMatchObject({ externalId: 'uno', title: 'Encuentro de tecnologia', timezone: 'America/Bogota', floating: true });
    expect(eventos[0].description).toContain('Linea\nDos, tres; cuatro\\final');
    expect(eventos[1]).toMatchObject({ start: '2027-01-16T12:00:00Z', status: 'cancelled', recurrente: true });
    expect(eventos[2]).toMatchObject({ start: '2027-01-20', allDay: true });
  });
  it('extrae listas JSON-LD', () => {
    const luma = extraerEventosJsonLd(fixture('luma.html'), 'https://lu.ma/bogota');
    expect(luma).toHaveLength(2);
    expect(luma[0]).toMatchObject({ city: 'Bogotá', countryCode: 'CO', start: '2027-01-15T18:00:00-05:00' });
    expect(luma[1].attendanceMode).toBe('online');
    expect(extraerEventosJsonLd(fixture('eventbrite.html'), 'https://eventbrite.co/lista')[0].start).toBe('2027-02-20');
  });
  it('consulta un detalle cuando la lista solo tiene fecha', async () => {
    const http = { obtenerTexto: async (url: string) => url.endsWith('/feria')
      ? `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: 'Feria local', startDate: '2027-02-20T19:00:00-05:00', url })}</script>`
      : fixture('eventbrite.html') };
    const eventos = await adaptadorJsonLd({ ...fuente, url: 'https://eventbrite.co/lista' }, { http });
    expect(eventos[0].start).toBe('2027-02-20T19:00:00-05:00');
  });
  it('consulta un detalle cuando la lista no trae descripcion', async () => {
    const lista = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: 'Charla de producto', startDate: '2027-02-20T19:00:00-05:00', url: 'https://ejemplo.test/charla' })}</script>`;
    const detalle = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: 'Charla de producto', startDate: '2027-02-20T19:00:00-05:00', url: 'https://ejemplo.test/charla', description: 'Taller para fundadores' })}</script>`;
    const pedidas: string[] = [];
    const http = { obtenerTexto: async (u: string) => { pedidas.push(u); return u.endsWith('/charla') ? detalle : lista; } };
    const eventos = await adaptadorJsonLd(fuente, { http });
    expect(eventos[0].description).toBe('Taller para fundadores');
    expect(pedidas).toEqual([fuente.url, 'https://ejemplo.test/charla']);
    expect(await adaptadorJsonLd({ ...fuente, maxDetailFetches: 0 }, { http })).toMatchObject([{ description: undefined }]);
  });
});
describe('normalizar y deduplicar', () => {
  it('normaliza ciudad, categoria, modalidad y revision', () => {
    expect(normal()).toMatchObject({ cityId: 'bogota', category: 'tecnologia', modality: 'presencial', moderationStatus: 'published' });
    expect(normal({ onlineUrl: 'https://meet.test' }).modality).toBe('hibrido');
    expect(normal({ attendanceMode: 'online' }).modality).toBe('virtual');
    expect(normal({ start: '2027-01-15' }).moderationStatus).toBe('pending_review');
    expect(normal({}, { ...fuente, trustLevel: 'review_required' }).moderationStatus).toBe('pending_review');
    expect(normalizarEvento({ ...crudo, start: '2025-01-01T12:00:00Z' }, fuente, { ahora })).toMatchObject({ ok: false, motivo: 'terminado' });
  });
  it('conserva el organizador real y su enlace seguro', () => {
    expect(normal({ organizerName: 'Comunidad Tech', organizerUrl: 'https://organiza.test/' }).organizingEntity).toEqual({ name: 'Comunidad Tech', url: 'https://organiza.test/' });
    expect(normal({ organizerName: 'Comunidad Tech', organizerUrl: 'javascript:alert(1)' }).organizingEntity).toEqual({ name: 'Comunidad Tech', url: undefined });
  });
  it('compara titulo, ciudad y fecha', () => {
    const e = normal();
    const candidato = { id: 'x', title: 'ENCUENTRO DE TECNOLOGIA - Luma', startDate: e.startDate, cityId: 'bogota', city: 'Bogotá', modality: e.modality, originType: 'native' as const };
    expect(similitudTitulos(e.title, candidato.title)).toBeGreaterThan(0.75);
    expect(buscarDuplicado(e, [candidato])?.id).toBe('x');
    expect(buscarDuplicado(e, [{ ...candidato, cityId: 'medellin' }])).toBeNull();
    expect(buscarDuplicado(e, [{ ...candidato, startDate: new Date(e.startDate.getTime() + 86400000) }])).toBeNull();
    expect(buscarDuplicado(e, [{ ...candidato, title: 'Festival de música' }])).toBeNull();
  });
});
describe('sincronizacion', () => {
  const html = (id: string, hora: string, titulo = 'Encuentro de Tecnología') => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', '@id': id, name: titulo, startDate: hora, url: `https://ejemplo.test/${id}`, location: { '@type': 'Place', address: { addressLocality: 'Bogotá', addressCountry: 'CO' } } })}</script>`;
  it('actualiza por clave y registra duplicado de otra fuente', async () => {
    const repo = crearRepositorioMemoria(); let texto = html('a', '2027-01-15T18:00:00-05:00');
    const http = { obtenerTexto: async () => texto };
    expect((await sincronizarFuente(fuente, { repo, http, ahora })).creados).toBe(1);
    texto = html('a', '2027-01-15T19:00:00-05:00');
    expect((await sincronizarFuente(fuente, { repo, http, ahora })).actualizados).toBe(1);
    texto = html('b', '2027-01-15T19:00:00-05:00');
    expect((await sincronizarFuente({ ...fuente, id: 'dos' }, { repo, http, ahora })).duplicados).toBe(1);
  });
  it('devuelve a la IA un pendiente suyo cuando llega contenido nuevo', async () => {
    const repo = crearRepositorioMemoria(); let texto = html('ia', '2027-01-15T18:00:00-05:00');
    const http = { obtenerTexto: async () => texto };
    const revision = { ...fuente, trustLevel: 'review_required' as const };
    await sincronizarFuente(revision, { repo, http, ahora });
    const [pendiente] = await repo.pendientesSinModerar(5);
    await repo.aplicarModeracionIa(pendiente.id, { decision: 'pending_review', motivo: 'Falta descripcion', confianza: 0.5 });
    expect(await repo.pendientesSinModerar(5)).toHaveLength(0);
    texto = html('ia', '2027-01-15T18:00:00-05:00', 'Encuentro de Tecnología para fundadores');
    await sincronizarFuente(revision, { repo, http, ahora });
    expect(await repo.pendientesSinModerar(5)).toHaveLength(1);
  });
  it('actualiza la entidad organizadora al sincronizar otra vez', async () => {
    const repo = crearRepositorioMemoria();
    let nombre = 'Organizador inicial';
    const http = { obtenerTexto: async () => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', '@id': 'org', name: 'Encuentro de Tecnología', startDate: '2027-01-15T18:00:00-05:00', url: 'https://ejemplo.test/org', organizer: { '@type': 'Organization', name: nombre, url: 'https://organiza.test/' } })}</script>` };
    const primera = await sincronizarFuente(fuente, { repo, http, ahora });
    expect((await repo.buscarPorClave(primera.muestra[0].clave))?.evento?.organizingEntity?.name).toBe(nombre);
    nombre = 'Organizador nuevo';
    expect((await sincronizarFuente(fuente, { repo, http, ahora })).actualizados).toBe(1);
    expect((await repo.buscarPorClave(primera.muestra[0].clave))?.evento?.organizingEntity?.name).toBe(nombre);
  });
  it('dry run conserva base y deduplica dentro de la corrida', async () => {
    const base = crearRepositorioMemoria(), repo = soloLectura(base);
    const http = { obtenerTexto: async () => html('a', '2027-01-15T18:00:00-05:00') };
    const [a, b] = await sincronizarTodas([fuente, { ...fuente, id: 'dos' }], { repo, http, ahora });
    expect(a.creados).toBe(1); expect(b.duplicados).toBe(1);
    expect(await base.buscarPorClave(a.muestra[0].clave)).toBeNull();
  });
});
