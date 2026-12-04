import type { APIRoute } from 'astro';
import { filterEvents, getEvents, getFilterCities } from '../../lib/firebase/events';
import { getCiudad, resolverCiudad } from '../../lib/catalogo/ciudades';
import { claveTexto } from '../../lib/catalogo/normalizar';

// Las ciudades que se pueden filtrar en la cabecera, con cuantos eventos
// proximos tiene cada una.
//
// Salen del catalogo y no de Places a proposito: esto es un filtro, y ofrecer
// una ciudad sin eventos lleva a un listado vacio. Cada sugerencia de aqui
// devuelve resultados por construccion. Places manda en el formulario de
// publicar, que es donde si hace falta poder nombrar cualquier sitio.
//
// Es publico -la cabecera la ve tambien quien no ha entrado- y por eso no
// puede apoyarse en Places, que se paga por llamada. Como el catalogo cambia
// despacio, se deja cachear cinco minutos: quien escribe en el campo lo pide
// una vez y el navegador lo reutiliza el resto de la visita.
export const GET: APIRoute = async () => {
  const cuenta = new Map<string, { id: string; nombre: string; eventos: number }>();

  try {
    const proximos = filterEvents(await getEvents(), { timeframe: 'upcoming' });
    const ciudades = getFilterCities(proximos);

    for (const evento of proximos) {
      if (!evento.city && !evento.cityId) {
        continue;
      }

      const ciudad = (evento.cityId ? getCiudad(evento.cityId) : undefined) ?? resolverCiudad(evento.city, evento.country);
      if (!ciudad && !evento.city) continue;
      const id = ciudad?.id ?? claveTexto(evento.city!);
      const nombre = ciudades.find((item) => item.id === id)?.name ?? evento.city!;
      const actual = cuenta.get(id);
      cuenta.set(id, { id, nombre, eventos: (actual?.eventos ?? 0) + 1 });
    }
  } catch (error) {
    console.warn('No se pudieron obtener las ciudades del catálogo:', error);
  }

  // Primero las que mas eventos tienen: al abrir el campo sin escribir nada,
  // lo util es ver donde esta pasando algo.
  const ciudades = [...cuenta.values()]
    .sort((a, b) => b.eventos - a.eventos || a.nombre.localeCompare(b.nombre, 'es'));

  return new Response(JSON.stringify({ ciudades }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  });
};
