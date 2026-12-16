import type { APIRoute } from 'astro';
import { jsonResponse } from '../../../lib/api';
import { getAdminUser } from '../../../lib/auth';
import { getUidByUsername, setAdmin, setBlocked } from '../../../lib/firebase/users';
import { invalidarCatalogo } from '../../../lib/firebase/events';

const ACCIONES = ['hacer-admin', 'quitar-admin', 'bloquear', 'desbloquear'] as const;

type Accion = (typeof ACCIONES)[number];

function esAccion(valor: unknown): valor is Accion {
  return typeof valor === 'string' && (ACCIONES as readonly string[]).includes(valor);
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const admin = await getAdminUser(cookies);

  if (!admin) {
    return jsonResponse({ error: 'No tienes permiso para administrar.' }, 403);
  }

  const body = await request.json().catch(() => null);
  const payload = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  const username = typeof payload.username === 'string' ? payload.username.trim().toLowerCase() : '';
  // Desde el listado del panel se modera por uid: la mitad de las cuentas
  // nunca termino la bienvenida y no tiene nombre de usuario por el que
  // buscarla. El uid viene de la propia lista, no lo teclea nadie.
  const uidDirecto = typeof payload.uid === 'string' ? payload.uid.trim() : '';
  const accion = payload.accion;

  if (!username && !uidDirecto) {
    return jsonResponse({ error: 'Indica el nombre de usuario.' }, 400);
  }

  if (!esAccion(accion)) {
    return jsonResponse({ error: 'Acción no válida.' }, 400);
  }

  const targetUid = uidDirecto || (await getUidByUsername(username));

  if (!targetUid) {
    return jsonResponse({ error: `No existe ninguna cuenta con el usuario @${username}.` }, 404);
  }

  // Un admin no deberia poder quedarse sin administradores por error: si no
  // queda ninguno, nadie podria volver a nombrar a otro sin tocar la consola.
  if (accion === 'quitar-admin' && targetUid === admin.uid) {
    return jsonResponse({ error: 'No puedes quitarte el acceso de administrador a ti mismo.' }, 400);
  }

  switch (accion) {
    case 'hacer-admin':
      await setAdmin(targetUid, true);
      break;
    case 'quitar-admin':
      await setAdmin(targetUid, false);
      break;
    case 'bloquear':
      await setBlocked(targetUid, true);
      // Bloquear oculta sus eventos de la cartelera (enrichOrganizers), y eso
      // tiene que notarse ya, no cuando caduque la cache del catalogo.
      invalidarCatalogo();
      break;
    case 'desbloquear':
      await setBlocked(targetUid, false);
      invalidarCatalogo();
      break;
  }

  return jsonResponse({ success: true, username, accion }, 200);
};
