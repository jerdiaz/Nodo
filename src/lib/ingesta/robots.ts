export interface ReglaRobots { userAgents: string[]; reglas: { tipo: 'allow' | 'disallow'; ruta: string }[] }

export function parseRobots(texto: string): ReglaRobots[] {
  const grupos: ReglaRobots[] = [];
  let actual: ReglaRobots | null = null;
  let tieneReglas = false;
  for (const linea of texto.split(/\r?\n/)) {
    const limpia = linea.replace(/\s*#.*$/, '').trim();
    const pos = limpia.indexOf(':');
    if (pos < 0) continue;
    const campo = limpia.slice(0, pos).trim().toLowerCase();
    const valor = limpia.slice(pos + 1).trim();
    if (campo === 'user-agent') {
      if (!actual || tieneReglas) { actual = { userAgents: [], reglas: [] }; grupos.push(actual); tieneReglas = false; }
      actual.userAgents.push(valor.toLowerCase());
    } else if ((campo === 'allow' || campo === 'disallow') && actual) {
      actual.reglas.push({ tipo: campo, ruta: valor }); tieneReglas = true;
    }
  }
  return grupos;
}

export function permitido(grupos: ReglaRobots[], userAgent: string, ruta: string): boolean {
  const agente = userAgent.toLowerCase();
  const longitud = Math.max(0, ...grupos.flatMap(g => g.userAgents.filter(token => token !== '*' && agente.includes(token)).map(token => token.length)));
  const elegidos = longitud ? grupos.filter(g => g.userAgents.some(token => token !== '*' && agente.includes(token) && token.length === longitud)) : grupos.filter(g => g.userAgents.includes('*'));
  let mejor = -1; let permitir = true;
  for (const grupo of elegidos) for (const regla of grupo.reglas) {
    if (!regla.ruta) continue;
    const patron = '^' + regla.ruta.split('*').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$');
    if (!new RegExp(patron).test(ruta)) continue;
    const longitud = regla.ruta.replace(/[*$]/g, '').length;
    if (longitud > mejor || (longitud === mejor && regla.tipo === 'allow')) { mejor = longitud; permitir = regla.tipo === 'allow'; }
  }
  return permitir;
}
