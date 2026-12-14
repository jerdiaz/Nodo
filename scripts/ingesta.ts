import { getScriptDb } from './lib/admin';
import { fuentesIniciales } from '../src/lib/ingesta/fuentesIniciales';
import { crearClienteHttp } from '../src/lib/ingesta/http';
import { crearRepositorioFirestore, crearRepositorioMemoria, soloLectura } from '../src/lib/ingesta/repositorio';
import { sincronizarTodas } from '../src/lib/ingesta/sincronizar';
import { crearModeradorIa } from '../src/lib/ingesta/moderarIa';
import { moderarPendientes } from '../src/lib/ingesta/moderarPendientes';
import type { EventSource } from '../src/types/source';

const args = process.argv.slice(2);
const valor = (flag: string) => { const i = args.indexOf(flag); return i < 0 ? undefined : args[i + 1]; };
const dryRun = args.includes('--dry-run');
const soloIa = args.includes('--solo-ia');
const sinIa = args.includes('--sin-ia');
const reabrirRechazadosIa = args.includes('--reabrir-rechazados-ia');
const limiteIa = valor('--limite-ia') === undefined ? 40 : Number(valor('--limite-ia'));
if (!Number.isInteger(limiteIa) || limiteIa < 0) throw new Error('--limite-ia requiere un entero no negativo.');
if (soloIa && sinIa) throw new Error('--solo-ia y --sin-ia no se pueden combinar.');
if (soloIa && !process.env.META_AI_API_KEY) throw new Error('--solo-ia requiere META_AI_API_KEY.');
const url = valor('--url'); const tipo = valor('--tipo'); const fuenteId = valor('--fuente');
const todasIniciales = args.includes('--todas-iniciales');
const credenciales = Boolean(process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY);
if (!credenciales && !dryRun) throw new Error('Sin credenciales solo se permite --dry-run.');
if (url && tipo !== 'json_ld' && tipo !== 'ical') throw new Error('--url requiere --tipo json_ld o ical.');
if (tipo && !url) throw new Error('--tipo requiere --url.');
const db = credenciales ? getScriptDb() : null;
let fuentes: EventSource[];
if (soloIa) fuentes = [];
else if (url && (tipo === 'json_ld' || tipo === 'ical')) fuentes = [{ id: 'adhoc', name: 'Fuente ad hoc', type: tipo, url, trustLevel: 'review_required', isActive: true }];
else if (todasIniciales || !db) fuentes = fuentesIniciales;
else {
  // El CLI usa el mismo esquema de fuentes, pero sin importar el modulo Astro del servidor.
  const snap = await db.collection('event_sources').get();
  fuentes = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as EventSource)).filter(f => f.isActive);
}
if (fuenteId) fuentes = fuentes.filter(f => f.id === fuenteId);
if (!fuentes.length && !soloIa) throw new Error('No hay fuentes seleccionadas.');
const base = db ? crearRepositorioFirestore(db) : crearRepositorioMemoria();
const repo = dryRun && db ? soloLectura(base) : base;
if (reabrirRechazadosIa) console.log(`Rechazos de la IA reabiertos: ${await repo.reabrirRechazadosIa()}`);
const resumenes = await sincronizarTodas(fuentes, { repo, http: crearClienteHttp(), ahora: new Date() });
for (const r of resumenes) {
  console.table([{ fuente: r.fuenteId, encontrados: r.encontrados, descartados: Object.values(r.descartados).reduce((a, b) => a + b, 0), creados: r.creados, actualizados: r.actualizados, duplicados: r.duplicados, sinCambios: r.sinCambios, pendientesRevision: r.pendientesRevision, errores: r.errores.length }]);
  console.table(r.muestra.map(e => ({ titulo: e.title, fecha: new Intl.DateTimeFormat('es-CO', { timeZone: e.timezone, dateStyle: 'medium', timeStyle: 'short' }).format(e.startDate), zona: e.timezone, ciudad: e.city, cityId: e.cityId, categoria: e.category, modalidad: e.modality, estado: e.moderationStatus, url: e.externalUrl })));
  for (const error of r.errores) console.error(error);
}
console.table([{ totalFuentes: resumenes.length, creados: resumenes.reduce((n, r) => n + r.creados, 0), actualizados: resumenes.reduce((n, r) => n + r.actualizados, 0), duplicados: resumenes.reduce((n, r) => n + r.duplicados, 0) }]);
if (resumenes.length > 0 && resumenes.every(r => r.errores.length && r.encontrados === 0)) process.exitCode = 1;
if (!sinIa && process.env.META_AI_API_KEY) {
  const ia = await moderarPendientes({ repo, moderador: crearModeradorIa({ apiKey: process.env.META_AI_API_KEY, modelo: process.env.META_AI_MODEL || undefined }), limite: limiteIa, log: console.error });
  console.table(ia.detalle.map(d => ({ titulo: d.title, decision: d.decision, confianza: d.confianza, motivo: d.motivo })));
  console.table([{ revisados: ia.revisados, publicados: ia.publicados, rechazados: ia.rechazados, siguenPendientes: ia.siguenPendientes, errores: ia.errores }]);
}
