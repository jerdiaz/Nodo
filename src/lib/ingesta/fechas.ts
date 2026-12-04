export function zonaValida(tz: string): boolean {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

function partes(fecha: Date, tz: string): number[] {
  const formato = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(formato.formatToParts(fecha).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
  return [p.year, p.month, p.day, p.hour, p.minute, p.second];
}

export function offsetMinutos(fechaUtc: Date, tz: string): number {
  const [y, m, d, h, min, s] = partes(fechaUtc, tz);
  return (Date.UTC(y, m - 1, d, h, min, s) - Math.floor(fechaUtc.getTime() / 1000) * 1000) / 60000;
}

export function localAUtc(anio: number, mes: number, dia: number, hora: number, min: number, seg: number, tz: string): Date {
  const objetivo = Date.UTC(anio, mes - 1, dia, hora, min, seg);
  const offsets = new Set<number>();
  for (const delta of [-86400000, -43200000, 0, 43200000, 86400000]) offsets.add(offsetMinutos(new Date(objetivo + delta), tz));
  const opciones = [...offsets].map(offset => new Date(objetivo - offset * 60000)).sort((a, b) => a.getTime() - b.getTime());
  // En una hora repetida se elige la primera; en un hueco se avanza a la primera hora existente.
  const exacta = opciones.find(fecha => partes(fecha, tz).join() === [anio, mes, dia, hora, min, seg].join());
  if (exacta) return exacta;
  return opciones.find(fecha => {
    const [y, m, d, h, minuto, segundo] = partes(fecha, tz);
    return Date.UTC(y, m - 1, d, h, minuto, segundo) > objetivo;
  }) ?? opciones[0];
}

export function parsearFecha(valor: string, opciones: { timezone: string; floating?: boolean; allDay?: boolean }): Date {
  const fecha = valor.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(fecha);
  if (!match) return new Date(NaN);
  const [, y, mo, d, h, mi, s, offset] = match;
  const numeros = [Number(y), Number(mo), Number(d), Number(h ?? 0), Number(mi ?? 0), Number(s ?? 0)];
  const [anio, mes, dia, hora, minuto, segundo] = numeros;
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || minuto > 59 || segundo > 59 || new Date(Date.UTC(anio, mes - 1, dia)).getUTCDate() !== dia) return new Date(NaN);
  if (offset) return new Date(fecha.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return localAUtc(anio, mes, dia, hora, minuto, segundo, opciones.timezone);
}
