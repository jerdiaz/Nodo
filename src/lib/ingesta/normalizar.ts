import { createHash } from 'node:crypto';
import { resolverCiudad } from '../catalogo/ciudades';
import { claveTexto } from '../catalogo/normalizar';
import { inferirCategoria } from '../catalogo/categorias';
import { limpiarEtiquetas } from '../catalogo/etiquetas';
import { slugify } from '../slug';
import { LATAM_COUNTRIES, EVENT_CURRENCIES, type EventCountryCode, type EventCurrency } from '../../types/event';
import type { EventSource } from '../../types/source';
import { localAUtc, parsearFecha, zonaValida } from './fechas';
import type { EventoCrudo, EventoNormalizado } from './tipos';

export type MotivoDescarte = 'sin_titulo' | 'fecha_invalida' | 'terminado' | 'muy_lejano' | 'sin_url' | 'fuera_de_cobertura';
const hash = (s: string) => createHash('sha1').update(s).digest('hex');
function http(s: string | undefined): string | undefined { try { if (!s) return undefined; const u = new URL(s); return ['http:', 'https:'].includes(u.protocol) ? u.href : undefined; } catch { return undefined; } }
function texto(s: string | undefined): string { return (s ?? '').replace(/\s+/g, ' ').trim(); }
function descripcion(s: string | undefined): string {
  return (s ?? '').replace(/<[^>]*>/g, ' ').replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (_, e: string) => {
    const mapa: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1]?.toLowerCase() === 'x' ? 2 : 1), e[1]?.toLowerCase() === 'x' ? 16 : 10)) : mapa[e.toLowerCase()] ?? ' ';
  }).replace(/\s+/g, ' ').trim().slice(0, 3000);
}
function atribucion(fuente: EventSource, url: string): string {
  const hosts = [fuente.url, url].map(s => { try { return new URL(s).hostname.toLowerCase(); } catch { return ''; } });
  if (hosts.some(h => h === 'luma.com' || h.endsWith('.luma.com') || h === 'lu.ma' || h.endsWith('.lu.ma'))) return 'Luma';
  if (hosts.some(h => h.includes('eventbrite'))) return 'Eventbrite';
  if (hosts.some(h => h === 'calendar.google.com')) return 'Google Calendar';
  return fuente.name;
}

// Luma y los LOCATION de iCal repiten en la direccion el nombre del sitio y la
// ciudad ("Parques del Rio, Medellin"), que la ficha ya pinta aparte: sin esto
// salia "Parques del Rio, Parques del Rio, Medellin, Medellin".
function direccionSinRepetir(direccion: string | undefined, yaMostrados: (string | undefined)[]): string | undefined {
  const claves = new Set(yaMostrados.filter((v): v is string => Boolean(v)).flatMap(v => v.split(',')).map(v => claveTexto(v)).filter(Boolean));
  const partes = texto(direccion).split(',').map(parte => parte.trim()).filter(parte => parte && !claves.has(claveTexto(parte)));
  return partes.join(', ') || undefined;
}

