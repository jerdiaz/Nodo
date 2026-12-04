import { claveTexto } from './normalizar';

export function limpiarEtiqueta(raw: string): string | null {
  const limpia = raw.replace(/^#+/, '').replace(/[^\p{L}\p{N} _-]/gu, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  // Una etiqueta sin ninguna letra ni cifra ("_", "-") es lo que queda de un
  // @usuario o un emoji suelto: no dice nada y solo ensucia la ficha.
  return limpia && /[\p{L}\p{N}]/u.test(limpia) ? limpia : null;
}

export function limpiarEtiquetas(lista: string[], max = 10): string[] {
  const vistas = new Set<string>();
  const resultado: string[] = [];
  for (const raw of lista) {
    const tag = limpiarEtiqueta(raw);
    if (!tag) continue;
    const clave = claveTexto(tag);
    if (!vistas.has(clave)) { vistas.add(clave); resultado.push(tag); }
    if (resultado.length >= max) break;
  }
  return resultado;
}
