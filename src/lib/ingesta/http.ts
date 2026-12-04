import { parseRobots, permitido, type ReglaRobots } from './robots';
import type { ClienteHttp } from './tipos';

export class ErrorRobots extends Error { constructor(url: string) { super(`Robots deniega ${url}`); this.name = 'ErrorRobots'; } }

export function crearClienteHttp(opciones: { fetchImpl?: typeof fetch; userAgent?: string; pausaMs?: number; timeoutMs?: number; maxBytes?: number; dormir?: (ms: number) => Promise<void>; ahora?: () => number } = {}): ClienteHttp {
  const { fetchImpl = fetch, userAgent = 'InnvitaBot/1.0 (+https://innvita.funconceptos.org/acerca)', pausaMs = 1000, timeoutMs = 15000, maxBytes = 5 * 1024 * 1024, dormir = ms => new Promise<void>(resolve => setTimeout(resolve, ms)), ahora = () => Date.now() } = opciones;
  const cache = new Map<string, Promise<ReglaRobots[] | null>>();
  const ultimas = new Map<string, number>();
  const pendientes = new Map<string, Promise<void>>();
  async function peticion(url: string, accept: string): Promise<Response> {
    const host = new URL(url).host;
    const anterior = pendientes.get(host) ?? Promise.resolve();
    let liberar!: () => void;
    const actual = new Promise<void>(resolve => { liberar = resolve; });
    pendientes.set(host, anterior.then(() => actual));
    await anterior;
    try {
      const espera = (ultimas.get(host) ?? 0) + pausaMs - ahora();
      if (ultimas.has(host) && espera > 0) await dormir(espera);
      ultimas.set(host, ahora());
      return await fetchImpl(url, { headers: { 'User-Agent': userAgent, Accept: accept }, signal: AbortSignal.timeout(timeoutMs) });
    } finally { liberar(); }
  }
  async function leer(response: Response): Promise<string> {
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes) throw new Error('Respuesta demasiado grande');
    const reader = response.body?.getReader();
    if (!reader) {
      const texto = await response.text();
      if (new TextEncoder().encode(texto).length > maxBytes) throw new Error('Respuesta demasiado grande');
      return texto;
    }
    const partes: Uint8Array[] = []; let tamano = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      tamano += value.length;
      if (tamano > maxBytes) { await reader.cancel(); throw new Error('Respuesta demasiado grande'); }
      partes.push(value);
    }
    const bytes = new Uint8Array(tamano); let indice = 0;
    for (const parte of partes) { bytes.set(parte, indice); indice += parte.length; }
    return new TextDecoder().decode(bytes);
  }
  return { async obtenerTexto(url) {
    const destino = new URL(url);
    if (!['http:', 'https:'].includes(destino.protocol)) throw new Error('URL no HTTP');
    const origen = destino.origin;
    if (!cache.has(origen)) cache.set(origen, (async () => {
      try {
        const respuesta = await peticion(`${origen}/robots.txt`, 'text/plain');
        if (respuesta.status === 404 || respuesta.status === 410) return [];
        if (!respuesta.ok) return null;
        return parseRobots(await leer(respuesta));
      } catch { return null; }
    })());
    const reglas = await cache.get(origen);
    if (!reglas || !permitido(reglas, userAgent, destino.pathname + destino.search)) throw new ErrorRobots(url);
    const respuesta = await peticion(url, 'text/html, text/calendar, application/ld+json, application/json;q=0.9, */*;q=0.5');
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}: ${url}`);
    return leer(respuesta);
  } };
}
