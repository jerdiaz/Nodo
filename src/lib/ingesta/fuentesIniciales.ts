import type { EventSource } from '../../types/source';

export const fuentesIniciales: EventSource[] = [
  { id: 'luma-bogota', name: 'Luma Bogotá', type: 'json_ld', url: 'https://luma.com/bogota', trustLevel: 'review_required', isActive: true },
  { id: 'luma-medellin', name: 'Luma Medellín', type: 'json_ld', url: 'https://luma.com/medellin', trustLevel: 'review_required', isActive: true },
  { id: 'luma-barranquilla', name: 'Luma Barranquilla', type: 'json_ld', url: 'https://luma.com/barranquilla', trustLevel: 'review_required', isActive: true },
  { id: 'luma-colombia', name: 'Luma Colombia', type: 'json_ld', url: 'https://luma.com/colombia', trustLevel: 'review_required', isActive: true },
  { id: 'luma-ciudad-de-mexico', name: 'Luma Ciudad de México', type: 'json_ld', url: 'https://luma.com/mexico-city', trustLevel: 'review_required', isActive: true },
  { id: 'luma-buenos-aires', name: 'Luma Buenos Aires', type: 'json_ld', url: 'https://luma.com/buenos-aires', trustLevel: 'review_required', isActive: true },
  { id: 'luma-sao-paulo', name: 'Luma São Paulo', type: 'json_ld', url: 'https://luma.com/sao-paulo', trustLevel: 'review_required', isActive: true },
  { id: 'eventbrite-bogota', name: 'Eventbrite Bogotá', type: 'json_ld', url: 'https://www.eventbrite.co/d/colombia--bogota/all-events/', trustLevel: 'review_required', isActive: false, maxDetailFetches: 15, notes: 'Inactiva: responde HTTP 405 a la IP del VPS (bloqueo anti-bots). Revisar terminos de uso antes de reactivar.' },
];
