import { actionTitle, fold } from './actionCombos';
import type { CharacterSpell, CharacterAction } from '../types/character';

const normalized = (title: string) =>
  fold(title.replace(/^Reroll · /i, '').replace(/\s*\(Level \d+\)$/i, ''));

export function findChatSpell(spells: CharacterSpell[], title: string): {
  spell: CharacterSpell;
  action?: CharacterAction;
  optionIndex?: number;
} | undefined {
  const key = normalized(title);
  const candidates = spells
    .filter(spell => key === normalized(spell.name) || key.startsWith(normalized(spell.name) + ' · '))
    .sort((a, b) => b.name.length - a.name.length);
  const spell = candidates[0];
  if (!spell) return;

  for (const action of spell.actions || []) {
    const matchingOption = action.options?.findIndex(option =>
      key === normalized(actionTitle(spell, {...action, name: action.name + ' · ' + option.label}))
    ) ?? -1;
    if (matchingOption >= 0) return {spell, action, optionIndex: matchingOption};
  }
  const action = spell.actions?.find(action => key === normalized(actionTitle(spell, action)));
  return {spell, action};
}
