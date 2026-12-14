import { describe, expect, it } from 'vitest';
import { crearModeradorIa, type EventoParaModerar } from './moderarIa';
import { moderarPendientes } from './moderarPendientes';
import { crearRepositorioMemoria, soloLectura } from './repositorio';
import { normalizarEvento } from './normalizar';
import type { EventSource } from '../../types/source';

const evento: EventoParaModerar = { title: 'Taller de startups', description: 'Aprende a emprender', startDate: new Date('2027-01-15T23:00:00Z'), timezone: 'America/Bogota', modality: 'virtual', tags: [], avisos: [] };
const respuesta = (decision: string, confianza = 0.9, motivo = 'Evento pertinente') => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ decision, motivo, confianza }) } }] }), { status: 200 });
const fetchFalso = (response: Response): typeof fetch => (async () => response) as typeof fetch;

describe('moderador IA', () => {
  it('interpreta la respuesta y envia el contrato de Meta', async () => {
    let solicitud: RequestInit | undefined;
    const moderador = crearModeradorIa({ apiKey: 'prueba', fetchImpl: (async (_url, init) => { solicitud = init; return respuesta('published'); }) as typeof fetch });
    expect(await moderador.moderar(evento)).toEqual({ decision: 'published', motivo: 'Evento pertinente', confianza: 0.9 });
    expect(solicitud?.headers).toMatchObject({ Authorization: 'Bearer prueba' });
    const body = JSON.parse(String(solicitud?.body));
    expect(body.model).toBe('muse-spark-1.3-contributor');
    expect(body.max_completion_tokens).toBe(2000);
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
  });
  it('deja en revision una decision de baja confianza', async () => {
    const decision = await crearModeradorIa({ apiKey: 'x', fetchImpl: fetchFalso(respuesta('rejected', 0.5)) }).moderar(evento);
    expect(decision?.decision).toBe('pending_review');
    expect(decision?.motivo).toMatch(/^Baja confianza:/);
  });
  it('no publica un evento sin hora', async () => {
    const decision = await crearModeradorIa({ apiKey: 'x', fetchImpl: fetchFalso(respuesta('published')) }).moderar({ ...evento, avisos: ['sin_hora'] });
    expect(decision?.decision).toBe('pending_review');
    expect(decision?.motivo).toContain('sin_hora');
  });
  it('devuelve null ante HTTP, contenido ausente, JSON roto o enum invalido', async () => {
    const fallos = [new Response('', { status: 500 }), new Response(JSON.stringify({ choices: [{ message: { content: null } }] })),
      new Response(JSON.stringify({ choices: [{ message: { content: '{' } }] })), respuesta('otro')];
    for (const response of fallos) expect(await crearModeradorIa({ apiKey: 'x', fetchImpl: fetchFalso(response) }).moderar(evento)).toBeNull();
  });
});

const fuente: EventSource = { id: 'prueba', name: 'Prueba', type: 'json_ld', url: 'https://ejemplo.test', trustLevel: 'review_required', isActive: true };
function semilla(id: string, fecha: string, moderatedBy?: 'ia' | 'admin') {
  const resultado = normalizarEvento({ externalId: id, title: `Taller ${id}`, description: 'Formacion', start: fecha, url: `https://ejemplo.test/${id}`, attendanceMode: 'online' }, fuente, { ahora: new Date('2026-12-01') });
  if (!resultado.ok) throw new Error(resultado.motivo);
  return { ...resultado.evento, moderatedBy };
}

