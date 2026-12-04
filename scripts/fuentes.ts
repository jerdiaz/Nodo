import { getScriptDb } from './lib/admin';
import type { EventSource } from '../src/types/source';

const fuentes: EventSource[] = [
  { id: 'luma-bogota', name: 'Luma Bogotá', type: 'json_ld', url: 'https://luma.com/bogota', trustLevel: 'review_required', isActive: true },
  { id: 'luma-medellin', name: 'Luma Medellín', type: 'json_ld', url: 'https://luma.com/medellin', trustLevel: 'review_required', isActive: true },
  { id: 'eventbrite-bogota', name: 'Eventbrite Bogotá', type: 'json_ld', url: 'https://www.eventbrite.co/d/colombia--bogota/all-events/', trustLevel: 'review_required', isActive: true, maxDetailFetches: 15, notes: 'Revisar terminos de uso antes de obtener detalles; limitar solicitudes.' },
];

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
