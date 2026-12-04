import { createHash } from 'node:crypto';
import type { EventSource } from '../../../types/source';
import type { ClienteHttp, EventoCrudo } from '../tipos';

type Objeto = Record<string, unknown>;
const objeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);
const cadena = (v: unknown): string | undefined => typeof v === 'string' && v.trim() ? v.trim() : undefined;
const primero = (v: unknown): unknown => Array.isArray(v) ? v[0] : v;
const numero = (v: unknown): number | undefined => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v);
function url(v: unknown, base: string): string | undefined { try { return cadena(v) ? new URL(v as string, base).href : undefined; } catch { return undefined; } }
function entidades(s: string): string { return s.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (_, e: string) => {
  const basicas: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  return e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1]?.toLowerCase() === 'x' ? 2 : 1), e[1]?.toLowerCase() === 'x' ? 16 : 10)) : basicas[e.toLowerCase()] ?? `&${e};`;
}); }
function esEvento(tipo: unknown): boolean {
  return (Array.isArray(tipo) ? tipo : [tipo]).some(t => typeof t === 'string' && /(?:^|[/#])(?:[A-Za-z]*Event|Festival)$/.test(t));
}
function convertir(data: Objeto, base: string): EventoCrudo | null {
  const title = cadena(data.name); const start = cadena(data.startDate);
  if (!title || !start) return null;
  const locations = Array.isArray(data.location) ? data.location : [data.location];
  const place = locations.find(l => objeto(l) && !String(l['@type'] ?? '').includes('Virtual'));
  const virtual = locations.find(l => objeto(l) && String(l['@type'] ?? '').includes('Virtual'));
  const p = objeto(place) ? place : {};
  const address = objeto(p.address) ? p.address : {};
  const geo = objeto(p.geo) ? p.geo : {};
  const oferta = primero(data.offers); const o = objeto(oferta) ? oferta : {};
  const org = primero(data.organizer); const organizador = objeto(org) ? org : {};
  const image = primero(data.image); const imagen = objeto(image) ? image.url ?? image.contentUrl : image;
  const eventUrl = url(data.url, base);
  const mode = String(data.eventAttendanceMode ?? '');
  const status = String(data.eventStatus ?? '');
  return { externalId: url(data['@id'], base) ?? eventUrl ?? createHash('sha1').update(title + start).digest('hex'),
    title, start, end: cadena(data.endDate), description: cadena(data.description), url: eventUrl,
    venue: cadena(p.name) ?? (typeof place === 'string' ? place : undefined),
    address: cadena(p.address) ?? ([cadena(address.streetAddress), cadena(address.addressLocality)].filter(Boolean).join(', ') || undefined),
    city: cadena(address.addressLocality), region: cadena(address.addressRegion),
    countryCode: cadena(objeto(address.addressCountry) ? address.addressCountry.name : address.addressCountry),
    latitude: numero(geo.latitude ?? p.latitude), longitude: numero(geo.longitude ?? p.longitude),
    onlineUrl: url(objeto(virtual) ? virtual.url : undefined, base),
    attendanceMode: /MixedEventAttendanceMode/i.test(mode) ? 'mixed' : /OnlineEventAttendanceMode/i.test(mode) ? 'online' : /OfflineEventAttendanceMode/i.test(mode) ? 'offline' : undefined,
    status: /EventCancelled/i.test(status) ? 'cancelled' : /EventPostponed/i.test(status) ? 'postponed' : 'scheduled',
    imageUrl: url(imagen, base), organizerName: cadena(organizador.name), organizerUrl: url(organizador.url, base),
    tags: Array.isArray(data.keywords) ? data.keywords.filter((x): x is string => typeof x === 'string') : cadena(data.keywords)?.split(',').map(x => x.trim()),
    price: numero(o.price), currency: cadena(o.priceCurrency) };
}

export function extraerEventosJsonLd(html: string, urlBase: string): EventoCrudo[] {
  const eventos: EventoCrudo[] = []; const vistos = new Set<string>();
  const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (const match of html.matchAll(scripts)) {
    if (!/\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)/i.test(match[1])) continue;
    let raiz: unknown;
    try { raiz = JSON.parse(match[2]); } catch { try { raiz = JSON.parse(entidades(match[2])); } catch { continue; } }
    const recorrer = (valor: unknown): void => {
      if (Array.isArray(valor)) { valor.forEach(recorrer); return; }
      if (!objeto(valor)) return;
      if (esEvento(valor['@type'])) {
        const evento = convertir(valor, urlBase);
        if (evento && !vistos.has(evento.externalId)) { eventos.push(evento); vistos.add(evento.externalId); }
      }
      for (const [k, v] of Object.entries(valor)) if (k !== 'image' && k !== 'location') recorrer(v);
    };
    recorrer(raiz);
  }
  return eventos;
}

export async function adaptadorJsonLd(fuente: EventSource, ctx: { http: ClienteHttp }): Promise<EventoCrudo[]> {
  const eventos = extraerEventosJsonLd(await ctx.http.obtenerTexto(fuente.url), fuente.url);
  let restantes = fuente.maxDetailFetches ?? 10;
  for (let i = 0; i < eventos.length && restantes > 0; i++) {
    const original = eventos[i];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(original.start) || !original.url) continue;
    restantes--;
    try {
      const detalles = extraerEventosJsonLd(await ctx.http.obtenerTexto(original.url), original.url);
      const detalle = detalles.find(d => d.url === original.url || d.externalId === original.externalId) ?? (detalles.length === 1 ? detalles[0] : undefined);
      if (detalle) eventos[i] = { ...original, ...detalle, externalId: original.externalId };
    } catch { /* Un detalle fallido conserva el evento de la lista. */ }
  }
  return eventos;
}