describe('pendientes', () => {
  it('omite la decision humana, respeta limite y aplica la IA', async () => {
    const a = semilla('a', '2027-01-01T10:00:00Z');
    const b = semilla('b', '2027-01-02T10:00:00Z', 'admin');
    const c = semilla('c', '2027-01-03T10:00:00Z');
    const repo = crearRepositorioMemoria({ eventos: [a, b, c] });
    const resumen = await moderarPendientes({ repo, limite: 1, moderador: { moderar: async () => ({ decision: 'published', motivo: 'Pertinente', confianza: 0.9 }) } });
    expect(resumen.revisados).toBe(1);
    expect(resumen.publicados).toBe(1);
    expect((await repo.buscarPorClave(a.clave))?.moderationStatus).toBe('published');
    expect(await repo.pendientesSinModerar(5)).toHaveLength(1);
  });
  it('soloLectura consulta pendientes reales sin escribir en la base', async () => {
    const a = semilla('a', '2027-01-01T10:00:00Z');
    const base = crearRepositorioMemoria({ eventos: [a] });
    const repo = soloLectura(base);
    await moderarPendientes({ repo, moderador: { moderar: async () => ({ decision: 'rejected', motivo: 'No pertinente', confianza: 0.9 }) } });
    expect((await base.buscarPorClave(a.clave))?.moderationStatus).toBe('pending_review');
    expect(await repo.pendientesSinModerar(5)).toHaveLength(0);
  });
});

describe('reapertura de rechazos de la IA', () => {
  it('reabre solo los eventos externos rechazados por la IA y limpia la decision anterior', async () => {
    const ia = { ...semilla('ia', '2027-01-01T10:00:00Z', 'ia'), moderationStatus: 'rejected' as const,
      moderationReason: 'Criterio anterior', moderatedAt: new Date('2026-12-01') };
    const admin = { ...semilla('admin', '2027-01-02T10:00:00Z', 'admin'), moderationStatus: 'rejected' as const };
    const repo = crearRepositorioMemoria({ eventos: [ia, admin] });
    expect(await repo.reabrirRechazadosIa()).toBe(1);
    expect(await repo.reabrirRechazadosIa()).toBe(0);
    expect((await repo.buscarPorClave(ia.clave))?.evento).toMatchObject({ moderationStatus: 'pending_review' });
    expect((await repo.buscarPorClave(ia.clave))?.evento).not.toHaveProperty('moderatedBy');
    expect((await repo.buscarPorClave(ia.clave))?.evento).not.toHaveProperty('moderationReason');
    expect((await repo.buscarPorClave(ia.clave))?.evento).not.toHaveProperty('moderatedAt');
    expect((await repo.buscarPorClave(admin.clave))?.evento).toMatchObject({ moderationStatus: 'rejected', moderatedBy: 'admin' });
    expect(await repo.pendientesSinModerar(5)).toHaveLength(1);
  });

  it('soloLectura reabre y modera en el virtual sin escribir en la base', async () => {
    const ia = { ...semilla('ia', '2027-01-01T10:00:00Z', 'ia'), moderationStatus: 'rejected' as const };
    const admin = { ...semilla('admin', '2027-01-02T10:00:00Z', 'admin'), moderationStatus: 'rejected' as const };
    const base = crearRepositorioMemoria({ eventos: [ia, admin] });
    const repo = soloLectura(base);
    expect(await repo.reabrirRechazadosIa()).toBe(1);
    expect(await repo.reabrirRechazadosIa()).toBe(0);
    expect((await repo.buscarPorClave(ia.clave))?.moderationStatus).toBe('pending_review');
    expect(await repo.pendientesSinModerar(5)).toHaveLength(1);
    const resumen = await moderarPendientes({ repo, moderador: { moderar: async () => ({ decision: 'published', motivo: 'Evento real', confianza: 0.9 }) } });
    expect(resumen.publicados).toBe(1);
    expect(await repo.pendientesSinModerar(5)).toHaveLength(0);
    expect((await base.buscarPorClave(ia.clave))?.evento).toMatchObject({ moderationStatus: 'rejected', moderatedBy: 'ia' });
    expect((await base.buscarPorClave(admin.clave))?.evento).toMatchObject({ moderationStatus: 'rejected', moderatedBy: 'admin' });
  });
});
