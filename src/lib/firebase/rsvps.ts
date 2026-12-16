import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './server';
import { getEmailsByUid, getUserProfiles } from './users';
import { invalidarCatalogo } from './events';
import type { NodoEvent } from '../../types/event';
import type { UserProfile } from '../../types/profile';

export interface RsvpInfo {
  count: number;
  attending: boolean;
  // Solo significa algo en eventos de pago. Lo marca quien organiza cuando
  // recibe el dinero; hasta entonces la asistencia existe pero el enlace de
  // reunion no se entrega.
  pagoConfirmado: boolean;
}

function rsvpsCollection(eventId: string) {
  return getAdminDb().collection('events').doc(eventId).collection('rsvps');
}

// A qué eventos, de una lista ya cargada, asiste este usuario.
//
// Lo natural seria db.collectionGroup('rsvps').where('uid','==',uid), pero esa
// consulta exige un indice COLLECTION_GROUP_ASC sobre rsvps.uid que el
// proyecto no tiene (comprobado: devuelve FAILED_PRECONDITION). Se resuelve
// con una lectura directa por evento, en la misma linea que el resto del
// repo, que evita a proposito depender de indices inexistentes.
export async function getAttendedEventIds(uid: string, eventIds: string[]): Promise<Set<string>> {
  const results = await Promise.all(
    eventIds.map(async (eventId) => {
      try {
        const doc = await rsvpsCollection(eventId).doc(uid).get();
        return doc.exists ? eventId : null;
      } catch {
        return null;
      }
    }),
  );

  return new Set(results.filter((eventId): eventId is string => eventId !== null));
}

// Solo los uids de quienes confirmaron. listDocuments() devuelve referencias y
// no datos, asi que no se paga una lectura por asistente: el uid es el id del
// documento. Lo usan el correo y los avisos de la campana, que necesitan la
// lista pero no lo que hay dentro.
export async function getRsvpUids(eventId: string): Promise<string[]> {
  const referencias = await rsvpsCollection(eventId).listDocuments();
  return referencias.map((referencia) => referencia.id);
}

export interface RsvpEntry {
  uid: string;
  // Cuando confirmo. Es null en un documento sin marca de tiempo, que hoy no
  // deberia existir: setRsvp es el unico que escribe aqui.
  createdAt: Date | null;
  pagoConfirmado: boolean;
}

// Quienes han confirmado, en orden de llegada y como mucho `max`. Devuelve el
// uid y la fecha, no el perfil: cruzarlos lo hace getUserProfiles en un solo
// getAll(), y asi quien llame decide a quien mas mete en ese mismo viaje.
//
// El orden por createdAt no necesita indice compuesto -es un campo suelto de
// una subcoleccion, que Firestore indexa por su cuenta- pero si deja fuera
// cualquier documento que no lo tenga. Hoy no puede haberlos: setRsvp es el
// unico que escribe aqui y siempre pone serverTimestamp.
export async function getRsvpEntries(eventId: string, max: number): Promise<RsvpEntry[]> {
  const snapshot = await rsvpsCollection(eventId).orderBy('createdAt', 'asc').limit(max).get();

  return snapshot.docs.map((doc) => {
    const createdAt = doc.data()?.createdAt;

    return {
      uid: doc.id,
      createdAt: createdAt instanceof Timestamp ? createdAt.toDate() : null,
      pagoConfirmado: doc.data()?.pagoConfirmado === true,
    };
  });
}

// Un evento de pago se cuadra por fuera: la asistencia es una reserva hasta
// que quien organiza confirma el pago.
export function esEventoDePago(event: Pick<NodoEvent, 'price'>): boolean {
  return typeof event.price === 'number' && event.price > 0;
}

export interface Asistente {
  perfil: UserProfile;
  nombre: string;
  confirmadoEl: Date | null;
  correo: string | null;
  pagoConfirmado: boolean;
}

