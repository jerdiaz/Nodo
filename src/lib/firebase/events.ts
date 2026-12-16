import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './server';
import { getUserProfiles } from './users';
import { normalizeCityName } from '../eventValidation';
import { getCiudad, resolverCiudad } from '../catalogo/ciudades';
import { claveTexto } from '../catalogo/normalizar';
import { CATEGORIAS, esCategoria, inferirCategoria } from '../catalogo/categorias';
import { LATAM_COUNTRIES, type EventCountryCode, type NodoEvent, type ModerationStatus } from '../../types/event';

export interface EventFilters {
  modality?: string;
  city?: string;
  country?: string;
  timeframe?: 'upcoming' | 'past' | 'all';
  search?: string;
  organizerUid?: string;
  category?: string;
  includeUnpublished?: boolean;
}

// Quita tildes/diacríticos antes de comparar, para que "ceramica" encuentre
// "cerámica" — muy común que la gente busque sin tildes en español.
function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[^\x00-\x7F]/g, '')
    .toLowerCase();
}

// Un documento corrupto en la coleccion (fecha ausente o mal escrita, por un
// fallo parcial o una escritura que no paso por las rutas) no debe tumbar el
// listado entero para todos: se degrada a una fecha neutra en vez de lanzar.
function toSafeDate(value: unknown): Date {
  if (value instanceof Timestamp) {
    return value.toDate();
  }
  if (value instanceof Date) {
    return value;
  }
  return new Date(0);
}

// Exportado para las rutas que ya tienen el documento en la mano (editar,
// eliminar, confirmar asistencia) y necesitan el evento como objeto para
// componer un correo. Volver a pedirlo con getEventBySlug() serian dos lecturas
// mas -la del evento y la del perfil del organizador- para datos que ya estan
// delante.
export function mapDocToEvent(doc: FirebaseFirestore.DocumentSnapshot): NodoEvent {
  const data = doc.data() ?? {};

  return {
    id: doc.id,
    slug: data.slug,
    title: data.title,
    description: data.description,
    bannerUrl: data.bannerUrl,
    bannerSmallUrl: data.bannerSmallUrl,
    modality: data.modality,
    city: data.city,
    cityId: typeof data.cityId === 'string' ? data.cityId : undefined,
    // Los eventos anteriores al catalogo no tienen categoria guardada hasta que
    // corra db:migrar-taxonomia: se deduce al leer, con la misma regla que la
    // migracion, para que los filtros funcionen desde el primer despliegue.
    category: esCategoria(data.category)
      ? data.category
      : inferirCategoria({
          tags: Array.isArray(data.tags) ? data.tags : [],
          title: typeof data.title === 'string' ? data.title : '',
          description: typeof data.description === 'string' ? data.description : '',
        }),
    originType: data.originType === 'external' ? 'external' : 'native',
    moderationStatus: data.moderationStatus === 'pending_review' || data.moderationStatus === 'rejected'
      ? data.moderationStatus : 'published',
    moderatedBy: data.moderatedBy === 'ia' || data.moderatedBy === 'admin' ? data.moderatedBy : undefined,
    moderationReason: typeof data.moderationReason === 'string' ? data.moderationReason : undefined,
    moderatedAt: data.moderatedAt instanceof Timestamp ? data.moderatedAt.toDate() : undefined,
    ingestaAvisos: Array.isArray(data.ingestaAvisos) ? data.ingestaAvisos : undefined,
    sourceId: typeof data.sourceId === 'string' ? data.sourceId : undefined,
    sourceName: typeof data.sourceName === 'string' ? data.sourceName : undefined,
    externalId: typeof data.externalId === 'string' ? data.externalId : undefined,
    externalUrl: typeof data.externalUrl === 'string' ? data.externalUrl : undefined,
    sourceAttribution: typeof data.sourceAttribution === 'string' ? data.sourceAttribution : undefined,
    cancelled: data.cancelled === true,
    country: data.country,
    venue: data.venue,
    address: data.address,
    meetingUrl: data.meetingUrl,
    startDate: toSafeDate(data.startDate),
    endDate: toSafeDate(data.endDate),
    timezone: data.timezone ?? 'America/Bogota',
    tags: data.tags ?? [],
    organizer: data.organizer,
    community: data.community,
    organizingEntity: data.organizingEntity,
    rsvpCount: typeof data.rsvpCount === 'number' ? data.rsvpCount : undefined,
    latitude: typeof data.latitude === 'number' ? data.latitude : undefined,
    longitude: typeof data.longitude === 'number' ? data.longitude : undefined,
    price: typeof data.price === 'number' ? data.price : undefined,
    currency: typeof data.currency === 'string' ? (data.currency as NodoEvent['currency']) : undefined,
    capacity: typeof data.capacity === 'number' ? data.capacity : undefined,
  };
}

