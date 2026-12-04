import { claveTexto } from './normalizar';

export const CATEGORIAS = [
  { id: 'tecnologia', nombre: 'Tecnología', claves: ['tecno', 'tech', 'program', 'software', 'ia', 'ai', 'inteligencia artificial', 'datos', 'web', 'cripto', 'blockchain', 'hackat', 'ciberseg', 'cloud', 'devops'] },
  { id: 'emprendimiento', nombre: 'Emprendimiento', claves: ['emprend', 'startup', 'pitch', 'fundador', 'founder', 'innovaci', 'incubad', 'acelerad', 'inversion'] },
  { id: 'negocios', nombre: 'Negocios', claves: ['negocio', 'ventas', 'marketing', 'finanz'] },
  { id: 'diseno', nombre: 'Diseño', claves: ['disen', 'ux', 'ui'] },
  { id: 'educacion', nombre: 'Educación', claves: ['educa', 'curso', 'taller', 'charla', 'clase'] },
  { id: 'cultura', nombre: 'Cultura', claves: ['arte', 'music', 'cine', 'fiesta', 'gastro', 'comida', 'literat', 'fotograf'] },
  { id: 'comunidad', nombre: 'Comunidad', claves: ['networking', 'comunidad', 'voluntari', 'meetup'] },
  { id: 'bienestar', nombre: 'Bienestar', claves: ['yoga', 'deporte', 'salud', 'bienestar', 'mental'] },
] as const;

export type CategoriaId = (typeof CATEGORIAS)[number]['id'];

export function esCategoria(v: unknown): v is CategoriaId {
  return typeof v === 'string' && CATEGORIAS.some((categoria) => categoria.id === v);
}

function coincide(texto: string, clave: string): boolean {
  const palabras = claveTexto(texto).split(' ');
  const raiz = claveTexto(clave).split(' ');
  return palabras.some((_, indice) => raiz.every((parte, desplazamiento) => {
    const palabra = palabras[indice + desplazamiento];
    return palabra && (parte.length <= 2 ? palabra === parte : palabra.startsWith(parte));
  }));
}

export function inferirCategoria(input: { tags: string[]; title: string; description: string }): CategoriaId | undefined {
  let mejor: CategoriaId | undefined;
  let mayor = 0;
  for (const categoria of CATEGORIAS) {
    const puntaje = categoria.claves.reduce((total, clave) => total
      + (input.tags.some((tag) => coincide(tag, clave)) ? 3 : 0)
      + (coincide(input.title, clave) ? 2 : 0)
      + (coincide(input.description, clave) ? 1 : 0), 0);
    if (puntaje > mayor) { mayor = puntaje; mejor = categoria.id; }
  }
  return mejor;
}