// La lista que ve quien organiza, en orden de llegada: la pagina de
// asistentes y la descarga en Excel salen de aqui, para que las dos entreguen
// los mismos datos. Correo y celular van en cualquier evento, gratuito o de
// pago, y asi lo dice la pagina de Privacidad: quien organiza necesita poder
// escribirle a quien va.
//
// Quien confirmo pero ya no tiene perfil (cuenta eliminada) se cae de la
// lista: no hay nada que enseñar de esa fila.
export async function getAsistentes(
  event: Pick<NodoEvent, 'id' | 'price'>,
  max: number,
): Promise<Asistente[]> {
  const entradas = await getRsvpEntries(event.id, max);
  const uids = entradas.map((entrada) => entrada.uid);
  const [perfiles, correos] = await Promise.all([getUserProfiles(uids), getEmailsByUid(uids)]);

  return entradas.flatMap((entrada) => {
    const perfil = perfiles.get(entrada.uid);

    if (!perfil) {
      return [];
    }

    return [
      {
        perfil,
        nombre: [perfil.firstName, perfil.lastName].filter(Boolean).join(' ') || 'Sin nombre',
        confirmadoEl: entrada.createdAt,
        correo: correos.get(perfil.uid) ?? null,
        pagoConfirmado: entrada.pagoConfirmado,
      },
    ];
  });
}

export interface AsistenteAdmin {
  uid: string;
  nombre: string;
  username: string | null;
  avatarUrl: string | null;
  email: string | null;
  telefono: string | null;
  verification: UserProfile['verification'] | null;
  admin: boolean;
  blocked: boolean;
  confirmadoEl: Date | null;
  pagoConfirmado: boolean;
}

// La lista del panel de administracion. A diferencia de getAsistentes(), no
// descarta a quien ya no tiene perfil -sale como "Cuenta eliminada"-, porque
// el admin revisa el estado real de la coleccion. Correo y celular, como en la
// lista de quien organiza. La tabla del panel y su descarga en Excel salen de
// aqui.
export async function getAsistentesAdmin(event: Pick<NodoEvent, 'id' | 'price'>): Promise<AsistenteAdmin[]> {
  const snapshot = await rsvpsCollection(event.id).orderBy('createdAt', 'asc').get();
  const uids = snapshot.docs.map((doc) => doc.id);
  const [perfiles, correos] = await Promise.all([getUserProfiles(uids), getEmailsByUid(uids)]);
  return snapshot.docs.map((doc) => {
    const perfil = perfiles.get(doc.id);
    const creado = doc.data()?.createdAt;

    return {
      uid: doc.id,
      nombre: perfil
        ? [perfil.firstName, perfil.lastName].filter(Boolean).join(' ') || 'Sin nombre'
        : 'Cuenta eliminada',
      username: perfil?.username ?? null,
      avatarUrl: perfil?.avatarUrl ?? null,
      email: correos.get(doc.id) ?? null,
      telefono: perfil?.phone ?? null,
      verification: perfil?.verification ?? null,
      admin: perfil?.admin === true,
      blocked: perfil?.blocked === true,
      confirmadoEl: creado instanceof Timestamp ? creado.toDate() : null,
      pagoConfirmado: doc.data()?.pagoConfirmado === true,
    };
  });
}

export const SIN_ASISTENCIA = 'SIN_ASISTENCIA';

// El pago de un evento de pago lo confirma quien organiza, a mano, cuando le
// llega el dinero por fuera: Innvita no cobra ni procesa pagos. Es el unico
// campo de la asistencia que no escribe la propia persona.
//
// Devuelve si el estado cambio de verdad: quien llama solo manda el correo
// con el enlace cuando se pasa de pendiente a confirmado, no al repetir un
// clic ni al volver a marcarlo tras desmarcarlo por error.
export async function setPagoConfirmado(
  eventId: string,
  uid: string,
  confirmado: boolean,
): Promise<{ cambio: boolean }> {
  const ref = rsvpsCollection(eventId).doc(uid);
  const doc = await ref.get();

  if (!doc.exists) {
    throw new Error(SIN_ASISTENCIA);
  }

  const antes = doc.data()?.pagoConfirmado === true;

  if (antes === confirmado) {
    return { cambio: false };
  }

  await ref.update({
    pagoConfirmado: confirmado,
    pagoConfirmadoEn: confirmado ? FieldValue.serverTimestamp() : FieldValue.delete(),
  });

  return { cambio: true };
}

export interface AttendeeFace {
  uid: string;
  name: string;
  avatarUrl?: string;
}