// El nombre/foto del organizador se guardan en el evento al publicarlo, pero
// la persona puede cambiarlos despues en Configuracion. Sin esto, el evento
// se quedaria mostrando para siempre el nombre de cuando se publico — aqui se
// pisan con el perfil actual (si existe), en un solo viaje a Firestore para
// todos los organizadores de la lista, no uno por evento.
async function enrichOrganizers(events: NodoEvent[]): Promise<NodoEvent[]> {
  const profiles = await getUserProfiles(events.map((event) => event.organizer.uid));

  if (profiles.size === 0) {
    return events;
  }

  return events.flatMap((event) => {
    const profile = profiles.get(event.organizer.uid);

    // Los eventos de quien esta bloqueado no se muestran (no se borran): el
    // bloqueo lo decide un admin, y "ocultar lo suyo" es parte de esa
    // decision. Al desbloquear vuelven a salir solos.
    if (profile?.blocked) {
      return [];
    }

    if (!profile) {
      return [event];
    }

    const currentName = [profile.firstName, profile.lastName].filter(Boolean).join(' ');

    return [
      {
        ...event,
        organizer: {
          ...event.organizer,
          name: currentName || event.organizer.name,
          avatarUrl: profile.avatarUrl ?? event.organizer.avatarUrl,
          verification: profile.verification,
        },
      },
    ];
  });
}

