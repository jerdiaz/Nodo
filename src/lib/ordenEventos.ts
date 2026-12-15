export function ordenarParaCartelera<T extends { startDate: Date; endDate: Date }>(
  events: readonly T[],
  ahora = Date.now(),
): T[] {
  return [...events].sort((a, b) => {
    const aTerminado = a.endDate.getTime() < ahora;
    const bTerminado = b.endDate.getTime() < ahora;

    if (aTerminado !== bTerminado) return aTerminado ? 1 : -1;
    return aTerminado
      ? b.startDate.getTime() - a.startDate.getTime()
      : a.startDate.getTime() - b.startDate.getTime();
  });
}