// Las caras que van en la tarjeta de la cartelera, por evento.
//
// Es una consulta por evento, pero todas salen a la vez con Promise.all, asi
// que el coste en tiempo es el de una sola ida y vuelta y no el de la suma.
// Los perfiles se resuelven en un unico getAll() para todos los eventos
// juntos, no uno por tarjeta.
//
// Se pide por lote y desde la pagina, en vez de que cada tarjeta busque lo
// suyo: el marcado de Astro se renderiza en orden, asi que ocho tarjetas
// pidiendo por su cuenta serian ocho esperas encadenadas.
// Cache de las caras por evento, con la misma idea que la del catalogo (ver
// leerCatalogo en events.ts): sin ella, cada visita a la portada hacia una
// consulta por cada evento visible mas la lectura de los perfiles, que
// Firestore cobra una a una. Las caras cambian cuando alguien confirma o
// retira su asistencia, y esos dos caminos (setRsvp, clearRsvp) borran la
// entrada del evento; un cambio de foto o nombre aparece como mucho un minuto
// despues.
const CARAS_TTL_MS = 60_000;
const carasEnCache = new Map<string, { caras: AttendeeFace[]; expira: number }>();

function claveCaras(eventId: string, max: number): string {
  return `${eventId}|${max}`;
}

function olvidarCaras(eventId: string): void {
  for (const clave of carasEnCache.keys()) {
    if (clave.startsWith(`${eventId}|`)) {
      carasEnCache.delete(clave);
    }
  }
}

export async function getAttendeeFaces(
  eventIds: string[],
  max: number,
): Promise<Map<string, AttendeeFace[]>> {
  if (eventIds.length === 0) {
    return new Map();
  }

  const ahora = Date.now();
  const resultado = new Map<string, AttendeeFace[]>();
  const pendientes: string[] = [];

  for (const eventId of new Set(eventIds)) {
    const guardado = carasEnCache.get(claveCaras(eventId, max));

    if (guardado && guardado.expira > ahora) {
      resultado.set(eventId, guardado.caras);
    } else {
      pendientes.push(eventId);
    }
  }

  if (pendientes.length === 0) {
    return resultado;
  }

  const porEvento = await Promise.all(
    pendientes.map(async (eventId) => {
      try {
        const snapshot = await rsvpsCollection(eventId).orderBy('createdAt', 'asc').limit(max).get();
        return { eventId, uids: snapshot.docs.map((doc) => doc.id), fallo: false };
      } catch {
        // Un evento cuya subcoleccion falle no debe dejar sin caras a los
        // demas: se queda sin ellas y la tarjeta cae al contador a secas.
        return { eventId, uids: [] as string[], fallo: true };
      }
    }),
  );

  const perfiles = await getUserProfiles(porEvento.flatMap(({ uids }) => uids));

  // La cache no crece sin limite: los eventos borrados dejarian su entrada
  // para siempre. Se barre lo caducado cuando ya hay bastante.
  if (carasEnCache.size > 2000) {
    for (const [clave, guardado] of carasEnCache) {
      if (guardado.expira <= ahora) carasEnCache.delete(clave);
    }
  }

  for (const { eventId, uids, fallo } of porEvento) {
    const caras = uids.flatMap((uid) => {
      const perfil = perfiles.get(uid);

      if (!perfil) {
        return [];
      }

      return [
        {
          uid,
          name: [perfil.firstName, perfil.lastName].filter(Boolean).join(' ') || 'Alguien',
          avatarUrl: perfil.avatarUrl,
        },
      ];
    });

    resultado.set(eventId, caras);

    // Un fallo no se guarda: la siguiente visita lo vuelve a intentar.
    if (!fallo) {
      carasEnCache.set(claveCaras(eventId, max), { caras, expira: ahora + CARAS_TTL_MS });
    }
  }

  return resultado;
}

