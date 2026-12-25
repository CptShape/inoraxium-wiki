import type { CharacterSpell as Spell, CharacterEntryFolder as Folder } from '../types/character';
import { fold } from './actionCombos';
import { pathOf } from './inventoryFolders';
export const spellGroups = { Passive: '#ffff00', Special: '#0000ff', Uncategorised: '#00ffff' };
export const mechanics = [
  'magical melodies',
  'unfortissimo',
  'revan-i hayranan',
  'encouraging speech',
  'encouriging speech',
  'sing the pain away',
  'silent ades',
  'art of ambience',
  'detect tainted',
  'poxmaster’s will',
  "poxmaster's will",
];
export function mechanic(s: { name: string; mechanicId?: string }) {
  const id = fold(s.name || '');
  return s.mechanicId ?? (mechanics.includes(id) ? id : '');
}
export const spellKind = (s: Spell) => (s.passive ? 'Passive' : s.spellType || 'Active');
export function inGroup(s: Spell, folders: Folder[], group: string | null) {
  if (!group) return true;
  const path = pathOf(folders, s.folderId);
  if (group === 'Passive') return spellKind(s) === 'Passive' || path[0]?.name === 'Passive';
  if (group === 'Special') return s.special || path[0]?.name === 'Special';
  if (group === 'Uncategorised') return !path.length && !s.special && spellKind(s) !== 'Passive';
  return path.some((f) => f.id === group);
}
export function spellColor(s: Spell, folders: Folder[]) {
  if (s.color && s.customColor !== false) return s.color;
  return inGroup(s, folders, 'Passive')
    ? spellGroups.Passive
    : inGroup(s, folders, 'Special')
      ? spellGroups.Special
      : folders.find((f) => f.id === s.folderId)?.color || spellGroups.Uncategorised;
}
export function placement(group: string | null): Partial<Spell> {
  if (group === 'Passive') return { spellType: 'Passive', folderId: null };
  if (group === 'Special') return { special: true, folderId: null };
  return { folderId: group === 'Uncategorised' ? null : group };
}
export function spellFields(s: Partial<Spell>) {
  const {
    rarity,
    spellType,
    special,
    spellTags,
    targetType,
    range,
    durationLabel,
    damageType,
    locked,
    lockReason,
    customColor,
    mechanicId,
    dmPrompt,
    trigger,
  } = s;
  return {
    rarity,
    spellType,
    special,
    spellTags,
    targetType,
    range,
    durationLabel,
    damageType,
    locked,
    lockReason,
    customColor,
    mechanicId,
    dmPrompt,
    trigger,
  };
}
export const triggerNames = {
  'turn-start': 'Turn start',
  'turn-end': 'Turn end',
  cast: 'Spell cast',
  targeted: 'Targeted by spell',
  'deal-damage': 'Deal damage',
  damage: 'Take damage',
  status: 'Receive status',
  save: 'Saving throw',
  threshold: 'Resource drops to threshold',
};
