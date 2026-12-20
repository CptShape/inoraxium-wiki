import { expect, it } from 'vitest';
import type { CharacterData } from '../types/character';
import { applyCharacterTimeProgression } from './characterTime';

it('resolves legacy script statuses once, skips missing templates and removes only the applied copy', () => {
  const character: CharacterData = {
    id: 'qa', name: 'QA', race: 'Human', className: 'Mage',
    mainAttributes: [{ id: 'wis', name: 'Wisdom', value: '12' }],
    statuses: [{ id: 'focus', name: 'Focus', duration: '', durationType: 'custom', description: '', effects: [] }],
    scripts: [{
      id: 'watch-wis', name: 'Focus', watchIds: ['wis'], triggerIds: ['round-end'],
      conditions: [{
        id: 'threshold', leftId: 'wis', operator: 'gte', compareValue: '10',
        statusIds: ['missing', 'focus'], onFalse: 'remove',
      }],
    }],
  };
  const first = applyCharacterTimeProgression(character, 'end-turn');
  expect(first.scripts?.[0].conditions[0].statusEntries?.map(entry => entry.id)).toEqual(['focus']);
  expect(first.statuses).toHaveLength(2);
  expect(first.statuses?.[1].scriptSourceTemplateStatusId).toBe('focus');
  const second = applyCharacterTimeProgression(first, 'end-turn');
  expect(second.statuses).toHaveLength(2);
  const inactive = applyCharacterTimeProgression({
    ...second, mainAttributes: [{ id: 'wis', name: 'Wisdom', value: '8' }],
  }, 'end-turn');
  expect(inactive.statuses?.map(status => status.id)).toEqual(['focus']);
});
