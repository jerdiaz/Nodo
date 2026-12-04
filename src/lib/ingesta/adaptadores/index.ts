import { adaptadorIcal } from './ical';
import { adaptadorJsonLd } from './jsonld';

export const adaptadores = { ical: adaptadorIcal, json_ld: adaptadorJsonLd, api: async () => { throw new Error('api no implementado'); } };
