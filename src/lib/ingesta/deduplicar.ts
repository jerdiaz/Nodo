import { claveTexto } from '../catalogo/normalizar';
import type { EventModality, EventOriginType } from '../../types/event';
import type { EventoNormalizado } from './tipos';

export interface CandidatoDedupe { id: string; title: string; startDate: Date; cityId?: string; city?: string; modality: EventModality; originType: EventOriginType; clave?: string }
const stop = new Set('de la el en y del los las con para por un una the a of and in at to for on'.split(' '));
function tokens(s: string): string[] { return claveTexto(s).split(/\s+/).filter(t => t && !stop.has(t) && !['luma', 'eventbrite', 'innvita'].includes(t)); }
function dice(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const aa = new Set(a), bb = new Set(b);
  return 2 * [...aa].filter(t => bb.has(t)).length / (aa.size + bb.size);
}
function bigramas(s: string): string[] { const r: string[] = []; for (let i = 0; i < s.length - 1; i++) r.push(s.slice(i, i + 2)); return r; }
export function similitudTitulos(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  return Math.max(dice(ta, tb), dice(bigramas(ta.join(' ')), bigramas(tb.join(' '))));
}
export function esMismoEvento(nuevo: EventoNormalizado, candidato: CandidatoDedupe): boolean {
  const mismaCiudad = (nuevo.cityId && candidato.cityId && nuevo.cityId === candidato.cityId) ||
    (!nuevo.cityId && !candidato.cityId && Boolean(nuevo.city && candidato.city && claveTexto(nuevo.city) === claveTexto(candidato.city))) ||
    (nuevo.modality === 'virtual' && candidato.modality === 'virtual');
  if (!mismaCiudad) return false;
  const delta = Math.abs(nuevo.startDate.getTime() - candidato.startDate.getTime());
  const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: nuevo.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  if (dia(nuevo.startDate) !== dia(candidato.startDate) && delta > 3 * 3600000) return false;
  const similitud = similitudTitulos(nuevo.title, candidato.title);
  return similitud >= 0.75 || (delta <= 30 * 60000 && similitud >= 0.6);
}
export function buscarDuplicado(nuevo: EventoNormalizado, candidatos: CandidatoDedupe[]): CandidatoDedupe | null {
  return candidatos.filter(c => c.clave !== nuevo.clave && esMismoEvento(nuevo, c))
    .sort((a, b) => (b.originType === 'native' ? 1 : 0) - (a.originType === 'native' ? 1 : 0) || similitudTitulos(nuevo.title, b.title) - similitudTitulos(nuevo.title, a.title))[0] ?? null;
}