export function normalizarEvento(crudo: EventoCrudo, fuente: EventSource, opciones: { ahora: Date }): { ok: true; evento: EventoNormalizado } | { ok: false; motivo: MotivoDescarte } {
  const title = texto(crudo.title).slice(0, 150);
  if (!title) return { ok: false, motivo: 'sin_titulo' };
  const externalUrl = http(crudo.url);
  if (!externalUrl) return { ok: false, motivo: 'sin_url' };
  const lugar = texto(crudo.city || crudo.region);
  const countryCode = crudo.countryCode?.toUpperCase();
  const fragmentos = [crudo.city, crudo.region, crudo.address, crudo.venue]
    .flatMap(valor => valor ? [valor, ...valor.split(',').map(parte => parte.trim()).reverse()] : []);
  const ciudad = fragmentos.map(valor => resolverCiudad(valor, countryCode)).find(Boolean) ?? null;
  const city = ciudad?.name ?? (lugar || undefined);
  const country = (ciudad?.countryCode ?? LATAM_COUNTRIES.find(c => c.code === countryCode)?.code) as EventCountryCode | undefined;
  const presencial = Boolean(crudo.venue || crudo.address || crudo.city || crudo.region);
  const online = Boolean(crudo.onlineUrl);
  const modality = crudo.attendanceMode === 'offline' ? 'presencial' : crudo.attendanceMode === 'online' ? 'virtual' : crudo.attendanceMode === 'mixed' ? 'hibrido' : presencial && online ? 'hibrido' : presencial ? 'presencial' : 'virtual';
  if (modality !== 'virtual' && countryCode && !LATAM_COUNTRIES.some(c => c.code === countryCode)) return { ok: false, motivo: 'fuera_de_cobertura' };
  const timezone = crudo.timezone && zonaValida(crudo.timezone) ? crudo.timezone : ciudad?.timezone ?? 'America/Bogota';
  const startDate = parsearFecha(crudo.start, { timezone, floating: crudo.floating, allDay: crudo.allDay });
  if (!Number.isFinite(startDate.getTime())) return { ok: false, motivo: 'fecha_invalida' };
  if (startDate.getTime() > opciones.ahora.getTime() + 365 * 86400000) return { ok: false, motivo: 'muy_lejano' };
  let endDate = crudo.end ? parsearFecha(crudo.end, { timezone, floating: crudo.floating, allDay: crudo.allDay }) : new Date(NaN);
  if (!Number.isFinite(endDate.getTime()) || endDate <= startDate) {
    if (crudo.allDay || /^\d{4}-\d{2}-\d{2}$/.test(crudo.start)) {
      const [y, m, d] = crudo.start.slice(0, 10).split('-').map(Number);
      const siguiente = new Date(Date.UTC(y, m - 1, d + 1));
      endDate = localAUtc(siguiente.getUTCFullYear(), siguiente.getUTCMonth() + 1, siguiente.getUTCDate(), 0, 0, 0, timezone);
    } else endDate = new Date(startDate.getTime() + 2 * 3600000);
  }
  if (endDate <= opciones.ahora) return { ok: false, motivo: 'terminado' };
  const avisos: string[] = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(crudo.start)) avisos.push('sin_hora');
  if (crudo.recurrente) avisos.push('recurrente');
  if (modality !== 'virtual' && !ciudad) avisos.push('ciudad_desconocida');
  const description = descripcion(crudo.description);
  const tags = limpiarEtiquetas(crudo.tags ?? []);
  const clave = `${fuente.id}__${hash(crudo.externalId).slice(0, 16)}`;
  const precio = typeof crudo.price === 'number' && Number.isFinite(crudo.price) && crudo.price >= 0 ? crudo.price : undefined;
  const currency = precio !== undefined ? EVENT_CURRENCIES.find(c => c === crudo.currency?.toUpperCase()) as EventCurrency | undefined : undefined;
  return { ok: true, evento: { clave, avisos, slug: `${slugify(title) || 'evento'}-${hash(clave).slice(0, 6)}`, title, description,
    modality, city, cityId: ciudad?.id, country, venue: texto(crudo.venue) || undefined, address: direccionSinRepetir(crudo.address, [crudo.venue, city, crudo.region]),
    latitude: crudo.latitude, longitude: crudo.longitude, startDate, endDate, timezone, tags,
    category: inferirCategoria({ title, description, tags }), bannerUrl: http(crudo.imageUrl), price: precio, currency,
    originType: 'external', moderationStatus: fuente.trustLevel === 'trusted' && avisos.length === 0 ? 'published' : 'pending_review',
    sourceId: fuente.id, sourceName: fuente.name, externalId: crudo.externalId, externalUrl,
    sourceAttribution: atribucion(fuente, externalUrl), cancelled: crudo.status === 'cancelled',
    organizingEntity: texto(crudo.organizerName) ? { name: texto(crudo.organizerName), url: http(crudo.organizerUrl) } : undefined } };
}
