import { combatSnapshot, quickCharacter } from './battleEncounter';
import { applyEffects, type BattleMessage } from './battleEvents';
import { applyCharacterTimeProgression } from './characterTime';
import { buildCharacterFormulaContext } from './characterContext';
import type { Sheet } from './actionBlueprint';
import type { CharacterData } from '../types/character';

export const defaults = {
  hp: 1000,
  armor: 150,
  ac: 15,
  armorType: 1,
  damageType: 'Physical',
  resistance: 0,
  hit: 'auto',
  save: 'auto',
  group: 0,
};
export function dummy(config: typeof defaults) {
  const c = quickCharacter(
    {
      name: 'Test target',
      hp: config.hp,
      armor: config.armor,
      ac: config.ac,
      armorType: config.armorType,
      initiative: 0,
      ap: { combat: 4, reaction: 1, movement: 4 },
    },
    'practice',
  );
  const name = config.damageType.trim();
  c.resistances = name
    ? [{ id: 'resistance_' + name.toLowerCase().replace(/\s+/g, '_'), name, value: String(config.resistance) }]
    : [];
  return c;
}
export type Practice = {
  sheet: Sheet;
  target: CharacterData;
  config: typeof defaults;
  round: number;
  note: string;
};
export function practice(sheet: Sheet, config = defaults): Practice {
  return { sheet: structuredClone(sheet), target: dummy(config), config: { ...config }, round: 1, note: '' };
}
export function simulate(state: Practice, sheet: Sheet, message: BattleMessage) {
  const { config, target } = state;
  const groups = message.groups || [];
  const group = groups[config.group] || groups[0];
  if (!group) return { ...state, sheet, note: 'Hedefe uygulanacak etki yok.' };
  const effects = structuredClone(group.effects);
  for (const op of effects) {
    if (op.attack !== undefined && config.hit !== 'auto') {
      op.natural = config.hit === 'miss' ? 1 : config.hit === 'critical' ? 20 : 10;
      op.forcedCritical = config.hit === 'critical';
      if (config.hit === 'hit') op.attack = combatSnapshot(target).vitals.ac + 1;
    }
    if (op.save && config.save !== 'auto') op.save.dc = config.save === 'success' ? -100000 : 100000;
  }
  try {
    const out = applyEffects(structuredClone(target), effects, undefined, {
      actorSheet:sheet,actorValues:sheet.values,projectileName:message.title,
      actorMod: sheet.values.int_mod,
      actorLevel: sheet.values.level,
      actorTags: sheet.tags,
      actorStatuses: sheet.statuses,
    });
    return {
      ...state,
      sheet,
      target: out.sheet,
      note: [
        group.label,
        groups.length > 1 ? 'Tek hedef · ' + groups.length + ' gruptan biri' : '',
        out.damageDealt + ' hasar',
        out.restored ? '+' + out.restored + ' HP' : '',
        ...out.notices,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  } catch (e) {
    return { ...state, sheet, note: 'Bu etki Battle Tracker kararı gerektiriyor · ' + (e as Error).message };
  }
}
export function advancePractice(s: Practice, c: CharacterData): Practice {
  const updated = applyCharacterTimeProgression(structuredClone({ ...c, ...s.sheet }), 'end-turn');
  const sheet = {
    ...s.sheet,
    bars: updated.bars || [],
    statuses: updated.statuses || [],
    inventory: updated.inventory || [],
    spells: updated.spells || [],
    features: updated.features,
    values: buildCharacterFormulaContext(updated),
  };
  return {
    ...s,
    sheet,
    target: applyCharacterTimeProgression(structuredClone(s.target), 'end-turn'),
    round: s.round + 1,
    note: 'Tur ilerledi',
  };
}
