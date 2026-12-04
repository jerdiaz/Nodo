import type { EventSource } from '../../types/source';
import { adaptadores } from './adaptadores';
import { buscarDuplicado } from './deduplicar';
import { normalizarEvento } from './normalizar';
import type { RepositorioIngesta } from './repositorio';
import type { ClienteHttp, EventoNormalizado, ResumenFuente } from './tipos';

export interface DependenciasIngesta { repo: RepositorioIngesta; http: ClienteHttp; ahora: Date; rehospedar?: (url: string, id: string) => Promise<string | null>; log?: (mensaje: string) => void }
const mutables: (keyof EventoNormalizado)[] = ['avisos', 'title', 'description', 'startDate', 'endDate', 'timezone', 'modality', 'venue', 'address', 'city', 'cityId', 'country', 'latitude', 'longitude', 'externalUrl', 'cancelled', 'tags', 'category', 'organizingEntity', 'sourceAttribution'];
function igual(a: unknown, b: unknown): boolean { return a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : JSON.stringify(a) === JSON.stringify(b); }
export async function sincronizarFuente(fuente: EventSource, deps: DependenciasIngesta): Promise<ResumenFuente> {
  const resumen: ResumenFuente = { fuenteId: fuente.id, encontrados: 0, descartados: {}, creados: 0, actualizados: 0, duplicados: 0, sinCambios: 0, pendientesRevision: 0, errores: [], muestra: [] };
  let crudos;
  try { crudos = await adaptadores[fuente.type](fuente, { http: deps.http }); }
  catch (error) { resumen.errores.push(String(error)); return resumen; }
  resumen.encontrados = crudos.length;
  for (const crudo of crudos) {
    try {
      const resultado = normalizarEvento(crudo, fuente, { ahora: deps.ahora });
      if (!resultado.ok) { resumen.descartados[resultado.motivo] = (resumen.descartados[resultado.motivo] ?? 0) + 1; continue; }
      const evento = resultado.evento;
      if (resumen.muestra.length < 5) resumen.muestra.push(evento);
      if (evento.moderationStatus === 'pending_review') resumen.pendientesRevision++;
      const existente = await deps.repo.buscarPorClave(evento.clave);
      if (existente) {
        if (existente.duplicadoDe) { resumen.duplicados++; continue; }
        const cambios: Partial<EventoNormalizado> = {};
        for (const campo of mutables) if (!igual(evento[campo], existente.evento?.[campo])) Object.assign(cambios, { [campo]: evento[campo] });
        // Si la IA dejo el evento en revision y ahora la fuente trae contenido
        // nuevo (por ejemplo la descripcion que antes faltaba), se borra su
        // marca para que vuelva a evaluarlo. Una decision de admin, o una IA
        // que ya publico o rechazo, no se toca.
        const previo = existente.evento as (Partial<EventoNormalizado> & { moderatedBy?: string }) | undefined;
        const contenidoNuevo = ['title', 'description', 'startDate'].some(campo => campo in cambios);
        if (contenidoNuevo && previo?.moderatedBy === 'ia' && previo.moderationStatus === 'pending_review') {
          Object.assign(cambios, { moderatedBy: undefined, moderationReason: undefined });
        }
        if (Object.keys(cambios).length) { await deps.repo.actualizar(existente.eventId, cambios); resumen.actualizados++; }
        else resumen.sinCambios++;
        continue;
      }
      const candidatos = await deps.repo.candidatosEntre(new Date(evento.startDate.getTime() - 86400000), new Date(evento.startDate.getTime() + 86400000));
      const duplicado = buscarDuplicado(evento, candidatos);
      if (duplicado) { await deps.repo.registrarDuplicado(evento.clave, duplicado.id, fuente.id, crudo.externalId); resumen.duplicados++; continue; }
      if (evento.bannerUrl && deps.rehospedar) {
        try { evento.bannerUrl = await deps.rehospedar(evento.bannerUrl, evento.clave) ?? evento.bannerUrl; }
        catch (error) { deps.log?.(`Imagen no rehospedada: ${String(error)}`); }
      }
      await deps.repo.crear(evento); resumen.creados++;
    } catch (error) { resumen.errores.push(`${crudo.externalId}: ${String(error)}`); }
  }
  return resumen;
}
export async function sincronizarTodas(fuentes: EventSource[], deps: DependenciasIngesta): Promise<ResumenFuente[]> {
  const res: ResumenFuente[] = [];
  for (const fuente of fuentes) res.push(await sincronizarFuente(fuente, deps));
  return res;
}
