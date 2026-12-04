import type { EventSource } from '../../../types/source';
import type { ClienteHttp, EventoCrudo } from '../tipos';

function desescapar(valor: string): string { return valor.replace(/\\([nN,;\\])/g, (_, c: string) => c.toLowerCase() === 'n' ? '\n' : c); }
function fechaIcal(linea: string | undefined, zona?: string): Partial<EventoCrudo> {
  if (!linea) return {};
  const separador = linea.indexOf(':');
  const cabecera = linea.slice(0, separador); const valor = linea.slice(separador + 1).trim();
  const tz = /(?:^|;)TZID=([^;:]+)/i.exec(cabecera)?.[1]?.replace(/^"|"$/g, '') ?? zona;
  const allDay = /VALUE=DATE(?:;|$)/i.test(cabecera) || /^\d{8}$/.test(valor);
  const start = allDay ? valor.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
    : valor.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/, '$1-$2-$3T$4:$5:$6$7');
  return { start, allDay, timezone: tz, floating: !allDay && !valor.endsWith('Z') };
}

export function parseIcal(texto: string): EventoCrudo[] {
  const lineas = texto.replace(/\r\n/g, '\n').split('\n').reduce<string[]>((acc, linea) => {
    if (/^[ \t]/.test(linea) && acc.length) acc[acc.length - 1] += linea.slice(1);
    else acc.push(linea);
    return acc;
  }, []);
  const zona = lineas.find(l => l.startsWith('X-WR-TIMEZONE:'))?.split(':').slice(1).join(':');
  const eventos: EventoCrudo[] = []; let bloque: string[] | null = null;
  for (const linea of lineas) {
    if (linea === 'BEGIN:VEVENT') { bloque = []; continue; }
    if (linea === 'END:VEVENT') {
      if (bloque) {
        const valor = (nombre: string) => bloque?.find(l => l.toUpperCase().startsWith(`${nombre}:`))?.slice(nombre.length + 1);
        const inicio = bloque.find(l => /^DTSTART[;:]/i.test(l));
        const fin = bloque.find(l => /^DTEND[;:]/i.test(l));
        const uid = valor('UID'); const fecha = fechaIcal(inicio, zona);
        if (uid && fecha.start) {
          const lugar = desescapar(valor('LOCATION') ?? ''); const geo = valor('GEO')?.split(';').map(Number);
          eventos.push({ externalId: uid, title: desescapar(valor('SUMMARY') ?? ''), start: fecha.start,
            end: fechaIcal(fin, fecha.timezone).start, timezone: fecha.timezone, allDay: fecha.allDay, floating: fecha.floating,
            description: desescapar(valor('DESCRIPTION') ?? ''), url: valor('URL'),
            ...( /^https?:\/\//i.test(lugar) ? { onlineUrl: lugar } : { venue: lugar || undefined, address: lugar || undefined }),
            latitude: geo?.[0], longitude: geo?.[1], status: valor('STATUS')?.toUpperCase() === 'CANCELLED' ? 'cancelled' : 'scheduled',
            tags: valor('CATEGORIES')?.split(/(?<!\\),/).map(desescapar), recurrente: Boolean(valor('RRULE')) });
        }
      }
      bloque = null; continue;
    }
    if (bloque) bloque.push(linea);
  }
  return eventos;
}

export async function adaptadorIcal(fuente: EventSource, ctx: { http: ClienteHttp }): Promise<EventoCrudo[]> {
  return parseIcal(await ctx.http.obtenerTexto(fuente.url));
}
