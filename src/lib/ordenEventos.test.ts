import { describe, expect, it } from 'vitest';
import { ordenarParaCartelera } from './ordenEventos';

const ahora = Date.parse('2026-12-14T12:00:00Z');
const evento = (id: string, inicio: string, fin: string) => ({
  id,
  startDate: new Date(inicio),
  endDate: new Date(fin),
});

describe('ordenarParaCartelera', () => {
  it('pone los proximos por inicio ascendente antes de los pasados por inicio descendente sin mutar la entrada', () => {
    const events = [
      evento('pasado-antiguo', '2026-10-01T10:00:00Z', '2026-10-01T12:00:00Z'),
      evento('proximo-lejano', '2027-01-01T10:00:00Z', '2027-01-01T12:00:00Z'),
      evento('pasado-reciente', '2026-11-01T10:00:00Z', '2026-11-01T12:00:00Z'),
      evento('proximo-cercano', '2026-12-20T10:00:00Z', '2026-12-20T12:00:00Z'),
    ];

    const ordenados = ordenarParaCartelera(events, ahora);

    expect(ordenados.map((event) => event.id)).toEqual([
      'proximo-cercano', 'proximo-lejano', 'pasado-reciente', 'pasado-antiguo',
    ]);
    expect(ordenados).not.toBe(events);
    expect(events.map((event) => event.id)).toEqual([
      'pasado-antiguo', 'proximo-lejano', 'pasado-reciente', 'proximo-cercano',
    ]);
  });

  it('cuenta un evento en curso y uno que termina ahora como proximos', () => {
    const events = [
      evento('futuro', '2026-12-15T10:00:00Z', '2026-12-15T12:00:00Z'),
      evento('termina-ahora', '2026-12-14T10:00:00Z', '2026-12-14T12:00:00Z'),
      evento('en-curso', '2026-12-13T10:00:00Z', '2026-12-14T13:00:00Z'),
    ];

    expect(ordenarParaCartelera(events, ahora).map((event) => event.id)).toEqual([
      'en-curso', 'termina-ahora', 'futuro',
    ]);
  });

  it('ordena solo pasados del mas reciente al mas antiguo', () => {
    const events = [
      evento('antiguo', '2026-10-01T10:00:00Z', '2026-10-01T12:00:00Z'),
      evento('reciente', '2026-12-01T10:00:00Z', '2026-12-01T12:00:00Z'),
      evento('intermedio', '2026-11-01T10:00:00Z', '2026-11-01T12:00:00Z'),
    ];

    expect(ordenarParaCartelera(events, ahora).map((event) => event.id)).toEqual([
      'reciente', 'intermedio', 'antiguo',
    ]);
  });
});
