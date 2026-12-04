import { getScriptDb } from './lib/admin';
import { fuentesIniciales as fuentes } from '../src/lib/ingesta/fuentesIniciales';

console.table(fuentes);
if (process.argv.includes('--apply')) {
  const db = getScriptDb();
  for (const { id, lastSyncedAt: _lastSyncedAt, ...source } of fuentes) {
    await db.collection('event_sources').doc(id).set(source, { merge: true });
  }
  console.log(`${fuentes.length} fuentes actualizadas.`);
} else {
  console.log('Simulacion: usa --apply para guardar.');
}
