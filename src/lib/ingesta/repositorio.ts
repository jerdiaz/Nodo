import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { ORGANIZADOR_EXTERNO_UID } from '../../types/event';
import type { EventoNormalizado } from './tipos';
import type { CandidatoDedupe } from './deduplicar';
import type { DecisionIa, EventoParaModerar } from './moderarIa';

export interface PendienteIa { id: string; evento: EventoParaModerar }

export interface RegistroClave { eventId: string; moderationStatus?: string; duplicadoDe?: boolean; evento?: Partial<EventoNormalizado> }
export interface RepositorioIngesta {
  buscarPorClave(clave: string): Promise<RegistroClave | null>;
  candidatosEntre(desde: Date, hasta: Date): Promise<CandidatoDedupe[]>;
  crear(evento: EventoNormalizado): Promise<{ eventId: string }>;
  actualizar(eventId: string, cambios: Partial<EventoNormalizado>): Promise<void>;
  registrarDuplicado(clave: string, eventId: string, sourceId?: string, externalId?: string): Promise<void>;
  pendientesSinModerar(limite: number): Promise<PendienteIa[]>;
  rechazadosIa(limite: number): Promise<PendienteIa[]>;
  reabrirRechazadosIa(limite?: number): Promise<number>;
  aplicarModeracionIa(eventId: string, decision: DecisionIa): Promise<boolean>;
}
const camposFecha = new Set(['startDate', 'endDate']);
function limpio(evento: Partial<EventoNormalizado>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(evento).filter(([k, v]) => v !== undefined && k !== 'clave')
    .map(([k, v]) => [k === 'avisos' ? 'ingestaAvisos' : k, camposFecha.has(k) && v instanceof Date ? Timestamp.fromDate(v) : v]));
}
function desdeDoc(data: Record<string, unknown>): Partial<EventoNormalizado> {
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k === 'ingestaAvisos' ? 'avisos' : k, camposFecha.has(k) && v instanceof Timestamp ? v.toDate() : v])) as Partial<EventoNormalizado>;
}
function paraModerar(data: Record<string, any>): EventoParaModerar {
  return { title: data.title, description: data.description ?? '', startDate: data.startDate instanceof Timestamp ? data.startDate.toDate() : data.startDate,
    timezone: data.timezone ?? 'America/Bogota', city: data.city, country: data.country, modality: data.modality, venue: data.venue,
    sourceAttribution: data.sourceAttribution, organizingEntity: data.organizingEntity, tags: data.tags ?? [], category: data.category,
    externalUrl: data.externalUrl, avisos: data.ingestaAvisos ?? data.avisos ?? [] };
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
      const borrados = Object.fromEntries(Object.entries(cambios).filter(([, valor]) => valor === undefined).map(([campo]) => [campo === 'avisos' ? 'ingestaAvisos' : campo, FieldValue.delete()]));
      await eventos.doc(eventId).update({ ...limpio(cambios), ...borrados, updatedAt: marca, lastSeenAt: marca });
    },
    async registrarDuplicado(clave, eventId, sourceId, externalId) {
      await claves.doc(clave).create({ eventId, sourceId: sourceId ?? '', externalId: externalId ?? '', duplicadoDe: true, createdAt: Timestamp.fromDate(ahora()) });
    },
    async pendientesSinModerar(limite) {
      const snap = await eventos.where('moderationStatus', '==', 'pending_review').get();
      return snap.docs.filter(doc => { const d = doc.data(); return d.originType === 'external' && !d.moderatedBy; })
        .sort((a, b) => (a.data().startDate as Timestamp).toMillis() - (b.data().startDate as Timestamp).toMillis())
        .slice(0, limite).map(doc => ({ id: doc.id, evento: paraModerar(doc.data()) }));
    },
    async rechazadosIa(limite) {
      const snap = await eventos.where('moderationStatus', '==', 'rejected').get();
      return snap.docs.filter(doc => { const d = doc.data(); return d.originType === 'external' && d.moderatedBy === 'ia'; })
        .slice(0, limite).map(doc => ({ id: doc.id, evento: paraModerar(doc.data()) }));
    },
    async reabrirRechazadosIa(limite = 200) {
      const rechazados = await this.rechazadosIa(limite);
      let reabiertos = 0;
      for (const { id } of rechazados) {
        const ref = eventos.doc(id);
        if (await db.runTransaction(async tx => {
          const snap = await tx.get(ref);
          const data = snap.data();
          // Releer evita borrar una decision del admin tomada despues de la consulta.
          if (!data || data.originType !== 'external' || data.moderationStatus !== 'rejected' || data.moderatedBy !== 'ia') return false;
          tx.update(ref, { moderationStatus: 'pending_review', moderatedBy: FieldValue.delete(), moderationReason: FieldValue.delete(), moderatedAt: FieldValue.delete() });
          return true;
        })) reabiertos++;
      }
      return reabiertos;
    },
    async aplicarModeracionIa(eventId, decision) {
      const ref = eventos.doc(eventId);
      return db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        const data = snap.data();
        // La lectura dentro de la transaccion impide pisar una decision humana concurrente.
        if (!data || data.originType !== 'external' || data.moderationStatus !== 'pending_review' || data.moderatedBy) return false;
        tx.update(ref, { moderationStatus: decision.decision, moderatedBy: 'ia', moderationReason: decision.motivo, moderatedAt: Timestamp.fromDate(ahora()) });
        return true;
      });
    },
  };
}

