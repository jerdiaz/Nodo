// Copia los datos de produccion al emulador local de Firestore, para probar la
// ingesta y la moderacion de eventos externos sin escribir en produccion.
//
// Lee de produccion (solo lectura) y escribe en el emulador. Las dos bases
// viven en el mismo proceso, asi que el destino se apunta al emulador con
// settings() explicitos y no con FIRESTORE_EMULATOR_HOST, que desviaria
// tambien la lectura de origen.
//
// Uso: npm run emulador:sembrar [-- --admin <correo>]
//   --admin marca esa cuenta como admin dentro del emulador (no en produccion).
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type CollectionReference, type Firestore } from 'firebase-admin/firestore';
import { getScriptDb } from './lib/admin';
import { fuentesIniciales } from '../src/lib/ingesta/fuentesIniciales';

const HOST = '127.0.0.1:8080';

// Lo que la cartelera necesita para pintarse igual que en produccion. Se
// dejan fuera la cola de correos y la moderacion de imagenes: no hacen falta
// para probar y la cola podria acabar despachandose desde local.
const COLECCIONES = ['events', 'users', 'usernames', 'communities'];

if (process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST está definida: el origen sería el emulador y no producción. Quítala y vuelve a correr.');
  process.exit(1);
}

try {
  await fetch(`http://${HOST}/`, { signal: AbortSignal.timeout(2000) });
} catch {
  console.error(`El emulador de Firestore no responde en ${HOST}. Levántalo antes con: npm run emulador`);
  process.exit(1);
}

const origen = getScriptDb();
const projectId = process.env.FIREBASE_PROJECT_ID!;
const appEmulador =
  getApps().find((app) => app.name === 'emulador') ??
  initializeApp(
    {
      projectId,
      credential: cert({
        projectId,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL!,
        privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, '\n'),
      }),
    },
    'emulador',
  );
const destino: Firestore = getFirestore(appEmulador);
destino.settings({ host: HOST, ssl: false, ignoreUndefinedProperties: true });

let copiados = 0;

// Recursivo para arrastrar las subcolecciones (rsvps de cada evento, miembros
// de cada comunidad): sin ellas las tarjetas saldrian sin asistentes.
async function copiar(coleccion: CollectionReference, rutaDestino: string): Promise<void> {
  const snapshot = await coleccion.get();
  let lote = destino.batch();
  let enLote = 0;

  for (const doc of snapshot.docs) {
    lote.set(destino.doc(`${rutaDestino}/${doc.id}`), doc.data());
    enLote += 1;
    copiados += 1;

    if (enLote === 400) {
      await lote.commit();
      lote = destino.batch();
      enLote = 0;
    }
  }

  if (enLote) {
    await lote.commit();
  }

  for (const doc of snapshot.docs) {
    for (const sub of await doc.ref.listCollections()) {
      await copiar(sub, `${rutaDestino}/${doc.id}/${sub.id}`);
    }
  }
}

for (const nombre of COLECCIONES) {
  const antes = copiados;
  await copiar(origen.collection(nombre), nombre);
  console.log(`${nombre}: ${copiados - antes} documentos (con subcolecciones)`);
}

for (const { id, lastSyncedAt: _ultima, ...fuente } of fuentesIniciales) {
  await destino.collection('event_sources').doc(id).set(fuente, { merge: true });
}
console.log(`event_sources: ${fuentesIniciales.length} fuentes iniciales`);

const indice = process.argv.indexOf('--admin');
const correoAdmin = indice >= 0 ? process.argv[indice + 1] : undefined;

if (correoAdmin) {
  // Auth no se emula: se inicia sesion con la cuenta real, asi que el uid se
  // busca en produccion (solo lectura) y la marca de admin se pone solo en el
  // emulador.
  const usuario = await getAuth().getUserByEmail(correoAdmin);
  await destino.collection('users').doc(usuario.uid).set({ admin: true }, { merge: true });
  console.log(`Admin en el emulador: ${usuario.uid}`);
}

console.log('Listo. Producción no se modificó.');
