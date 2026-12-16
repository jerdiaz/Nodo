import { Timestamp } from 'firebase-admin/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Firestore falso: cuenta cuantas veces se lee el catalogo y deja decidir que
// devuelve cada lectura. Asi se prueba la cache sin red ni credenciales.
const lecturas = vi.hoisted(() => ({ total: 0, siguiente: null as null | (() => Promise<unknown>) }));

function documento(id: string) {
  return {
    id,
    data: () => ({
      slug: id,
      title: id,
      startDate: Timestamp.fromDate(new Date('2027-01-10T15:00:00Z')),
      endDate: Timestamp.fromDate(new Date('2027-01-10T17:00:00Z')),
      organizer: { uid: 'organizador', name: 'Organizador' },
      tags: [],
    }),
  };
}

vi.mock('./server', () => ({
  getAdminDb: () => ({
    collection: () => ({
      orderBy: () => ({
        get: () => {
          lecturas.total += 1;
          const siguiente = lecturas.siguiente;
          lecturas.siguiente = null;
          return siguiente ? siguiente() : Promise.resolve({ docs: [documento('a'), documento('b')] });
        },
      }),
    }),
  }),
}));

vi.mock('./users', () => ({ getUserProfiles: async () => new Map() }));

const { getEvents, invalidarCatalogo } = await import('./events');

describe('cache del catalogo en getEvents', () => {
  beforeEach(() => {
    invalidarCatalogo();
    lecturas.total = 0;
    lecturas.siguiente = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lee Firestore una sola vez para visitas seguidas dentro del minuto', async () => {
    await getEvents();
    await getEvents({ city: 'Bogota' });
    await getEvents({ timeframe: 'upcoming' });

    expect(lecturas.total).toBe(1);
  });

  it('una rafaga de peticiones simultaneas comparte la misma lectura', async () => {
    await Promise.all(Array.from({ length: 50 }, () => getEvents()));

    expect(lecturas.total).toBe(1);
  });

  it('vuelve a leer cuando caduca', async () => {
    const ahora = Date.now();
    await getEvents();

    vi.spyOn(Date, 'now').mockReturnValue(ahora + 61_000);
    await getEvents();

    expect(lecturas.total).toBe(2);
  });

  it('invalidarCatalogo obliga a leer de nuevo en la siguiente peticion', async () => {
    await getEvents();
    invalidarCatalogo();
    await getEvents();

    expect(lecturas.total).toBe(2);
  });

  it('no guarda una lectura que empezo antes de invalidar', async () => {
    let soltar!: () => void;
    lecturas.siguiente = () =>
      new Promise((resolve) => {
        soltar = () => resolve({ docs: [documento('viejo')] });
      });

    const lenta = getEvents();
    invalidarCatalogo();
    soltar();
    await lenta;

    const despues = await getEvents();

    expect(lecturas.total).toBe(2);
    expect(despues.map((evento) => evento.id)).toEqual(['a', 'b']);
  });

  it('no guarda un fallo: la siguiente peticion lo reintenta', async () => {
    lecturas.siguiente = () => Promise.reject(new Error('Firestore caido'));

    await expect(getEvents()).rejects.toThrow('Firestore caido');
    const eventos = await getEvents();

    expect(lecturas.total).toBe(2);
    expect(eventos).toHaveLength(2);
  });

  it('quien llama no puede alterar la copia guardada', async () => {
    const primera = await getEvents();
    primera.reverse();
    primera.pop();

    const segunda = await getEvents();

    expect(segunda.map((evento) => evento.id)).toEqual(['a', 'b']);
    expect(lecturas.total).toBe(1);
  });
});