export function crearRepositorioMemoria(semilla: { eventos?: (EventoNormalizado & { moderatedBy?: 'ia' | 'admin' })[]; candidatos?: CandidatoDedupe[] } = {}): RepositorioIngesta {
  const registros = new Map<string, RegistroClave>();
  const eventos = new Map<string, EventoNormalizado & { moderatedBy?: 'ia' | 'admin'; moderationReason?: string; moderatedAt?: Date }>();
  const candidatos = [...(semilla.candidatos ?? [])];
  for (const evento of semilla.eventos ?? []) { eventos.set(evento.slug, { ...evento }); registros.set(evento.clave, { eventId: evento.slug, moderationStatus: evento.moderationStatus }); }
  return {
    async buscarPorClave(clave) { const r = registros.get(clave); return r ? { ...r, moderationStatus: eventos.get(r.eventId)?.moderationStatus ?? r.moderationStatus, evento: eventos.get(r.eventId) } : null; },
    async candidatosEntre(desde, hasta) { return [...candidatos, ...[...eventos.values()].map(e => ({ id: e.slug, title: e.title, startDate: e.startDate, cityId: e.cityId, city: e.city, modality: e.modality, originType: e.originType, clave: e.clave }))].filter(c => c.startDate >= desde && c.startDate <= hasta); },
    async crear(evento) { let id = evento.slug, n = 2; while (eventos.has(id)) id = `${evento.slug}-${n++}`; eventos.set(id, { ...evento, slug: id }); registros.set(evento.clave, { eventId: id, moderationStatus: evento.moderationStatus }); return { eventId: id }; },
    async actualizar(eventId, cambios) { const previo = eventos.get(eventId); if (previo) eventos.set(eventId, { ...previo, ...cambios }); },
    async registrarDuplicado(clave, eventId) { registros.set(clave, { eventId, duplicadoDe: true }); },
    async pendientesSinModerar(limite) { return [...eventos.values()].filter(e => e.originType === 'external' && e.moderationStatus === 'pending_review' && !e.moderatedBy)
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime()).slice(0, limite).map(e => ({ id: e.slug, evento: paraModerar(e) })); },
    async rechazadosIa(limite) { return [...eventos.values()].filter(e => e.originType === 'external' && e.moderationStatus === 'rejected' && e.moderatedBy === 'ia')
      .slice(0, limite).map(e => ({ id: e.slug, evento: paraModerar(e) })); },
    async reabrirRechazadosIa(limite = 200) {
      const rechazados = await this.rechazadosIa(limite);
      for (const { id } of rechazados) {
        const evento = eventos.get(id)!;
        const { moderatedBy, moderationReason, moderatedAt, ...resto } = evento;
        eventos.set(id, { ...resto, moderationStatus: 'pending_review' });
      }
      return rechazados.length;
    },
    async aplicarModeracionIa(eventId, decision) {
      const e = eventos.get(eventId);
      if (!e || e.originType !== 'external' || e.moderationStatus !== 'pending_review' || e.moderatedBy) return false;
      eventos.set(eventId, { ...e, moderationStatus: decision.decision, moderatedBy: 'ia', moderationReason: decision.motivo, moderatedAt: new Date() });
      return true;
    },
  };
}

export function soloLectura(base: RepositorioIngesta): RepositorioIngesta {
  const virtual = crearRepositorioMemoria();
  const cambiosVirtuales = new Map<string, Partial<EventoNormalizado>>();
  const idsVirtuales = new Set<string>();
  const moderados = new Set<string>();
  const reabiertos = new Map<string, PendienteIa>();
  return {
    async buscarPorClave(clave) {
      const creado = await virtual.buscarPorClave(clave);
      if (creado) return creado;
      const guardado = await base.buscarPorClave(clave);
      return guardado ? { ...guardado, moderationStatus: reabiertos.has(guardado.eventId) ? 'pending_review' : guardado.moderationStatus,
        evento: { ...guardado.evento, ...cambiosVirtuales.get(guardado.eventId), ...(reabiertos.has(guardado.eventId) ? { moderationStatus: 'pending_review' as const, moderatedBy: undefined, moderationReason: undefined, moderatedAt: undefined } : {}) } } : null;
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
    async rechazadosIa(limite) { return (await base.rechazadosIa(limite + reabiertos.size)).filter(e => !reabiertos.has(e.id)).slice(0, limite); },
    async reabrirRechazadosIa(limite = 200) {
      const rechazados = await this.rechazadosIa(limite);
      for (const pendiente of rechazados) reabiertos.set(pendiente.id, pendiente);
      return rechazados.length;
    },
    async pendientesSinModerar(limite) {
      const reales = await base.pendientesSinModerar(limite + moderados.size);
      const simulados = await virtual.pendientesSinModerar(limite);
      return [...reales, ...reabiertos.values(), ...simulados].filter(e => !moderados.has(e.id))
        .sort((a, b) => a.evento.startDate.getTime() - b.evento.startDate.getTime()).slice(0, limite);
    },
    async aplicarModeracionIa(id, decision) {
      if (idsVirtuales.has(id)) return virtual.aplicarModeracionIa(id, decision);
      if (moderados.has(id)) return false;
      moderados.add(id);
      return true;
    },
  };
}