export function filterEvents(events: NodoEvent[], filters?: EventFilters): NodoEvent[] {
  const now = Date.now();
  const ciudadFiltro = filters?.city ? getCiudad(filters.city) ?? resolverCiudad(filters.city, filters.country) : null;

  return events.filter((event) => {
    if (!filters?.includeUnpublished && (event.moderationStatus !== 'published' || event.cancelled === true)) return false;
    if (!filters) return true;
    if (filters.category && event.category !== filters.category) return false;
    if (filters.organizerUid && event.organizer.uid !== filters.organizerUid) {
      return false;
    }

    if (filters.modality && event.modality !== filters.modality) {
      return false;
    }

    // Comparacion normalizada y no estricta: la ciudad se guarda tal como la
    // teclea quien publica, asi que "Cartagena" y "cartagena" conviven en la
    // base. Con igualdad estricta, el campo de ciudad de la cabecera solo
    // acertaria si se escribiera con las mismas mayusculas y tildes que el
    // evento, que es pedirle adivinacion a quien busca.
    if (filters.city) {
      if (ciudadFiltro) {
        const idEvento = event.cityId ?? resolverCiudad(event.city, event.country)?.id;
        if (idEvento !== ciudadFiltro.id) return false;
      } else if (claveTexto(event.city ?? '') !== claveTexto(filters.city)) return false;
    }

    // Igualdad exacta y no normalizada: el pais se guarda como codigo de una
    // lista cerrada (LATAM_COUNTRIES), no como texto libre, asi que no hay
    // variantes de mayusculas/tildes que reconciliar como con la ciudad.
    if (filters.country && event.country !== filters.country) {
      // Un virtual sin pais esta abierto a todos: quien filtra por el suyo
      // tiene que verlo. Solo se descarta lo que es de otro pais.
      const abiertoATodos = event.modality === 'virtual' && !event.country;

      if (!abiertoATodos) {
        return false;
      }
    }

    if (filters.timeframe === 'upcoming' && event.endDate.getTime() < now) {
      return false;
    }

    if (filters.timeframe === 'past' && event.endDate.getTime() >= now) {
      return false;
    }

    if (filters.search) {
      const query = normalizeForSearch(filters.search.trim());
      const haystack = normalizeForSearch([event.title, event.description, ...event.tags].join(' '));

      if (query && !haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

// La ciudad se normaliza al guardar (ver normalizeCityName en
// eventValidation.ts) desde que existe esta funcion, pero eso no toca lo que
// ya esta en Firestore: eventos publicados antes conviven con "cartagena" y
// "Cartagena" como si fueran ciudades distintas. Agrupar aqui, en vez de
// migrar los documentos, resuelve el filtro sin tocar datos ya publicados.
//
// normalizeCityName solo arregla mayusculas, no tildes: "Bogota" y "Bogotá"
// pasan por ella como dos nombres distintos, y sin esto saldrian como dos
// pills en el filtro aunque filterEvents ya las trate como la misma ciudad
// al comparar (ve normalizeForSearch). Se agrupan aqui por la clave sin
// tildes, prefiriendo como etiqueta la variante que SI las lleva -mas
// probable que este bien escrita que la que no.
export function getFilterCities(events: NodoEvent[]): { id: string; name: string }[] {
  const porClave = new Map<string, { id: string; name: string }>();

  for (const event of events) {
    if (!event.city && !event.cityId) {
      continue;
    }

    const catalogada = (event.cityId ? getCiudad(event.cityId) : undefined) ?? resolverCiudad(event.city, event.country);
    if (!catalogada && !event.city) continue;
    const nombre = catalogada?.name ?? normalizeCityName(event.city!);
    const clave = catalogada?.id ?? claveTexto(nombre);
    const actual = porClave.get(clave);

    if (!actual || (/[^\x00-\x7F]/.test(nombre) && !/[^\x00-\x7F]/.test(actual.name))) {
      porClave.set(clave, { id: clave, name: nombre });
    }
  }

  return [...porClave.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function getFilterCategories(events: NodoEvent[]): { id: string; name: string; count: number }[] {
  const publicados = filterEvents(events);
  return CATEGORIAS.map((categoria) => ({ id: categoria.id, name: categoria.nombre,
    count: publicados.filter((event) => event.category === categoria.id).length }))
    .filter((categoria) => categoria.count > 0);
}

// Los paises que de verdad tienen algun evento proximo, no la lista entera de
// LATAM_COUNTRIES: ofrecer un pais sin eventos llevaria a un filtro vacio,
// igual que ya evita getFilterCities con la ciudad.
export function getFilterCountries(events: NodoEvent[]): { code: string; name: string }[] {
  const codes = new Set(
    events.map((event) => event.country).filter((code): code is EventCountryCode => Boolean(code)),
  );

  return LATAM_COUNTRIES.filter((pais) => codes.has(pais.code)).map((pais) => ({ code: pais.code, name: pais.name }));
}

// --- Cache del catalogo ------------------------------------------------------
//
// Firestore cobra por documento leido, y casi todas las paginas publicas
// (portada, ficha, comunidades, perfiles, /api/ciudades, el feed iCal) leen el
// catalogo entero mas los perfiles de sus organizadores. Sin cache, el coste
// crecia con cada visita: el 16 de diciembre de 2026 un scraper pidio la
// portada 85.000 veces con filtros al azar y fueron millones de lecturas.
//
// El adaptador de Node corre un unico proceso de larga vida, asi que basta una
// copia en memoria: con ella el catalogo se lee como mucho una vez por minuto,
// venga el trafico que venga. Las rutas que escriben eventos llaman a
// invalidarCatalogo() para que quien publica o edita vea su cambio en el acto;
// lo que cambia por otros caminos (un perfil, un bloqueo, una asistencia en
// otra tarjeta) aparece como mucho un minuto despues.
const CATALOGO_TTL_MS = 60_000;

let catalogo: { eventos: NodoEvent[]; expira: number } | null = null;
// Las peticiones que llegan mientras se lee el catalogo esperan a esa misma
// lectura en vez de lanzar la suya: sin esto, una rafaga al caducar la cache
// repetiria la lectura completa una vez por peticion.
let catalogoEnCurso: Promise<NodoEvent[]> | null = null;
// Sube con cada invalidacion. Una lectura que empezo antes de invalidar no
// guarda su resultado: podria no traer el cambio que provoco la invalidacion.
let generacionCatalogo = 0;

export function invalidarCatalogo(): void {
  catalogo = null;
  catalogoEnCurso = null;
  generacionCatalogo += 1;
}

async function leerCatalogo(): Promise<NodoEvent[]> {
  if (catalogo && catalogo.expira > Date.now()) {
    return catalogo.eventos;
  }

  if (!catalogoEnCurso) {
    const generacion = generacionCatalogo;

    const lectura = (async () => {
      const snapshot = await getAdminDb().collection('events').orderBy('startDate', 'asc').get();
      const eventos = await enrichOrganizers(snapshot.docs.map(mapDocToEvent));

      if (generacion === generacionCatalogo) {
        catalogo = { eventos, expira: Date.now() + CATALOGO_TTL_MS };
      }

      return eventos;
    })();

    catalogoEnCurso = lectura;
    // Un fallo (Firebase sin configurar, un corte) no se guarda: la siguiente
    // peticion lo vuelve a intentar y las paginas siguen cayendo a su estado
    // vacio como hasta ahora.
    void lectura.then(
      () => {
        if (catalogoEnCurso === lectura) catalogoEnCurso = null;
      },
      () => {
        if (catalogoEnCurso === lectura) catalogoEnCurso = null;
      },
    );
  }

  return catalogoEnCurso;
}

export async function getEvents(filters?: EventFilters): Promise<NodoEvent[]> {
  // Quien pide solo lo suyo (Mis eventos, el contador de la cuenta) no necesita
  // que se lea el catalogo entero: una igualdad sobre un campo suelto usa el
  // indice que Firestore mantiene solo, sin compuesto. El orden se repone en
  // memoria, que es lo que la consulta con orderBy exigiria de todos modos.
  // Va sin cache: es de una sola persona y tiene que reflejar lo que acaba de
  // hacer.
  if (filters?.organizerUid) {
    const snapshot = await getAdminDb().collection('events').where('organizer.uid', '==', filters.organizerUid).get();
    const events = await enrichOrganizers(snapshot.docs.map(mapDocToEvent));
    events.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    return filterEvents(events, filters);
  }

  // Copia del arreglo: filterEvents sin filtros devuelve el mismo que recibe, y
  // quien llama no debe poder reordenar o recortar el de la cache.
  return filterEvents([...(await leerCatalogo())], filters);
}

// Los eventos que empiezan dentro de una ventana de tiempo. Lo usa el barrido
// que encola los recordatorios, que no puede permitirse leer el catalogo entero
// cada cuarto de hora.
//
// Dos desigualdades sobre el MISMO campo suelto, que es lo que Firestore indexa
// por su cuenta; con dos campos distintos haria falta un indice compuesto, que
// es justo lo que el resto del repo evita. Sin enrichOrganizers a proposito: el
// correo lleva el nombre del organizador guardado en el evento, y cruzar el
// perfil de cada uno seria una lectura mas por recordatorio.
export async function getEventsStartingBetween(desde: Date, hasta: Date): Promise<NodoEvent[]> {
  const snapshot = await getAdminDb()
    .collection('events')
    .where('startDate', '>=', Timestamp.fromDate(desde))
    .where('startDate', '<=', Timestamp.fromDate(hasta))
    .orderBy('startDate', 'asc')
    .get();

  return filterEvents(snapshot.docs.map(mapDocToEvent));
}

// Solo los slugs, para el sitemap: no hace falta el perfil de cada organizador
// (enrichOrganizers) ni traer el documento entero.
// Para el sitemap. updateTime es el del documento en Firestore: cambia con
// cualquier edicion o sincronizacion, que es justo lo que lastmod anuncia.
export async function getEventSlugs(): Promise<{ slug: string; updatedAt: Date }[]> {
  const db = getAdminDb();
  const snapshot = await db.collection('events').select('slug', 'moderationStatus', 'cancelled').get();
  return snapshot.docs.filter((doc) =>
    (doc.data()?.moderationStatus ?? 'published') === 'published' && doc.data()?.cancelled !== true)
    .map((doc) => ({ slug: doc.data()?.slug ?? doc.id, updatedAt: doc.updateTime.toDate() }));
}

export async function setModerationStatus(id: string, status: ModerationStatus): Promise<void> {
  await getAdminDb().collection('events').doc(id).update({ moderationStatus: status, moderatedBy: 'admin', moderatedAt: Timestamp.now(), moderationReason: FieldValue.delete() });
  invalidarCatalogo();
}

// El id del documento y el slug siempre son el mismo (asi se crea: .doc(slug)),
// asi que la lectura es directa, sin query de por medio.
export async function getEventBySlug(slug: string): Promise<NodoEvent | null> {
  const db = getAdminDb();
  const doc = await db.collection('events').doc(slug).get();

  if (!doc.exists) {
    return null;
  }

  const [event] = await enrichOrganizers([mapDocToEvent(doc)]);
  return event ?? null;
}

// Borrar un documento no borra sus subcolecciones: los rsvps de un evento
// sobreviven a su documento si no se recorren a mano. listDocuments() no trae
// los datos, solo las referencias, asi que no se paga una lectura por asistente.
export async function deleteEventWithRsvps(eventId: string): Promise<void> {
  const db = getAdminDb();
  const eventRef = db.collection('events').doc(eventId);
  const rsvps = await eventRef.collection('rsvps').listDocuments();

  await Promise.all(rsvps.map((doc) => doc.delete()));
  await eventRef.delete();
  invalidarCatalogo();
}

// --- Directorio del panel de administracion ---------------------------------

export interface AdminEventRow {
  id: string;
  slug: string;
  title: string;
  startDate: Date;
  endDate: Date;
  timezone: string;
  modality: NodoEvent['modality'];
  city?: string;
  originType: NodoEvent['originType'];
  moderationStatus: NodoEvent['moderationStatus'];
  moderatedBy?: NodoEvent['moderatedBy'];
  moderationReason?: string;
  moderatedAt?: Date;
  sourceName?: string;
  externalUrl?: string;
  venue?: string;
  organizerUid: string;
  organizerName: string;
  // El organizador esta bloqueado: sus eventos no se ven en la cartelera pero
  // el admin tiene que poder verlos y gestionarlos aqui.
  organizadorBloqueado: boolean;
  organizadorAdmin: boolean;
  comunidad?: string;
  comunidadId?: string;
  rsvpCount: number;
  capacity?: number;
  price?: number;
  currency?: NodoEvent['currency'];
}

// Todos los eventos, incluidos los de organizadores bloqueados (que
// getEvents oculta a la cartelera). El admin los ve todos. Una sola lectura de
// la coleccion y un getAll() de perfiles de organizadores, como el resto del
// repo; no escribe nada.
export async function getAdminEventRows(): Promise<AdminEventRow[]> {
  const db = getAdminDb();
  const snapshot = await db.collection('events').orderBy('startDate', 'desc').get();

  const perfiles = await getUserProfiles(
    snapshot.docs.map((doc) => doc.data()?.organizer?.uid).filter((uid): uid is string => Boolean(uid)),
  );

  return snapshot.docs.map((doc) => {
    const data = doc.data() ?? {};
    const organizer = (data.organizer ?? {}) as { uid?: string; name?: string };
    const perfil = organizer.uid ? perfiles.get(organizer.uid) : undefined;

    return {
      id: doc.id,
      slug: data.slug ?? doc.id,
      title: data.title ?? '(sin título)',
      startDate: toSafeDate(data.startDate),
      endDate: toSafeDate(data.endDate),
      timezone: data.timezone ?? 'America/Bogota',
      modality: data.modality,
      city: data.city,
      originType: data.originType === 'external' ? 'external' : 'native',
      moderationStatus: data.moderationStatus === 'pending_review' || data.moderationStatus === 'rejected'
        ? data.moderationStatus : 'published',
      moderatedBy: data.moderatedBy === 'ia' || data.moderatedBy === 'admin' ? data.moderatedBy : undefined,
      moderationReason: typeof data.moderationReason === 'string' ? data.moderationReason : undefined,
      moderatedAt: data.moderatedAt instanceof Timestamp ? data.moderatedAt.toDate() : undefined,
      sourceName: typeof data.sourceName === 'string' ? data.sourceName : undefined,
      externalUrl: typeof data.externalUrl === 'string' ? data.externalUrl : undefined,
      venue: data.venue,
      organizerUid: organizer.uid ?? '',
      organizerName: organizer.name ?? 'Desconocido',
      organizadorBloqueado: perfil?.blocked === true,
      organizadorAdmin: perfil?.admin === true,
      comunidad: data.community?.name,
      comunidadId: data.community?.id,
      rsvpCount: typeof data.rsvpCount === 'number' ? data.rsvpCount : 0,
      capacity: typeof data.capacity === 'number' ? data.capacity : undefined,
      price: typeof data.price === 'number' ? data.price : undefined,
      currency: typeof data.currency === 'string' ? (data.currency as NodoEvent['currency']) : undefined,
    };
  });
}
