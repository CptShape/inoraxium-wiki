import { spellLevel } from './combatRules';

// Inventory already stores Mythic as "mythical". Keep existing item IDs and exports compatible.
export const rarityDefaults = { common: 1, uncommon: 1.6, rare: 3, epic: 5, legendary: 8, mythical: 10 };
export type Rarity = keyof typeof rarityDefaults;
export const rarities = Object.keys(rarityDefaults) as Rarity[];
export const rarityNames = {
  common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythical: 'Mythic',
};
export function recommendedRarity(level?: string): Rarity {
  return rarities[Math.max(0, Math.min(rarities.length - 1, (spellLevel(level) ?? 1) - 1))];
}
export function sourceRarity(entry?: object): Rarity | undefined {
  if (!entry) return;
  if ('rarity' in entry) {
    if (entry.rarity === 'mythic') return 'mythical';
    if (rarities.includes(entry.rarity as Rarity)) return entry.rarity as Rarity;
    if (entry.rarity === 'unique') return; // Legacy, outside the six-tier scale.
  }
  if ('magicSchool' in entry || 'level' in entry && typeof entry.level === 'string')
    return recommendedRarity('level' in entry && typeof entry.level === 'string' ? entry.level : undefined);
  if ('quantity' in entry) return 'common';
}
export function rarityMultiplier(rarity?: Rarity, overrides?: Partial<Record<Rarity, number>>) {
  if (!rarity) return 1;
  const n = overrides?.[rarity] ?? rarityDefaults[rarity];
  if (!Number.isFinite(n) || n <= 0) throw Error(rarityNames[rarity] + ' çarpanı pozitif olmalı.');
  return n;
}
