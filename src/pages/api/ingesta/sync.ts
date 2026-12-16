import type { APIRoute } from 'astro';
import { getSecret } from 'astro:env/server';
import { Timestamp } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { jsonResponse } from '../../../lib/api';
import { getAdminDb } from '../../../lib/firebase/server';
import { invalidarCatalogo } from '../../../lib/firebase/events';
import { getActiveSources, markSourceSynced } from '../../../lib/firebase/sources';
import { rehostImage } from '../../../lib/images';
import { crearClienteHttp } from '../../../lib/ingesta/http';
import { crearRepositorioFirestore, soloLectura } from '../../../lib/ingesta/repositorio';
import { sincronizarFuente } from '../../../lib/ingesta/sincronizar';
import { crearModeradorIa } from '../../../lib/ingesta/moderarIa';
import { moderarPendientes } from '../../../lib/ingesta/moderarPendientes';

export const POST: APIRoute = async ({ request }) => {
  const esperado = getSecret('SYNC_SECRET');
  if (!esperado) return jsonResponse({ error: 'La sincronizacion no esta configurada.' }, 503);
  if (request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') !== esperado) return jsonResponse({ error: 'No autorizado.' }, 401);
  const url = new URL(request.url);
  const dryRun = url.searchParams.get('dryRun') === '1';
  const fuenteId = url.searchParams.get('fuente');
  const db = getAdminDb();
  const lock = db.collection('ingesta_locks').doc('global');
  const ahora = new Date();
  const propietario = randomUUID();
  const adquirido = await db.runTransaction(async tx => {
    const snap = await tx.get(lock);
    const expira = snap.data()?.expiraAt;
    if (expira instanceof Timestamp && expira.toMillis() > ahora.getTime()) return false;
    tx.set(lock, { expiraAt: Timestamp.fromMillis(ahora.getTime() + 30 * 60000), propietario });
    return true;
  });
  if (!adquirido) return jsonResponse({ error: 'Ya hay una ingesta en curso.' }, 409);
  try {
    const fuentes = (await getActiveSources()).filter(f => !fuenteId || f.id === fuenteId);
    if (fuenteId && !fuentes.length) return jsonResponse({ error: 'Fuente no encontrada.' }, 404);
    const base = crearRepositorioFirestore(db);
    const repo = dryRun ? soloLectura(base) : base;
    const http = crearClienteHttp();
    const res = [];
    for (const fuente of fuentes) {
      const resumen = await sincronizarFuente(fuente, { repo, http, ahora, rehospedar: dryRun ? undefined : (imagen, id) => rehostImage(imagen, 'banner', id) });
      res.push(resumen);
      if (!dryRun && resumen.errores.length === 0) await markSourceSynced(fuente.id, ahora);
    }
    const apiKey = getSecret('META_AI_API_KEY');
    const ia = apiKey && url.searchParams.get('sinIa') !== '1'
      ? await moderarPendientes({ repo, moderador: crearModeradorIa({ apiKey, modelo: getSecret('META_AI_MODEL') || undefined }) }) : undefined;
    return jsonResponse({ res, ...(ia ? { ia } : {}) }, 200);
  } catch (error) { console.error('Error de ingesta:', error); return jsonResponse({ error: 'No se pudo completar la ingesta.' }, 500); }
  finally {
    // Lo que se importo o se modero tiene que verse sin esperar a que caduque
    // la cache del catalogo.
    if (!dryRun) invalidarCatalogo();
    // Una corrida vencida no puede borrar el candado que otra adquirio despues.
    await db.runTransaction(async tx => {
      const actual = await tx.get(lock);
      if (actual.data()?.propietario === propietario) tx.delete(lock);
    });
  }
};
