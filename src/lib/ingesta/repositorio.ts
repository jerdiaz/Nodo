import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { ORGANIZADOR_EXTERNO_UID } from '../../types/event';
import type { EventoNormalizado } from './tipos';
import type { CandidatoDedupe } from './deduplicar';

export interface RegistroClave { eventId: string; moderationStatus?: string; duplicadoDe?: boolean; evento?: Partial<EventoNormalizado> }
export interface RepositorioIngesta {
  buscarPorClave(clave: string): Promise<RegistroClave | null>;
  candidatosEntre(desde: Date, hasta: Date): Promise<CandidatoDedupe[]>;
  crear(evento: EventoNormalizado): Promise<{ eventId: string }>;
  actualizar(eventId: string, cambios: Partial<EventoNormalizado>): Promise<void>;
  registrarDuplicado(clave: string, eventId: string, sourceId?: string, externalId?: string): Promise<void>;
}
const camposFecha = new Set(['startDate', 'endDate']);
function limpio(evento: Partial<EventoNormalizado>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(evento).filter(([k, v]) => v !== undefined && k !== 'clave' && k !== 'avisos')
    .map(([k, v]) => [k, camposFecha.has(k) && v instanceof Date ? Timestamp.fromDate(v) : v]));
}
function desdeDoc(data: Record<string, unknown>): Partial<EventoNormalizado> {
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, camposFecha.has(k) && v instanceof Timestamp ? v.toDate() : v])) as Partial<EventoNormalizado>;
}
export function crearRepositorioFirestore(db: Firestore, ahora: () => Date = () => new Date()): RepositorioIngesta {
  const eventos = db.collection('events'), claves = db.collection('event_external_keys');
  return {
    async buscarPorClave(clave) {
      const snap = await claves.doc(clave).get(); if (!snap.exists) return null;
      const data = snap.data()!; const eventId = String(data.eventId);
      if (data.duplicadoDe) return { eventId, duplicadoDe: true };
      const evento = await eventos.doc(eventId).get();
      return { eventId, moderationStatus: evento.data()?.moderationStatus, evento: desdeDoc(evento.data() ?? {}) };
    },
    async candidatosEntre(desde, hasta) {
      const snap = await eventos.where('startDate', '>=', Timestamp.fromDate(desde)).where('startDate', '<=', Timestamp.fromDate(hasta)).get();
      return snap.docs.map(doc => { const d = doc.data(); return { id: doc.id, title: d.title, startDate: (d.startDate as Timestamp).toDate(), cityId: d.cityId, city: d.city, modality: d.modality, originType: d.originType ?? 'native', clave: d.sourceId && d.externalId ? `${d.sourceId}__${createHash('sha1').update(String(d.externalId)).digest('hex').slice(0, 16)}` : undefined }; });
    },
    async crear(evento) {
      return db.runTransaction(async tx => {
        const refClave = claves.doc(evento.clave);
        const claveActual = await tx.get(refClave);
        if (claveActual.exists) throw new Error(`Clave externa existente: ${evento.clave}`);
        let slug = evento.slug; let ref = eventos.doc(slug); let indice = 2;
        while ((await tx.get(ref)).exists) { slug = `${evento.slug}-${indice++}`; ref = eventos.doc(slug); }
        const marca = Timestamp.fromDate(ahora());
        tx.create(refClave, { eventId: slug, sourceId: evento.sourceId, externalId: evento.externalId, duplicadoDe: false, createdAt: marca });
        tx.create(ref, { ...limpio(evento), slug, organizer: { uid: ORGANIZADOR_EXTERNO_UID, name: evento.sourceAttribution }, rsvpCount: 0, createdAt: marca, updatedAt: marca, lastSeenAt: marca });
        return { eventId: slug };
      });
    },
    async actualizar(eventId, cambios) {
      const marca = Timestamp.fromDate(ahora());
      // Un organizador ausente en la fuente debe borrar el dato anterior.
      const borrados = Object.fromEntries(Object.entries(cambios).filter(([, valor]) => valor === undefined).map(([campo]) => [campo, FieldValue.delete()]));
      await eventos.doc(eventId).update({ ...limpio(cambios), ...borrados, updatedAt: marca, lastSeenAt: marca });
    },
    async registrarDuplicado(clave, eventId, sourceId, externalId) {
      await claves.doc(clave).create({ eventId, sourceId: sourceId ?? '', externalId: externalId ?? '', duplicadoDe: true, createdAt: Timestamp.fromDate(ahora()) });
    },
  };
}

export function crearRepositorioMemoria(semilla: { eventos?: EventoNormalizado[]; candidatos?: CandidatoDedupe[] } = {}): RepositorioIngesta {
  const registros = new Map<string, RegistroClave>();
  const eventos = new Map<string, EventoNormalizado>();
  const candidatos = [...(semilla.candidatos ?? [])];
  for (const evento of semilla.eventos ?? []) { eventos.set(evento.slug, { ...evento }); registros.set(evento.clave, { eventId: evento.slug, moderationStatus: evento.moderationStatus }); }
  return {
    async buscarPorClave(clave) { const r = registros.get(clave); return r ? { ...r, evento: eventos.get(r.eventId) } : null; },
    async candidatosEntre(desde, hasta) { return [...candidatos, ...[...eventos.values()].map(e => ({ id: e.slug, title: e.title, startDate: e.startDate, cityId: e.cityId, city: e.city, modality: e.modality, originType: e.originType, clave: e.clave }))].filter(c => c.startDate >= desde && c.startDate <= hasta); },
    async crear(evento) { let id = evento.slug, n = 2; while (eventos.has(id)) id = `${evento.slug}-${n++}`; eventos.set(id, { ...evento, slug: id }); registros.set(evento.clave, { eventId: id, moderationStatus: evento.moderationStatus }); return { eventId: id }; },
    async actualizar(eventId, cambios) { const previo = eventos.get(eventId); if (previo) eventos.set(eventId, { ...previo, ...cambios }); },
    async registrarDuplicado(clave, eventId) { registros.set(clave, { eventId, duplicadoDe: true }); },
  };
}

export function soloLectura(base: RepositorioIngesta): RepositorioIngesta {
  const virtual = crearRepositorioMemoria();
  const cambiosVirtuales = new Map<string, Partial<EventoNormalizado>>();
  const idsVirtuales = new Set<string>();
  return {
    async buscarPorClave(clave) {
      const creado = await virtual.buscarPorClave(clave);
      if (creado) return creado;
      const guardado = await base.buscarPorClave(clave);
      return guardado ? { ...guardado, evento: { ...guardado.evento, ...cambiosVirtuales.get(guardado.eventId) } } : null;
    },
    async candidatosEntre(desde, hasta) {
      const reales = await base.candidatosEntre(new Date(desde.getTime() - 86400000), new Date(hasta.getTime() + 86400000));
      return [...reales.map(c => ({ ...c, ...cambiosVirtuales.get(c.id) })).filter(c => c.startDate >= desde && c.startDate <= hasta), ...await virtual.candidatosEntre(desde, hasta)];
    },
    async crear(evento) { const creado = await virtual.crear(evento); idsVirtuales.add(creado.eventId); return creado; },
    async actualizar(id, cambios) {
      if (idsVirtuales.has(id)) await virtual.actualizar(id, cambios);
      else cambiosVirtuales.set(id, { ...cambiosVirtuales.get(id), ...cambios });
    },
    registrarDuplicado: (clave, id) => virtual.registrarDuplicado(clave, id),
  };
}
