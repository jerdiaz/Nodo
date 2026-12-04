import type { EventCountryCode } from '../../types/event';
import { claveTexto } from './normalizar';

export interface Ciudad {
  id: string;
  name: string;
  countryCode: EventCountryCode;
  aliases: string[];
  timezone: string;
}

export const CIUDADES: Ciudad[] = [
  { id: 'bogota', name: 'Bogotá', countryCode: 'CO', aliases: ['Bogotá D.C.', 'Bogota DC', 'Santa Fe de Bogotá', 'Bogotá, Distrito Capital'], timezone: 'America/Bogota' },
  { id: 'medellin', name: 'Medellín', countryCode: 'CO', aliases: ['Medellin'], timezone: 'America/Bogota' },
  { id: 'cali', name: 'Cali', countryCode: 'CO', aliases: ['Santiago de Cali'], timezone: 'America/Bogota' },
  { id: 'barranquilla', name: 'Barranquilla', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'cartagena', name: 'Cartagena', countryCode: 'CO', aliases: ['Cartagena de Indias'], timezone: 'America/Bogota' },
  { id: 'bucaramanga', name: 'Bucaramanga', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'pereira', name: 'Pereira', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'manizales', name: 'Manizales', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'santa-marta', name: 'Santa Marta', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'cucuta', name: 'Cúcuta', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'ibague', name: 'Ibagué', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'villavicencio', name: 'Villavicencio', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'pasto', name: 'Pasto', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'monteria', name: 'Montería', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'neiva', name: 'Neiva', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'armenia', name: 'Armenia', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'popayan', name: 'Popayán', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'valledupar', name: 'Valledupar', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'sincelejo', name: 'Sincelejo', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'san-andres', name: 'San Andrés', countryCode: 'CO', aliases: ['San Andres Islas', 'San Andrés Isla', 'San Andrés y Providencia'], timezone: 'America/Bogota' },
  { id: 'galapa', name: 'Galapa', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'tunja', name: 'Tunja', countryCode: 'CO', aliases: [], timezone: 'America/Bogota' },
  { id: 'ciudad-de-mexico', name: 'Ciudad de México', countryCode: 'MX', aliases: ['CDMX', 'Mexico City', 'Ciudad de Mexico', 'Distrito Federal'], timezone: 'America/Mexico_City' },
  { id: 'guadalajara', name: 'Guadalajara', countryCode: 'MX', aliases: [], timezone: 'America/Mexico_City' },
  { id: 'monterrey', name: 'Monterrey', countryCode: 'MX', aliases: [], timezone: 'America/Monterrey' },
  { id: 'buenos-aires', name: 'Buenos Aires', countryCode: 'AR', aliases: ['CABA'], timezone: 'America/Argentina/Buenos_Aires' },
  { id: 'cordoba-ar', name: 'Córdoba', countryCode: 'AR', aliases: ['Cordoba Argentina'], timezone: 'America/Argentina/Cordoba' },
  { id: 'santiago', name: 'Santiago', countryCode: 'CL', aliases: ['Santiago de Chile'], timezone: 'America/Santiago' },
  { id: 'lima', name: 'Lima', countryCode: 'PE', aliases: [], timezone: 'America/Lima' },
  { id: 'quito', name: 'Quito', countryCode: 'EC', aliases: [], timezone: 'America/Guayaquil' },
  { id: 'guayaquil', name: 'Guayaquil', countryCode: 'EC', aliases: [], timezone: 'America/Guayaquil' },
  { id: 'caracas', name: 'Caracas', countryCode: 'VE', aliases: [], timezone: 'America/Caracas' },
  { id: 'ciudad-de-panama', name: 'Ciudad de Panamá', countryCode: 'PA', aliases: ['Panama City', 'Ciudad de Panama'], timezone: 'America/Panama' },
  { id: 'san-jose-cr', name: 'San José', countryCode: 'CR', aliases: ['San Jose Costa Rica'], timezone: 'America/Costa_Rica' },
  { id: 'montevideo', name: 'Montevideo', countryCode: 'UY', aliases: [], timezone: 'America/Montevideo' },
  { id: 'asuncion', name: 'Asunción', countryCode: 'PY', aliases: [], timezone: 'America/Asuncion' },
  { id: 'la-paz', name: 'La Paz', countryCode: 'BO', aliases: [], timezone: 'America/La_Paz' },
  { id: 'santa-cruz-de-la-sierra', name: 'Santa Cruz de la Sierra', countryCode: 'BO', aliases: ['Santa Cruz'], timezone: 'America/La_Paz' },
  { id: 'santo-domingo', name: 'Santo Domingo', countryCode: 'DO', aliases: [], timezone: 'America/Santo_Domingo' },
  { id: 'san-juan-pr', name: 'San Juan', countryCode: 'PR', aliases: ['San Juan Puerto Rico'], timezone: 'America/Puerto_Rico' },
  { id: 'ciudad-de-guatemala', name: 'Ciudad de Guatemala', countryCode: 'GT', aliases: ['Guatemala City'], timezone: 'America/Guatemala' },
  { id: 'san-salvador', name: 'San Salvador', countryCode: 'SV', aliases: [], timezone: 'America/El_Salvador' },
  { id: 'tegucigalpa', name: 'Tegucigalpa', countryCode: 'HN', aliases: [], timezone: 'America/Tegucigalpa' },
  { id: 'managua', name: 'Managua', countryCode: 'NI', aliases: [], timezone: 'America/Managua' },
  { id: 'la-habana', name: 'La Habana', countryCode: 'CU', aliases: ['Havana'], timezone: 'America/Havana' },
  { id: 'sao-paulo', name: 'São Paulo', countryCode: 'BR', aliases: ['Sao Paulo'], timezone: 'America/Sao_Paulo' },
  { id: 'rio-de-janeiro', name: 'Río de Janeiro', countryCode: 'BR', aliases: ['Rio de Janeiro'], timezone: 'America/Sao_Paulo' },
];

export function getCiudad(id: string): Ciudad | undefined {
  return CIUDADES.find((ciudad) => ciudad.id === id);
}

export function resolverCiudad(texto: string | undefined, countryCode?: string): Ciudad | null {
  if (!texto) return null;
  const clave = claveTexto(texto);
  const variantes = [clave, claveTexto(texto.split(',')[0]).replace(/\s+(?:d\s*c|distrito capital)$/, '')];
  const coincidencias = CIUDADES.filter((ciudad) =>
    [ciudad.name, ...ciudad.aliases].some((nombre) => variantes.includes(claveTexto(nombre))));
  return countryCode
    ? coincidencias.find((ciudad) => ciudad.countryCode === countryCode.toUpperCase()) ?? null
    : coincidencias[0] ?? null;
}
