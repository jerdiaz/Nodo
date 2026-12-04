import type { RepositorioIngesta } from './repositorio';
import type { DecisionIa, EventoParaModerar } from './moderarIa';

export interface ResumenIa {
  revisados: number; publicados: number; rechazados: number; siguenPendientes: number; errores: number;
  detalle: { id: string; title: string; decision: DecisionIa['decision']; confianza: number; motivo: string }[];
}

export async function moderarPendientes({ repo, moderador, limite = 40, concurrencia = 3, log }: { repo: RepositorioIngesta; moderador: { moderar(evento: EventoParaModerar): Promise<DecisionIa | null> }; limite?: number; concurrencia?: number; log?: (mensaje: string) => void }): Promise<ResumenIa> {
  const resumen: ResumenIa = { revisados: 0, publicados: 0, rechazados: 0, siguenPendientes: 0, errores: 0, detalle: [] };
  const pendientes = await repo.pendientesSinModerar(Math.max(0, limite));
  let siguiente = 0;
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrencia), pendientes.length) }, async () => {
    while (siguiente < pendientes.length) {
      const { id, evento } = pendientes[siguiente++];
      resumen.revisados++;
      try {
        const decision = await moderador.moderar(evento);
        if (!decision) { resumen.errores++; log?.(`IA sin decision para ${id}`); continue; }
        const aplicado = await repo.aplicarModeracionIa(id, decision);
        if (!aplicado) { resumen.siguenPendientes++; continue; }
        if (decision.decision === 'published') resumen.publicados++;
        else if (decision.decision === 'rejected') resumen.rechazados++;
        else resumen.siguenPendientes++;
        resumen.detalle.push({ id, title: evento.title, ...decision });
      } catch (error) { resumen.errores++; log?.(`Error de IA para ${id}: ${String(error)}`); }
    }
  }));
  return resumen;
}
