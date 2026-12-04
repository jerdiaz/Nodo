import type { NodoEvent } from '../../types/event';

export interface EventoCrudo {
  externalId: string; title: string; description?: string; url?: string; start: string; end?: string;
  timezone?: string; allDay?: boolean; floating?: boolean; venue?: string; address?: string;
  city?: string; region?: string; countryCode?: string; latitude?: number; longitude?: number;
  onlineUrl?: string; attendanceMode?: 'offline' | 'online' | 'mixed';
  status?: 'scheduled' | 'cancelled' | 'postponed'; imageUrl?: string; organizerName?: string; organizerUrl?: string;
  tags?: string[]; price?: number; currency?: string; recurrente?: boolean;
}

export type EventoNormalizado = Pick<NodoEvent, 'slug' | 'title' | 'description' | 'modality' |
  'city' | 'cityId' | 'country' | 'venue' | 'address' | 'latitude' | 'longitude' |
  'startDate' | 'endDate' | 'timezone' | 'tags' | 'category' | 'bannerUrl' | 'price' |
  'currency' | 'originType' | 'moderationStatus' | 'sourceId' | 'sourceName' |
  'externalId' | 'externalUrl' | 'sourceAttribution' | 'cancelled' | 'organizingEntity'> & {
  clave: string; avisos: string[];
};

export interface ResumenFuente {
  fuenteId: string; encontrados: number; descartados: Record<string, number>;
  creados: number; actualizados: number; duplicados: number; sinCambios: number;
  pendientesRevision: number; errores: string[]; muestra: EventoNormalizado[];
}

export interface ClienteHttp { obtenerTexto(url: string): Promise<string> }
