export const immune = (value: unknown) => /^(immune|immunity)$/i.test(String(value).trim());

export function afterResistance(damage: number, percent: number) {
  return Math.max(0, Number((damage * (100 - percent) / 100).toFixed(6)));
}

export const resistanceLabel = (value: number, immunity: boolean) =>
  immunity ? 'IMMUNE' : (value < 0 ? '−' : '') + '%' + Math.abs(value);
