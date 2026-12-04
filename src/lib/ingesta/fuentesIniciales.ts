import type { EventSource } from '../../types/source';

export const fuentesIniciales: EventSource[] = [
  { id: 'luma-bogota', name: 'Luma Bogotá', type: 'json_ld', url: 'https://luma.com/bogota', trustLevel: 'review_required', isActive: true },
  { id: 'luma-medellin', name: 'Luma Medellín', type: 'json_ld', url: 'https://luma.com/medellin', trustLevel: 'review_required', isActive: true },
  { id: 'eventbrite-bogota', name: 'Eventbrite Bogotá', type: 'json_ld', url: 'https://www.eventbrite.co/d/colombia--bogota/all-events/', trustLevel: 'review_required', isActive: true, maxDetailFetches: 15, notes: 'Revisar terminos de uso antes de obtener detalles; limitar solicitudes.' },
];
