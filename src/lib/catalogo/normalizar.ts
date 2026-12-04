export function claveTexto(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[.,'’()]/g, ' ').replace(/\s+/g, ' ').trim();
}