export async function getRsvpInfo(eventId: string, uid?: string): Promise<RsvpInfo> {
  const db = getAdminDb();
  const eventRef = db.collection('events').doc(eventId);
  const rsvpsRef = rsvpsCollection(eventId);
  const eventDoc = await eventRef.get();
  const stored = eventDoc.data()?.rsvpCount;

  // Los eventos anteriores a la desnormalizacion no llevan rsvpCount: se cae a
  // count() solo para esos, hasta que corra el backfill.
  const count =
    typeof stored === 'number' ? stored : (await rsvpsRef.count().get()).data().count;

  if (!uid) {
    return { count, attending: false, pagoConfirmado: false };
  }

  const doc = await rsvpsRef.doc(uid).get();
  return { count, attending: doc.exists, pagoConfirmado: doc.data()?.pagoConfirmado === true };
}

// Lo lanza setRsvp cuando ya no quedan lugares. Es un mensaje centinela, como
// el USERNAME_TAKEN de claimUsername: la transaccion no puede devolver un
// resultado a medias, tiene que abortar, y quien la llama lo traduce a una
// respuesta HTTP.
export const AFORO_COMPLETO = 'AFORO_COMPLETO';

// Toggle de asistencia con el contador desnormalizado: la escritura del
// documento de rsvp y la del contador van en la misma transaccion, asi que no
// pueden descuadrarse aunque dos personas confirmen a la vez.
//
// El aforo se comprueba aqui dentro y no antes por lo mismo: dos personas
// pidiendo el ultimo lugar a la vez pasarian las dos una comprobacion previa
// y el evento acabaria con un asistente de mas. Dentro de la transaccion, la
// segunda relee el contador ya actualizado y se cae.
//
// `creado` dice si esta llamada paso de "no asistia" a "asiste": es lo que le
// permite a la ruta decidir si deja una notificacion sin notificar de mas a
// quien ya estaba dentro (una repeticion del POST no vuelve a avisar).
export async function setRsvp(
  eventId: string,
  uid: string,
): Promise<{ attending: true; count: number; creado: boolean }> {
  const db = getAdminDb();
  const eventRef = db.collection('events').doc(eventId);
  const rsvpRef = rsvpsCollection(eventId).doc(uid);

  const resultado = await db.runTransaction(async (transaction) => {
    const eventDoc = await transaction.get(eventRef);
    const current = typeof eventDoc.data()?.rsvpCount === 'number' ? (eventDoc.data()!.rsvpCount as number) : 0;
    const capacity = typeof eventDoc.data()?.capacity === 'number' ? (eventDoc.data()!.capacity as number) : null;
    const existing = await transaction.get(rsvpRef);

    if (existing.exists) {
      return { count: current, creado: false };
    }

    if (capacity !== null && current >= capacity) {
      throw new Error(AFORO_COMPLETO);
    }

    transaction.set(rsvpRef, { uid, createdAt: FieldValue.serverTimestamp() });
    transaction.update(eventRef, { rsvpCount: current + 1 });
    return { count: current + 1, creado: true };
  });

  // La tarjeta de este evento muestra las caras y el contador: que la persona
  // vea su cambio al volver a la cartelera, sin esperar a que caduque la cache.
  olvidarCaras(eventId);
  invalidarCatalogo();

  return { attending: true, count: resultado.count, creado: resultado.creado };
}

export async function clearRsvp(
  eventId: string,
  uid: string,
): Promise<{ attending: false; count: number; eliminado: boolean }> {
  const db = getAdminDb();
  const eventRef = db.collection('events').doc(eventId);
  const rsvpRef = rsvpsCollection(eventId).doc(uid);

  const resultado = await db.runTransaction(async (transaction) => {
    const eventDoc = await transaction.get(eventRef);
    const current = typeof eventDoc.data()?.rsvpCount === 'number' ? (eventDoc.data()!.rsvpCount as number) : 0;
    const existing = await transaction.get(rsvpRef);

    if (!existing.exists) {
      return { count: current, eliminado: false };
    }

    transaction.delete(rsvpRef);
    transaction.update(eventRef, { rsvpCount: Math.max(0, current - 1) });
    return { count: Math.max(0, current - 1), eliminado: true };
  });

  // La tarjeta de este evento muestra las caras y el contador: que la persona
  // vea su cambio al volver a la cartelera, sin esperar a que caduque la cache.
  olvidarCaras(eventId);
  invalidarCatalogo();

  return { attending: false, count: resultado.count, eliminado: resultado.eliminado };
}
