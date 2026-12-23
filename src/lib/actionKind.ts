import type { CharacterAction, ActionOption } from '../types/character';
import type { Entry } from './actionBlueprint';
import { actionTitle, fold } from './actionCombos';

const attackName = /\b(attack|damage|dmg|saldiri|hasar|hasari)\b/;

function offensiveMode(mode: CharacterAction | ActionOption) {
  return mode.macros?.some(m => m.bardDamage || attackName.test(fold(m.name || '')))
    || mode.battleEvent?.some(group => [group.effects, group.combo].some(list =>
      list?.some(op => op.attackRoll !== undefined || op.attack !== undefined ||
        ['damage', 'currentHpDamage', 'bleed'].includes(op.kind) || (op.status?.turnDamage ?? 0) > 0)));
}

// Discovery only. A damaging save or status must not trigger weapon attack costs or crits.
function hasAttack(action: CharacterAction) {
  const settings = action.battleSettings;
  return action.category === 'Attack' || offensiveMode(action)
    || action.options?.some(offensiveMode)
    || action.mechanic === 'stab' || (action.mechanic === 'infection' && !!action.mixture)
    || (settings?.enabled && settings.target !== 'self' && (settings.check === 'attack'
      || [settings.landed, settings.resisted, settings.afterChecks].some(ops =>
        ops?.some(op => op.kind === 'damage' && op.recipient === 'target'))));
}

export function actionKind(entry: Entry, action: CharacterAction) {
  if (action.category) return action.category;
  if (hasAttack(action)) return 'Attack';
  const text = fold([actionTitle(entry, action), ...(action.macros || []).map(m => m.name)].join(' '));
  if (/\b(heals?|healing|reprise)\b/.test(text)) return 'Heal';
  if (attackName.test(text)) return 'Attack';
  if (/\b(evasion|countermelody|reflectivity|armor)\b/.test(text)) return 'Defense';
  if (/\b(melody|unfortissimo|hayranan|taunt|stun)\b/.test(text)) return 'Control';
  return 'Utility';
}
export function matchesActionKind(entry: Entry, action: CharacterAction, kind: string) {
  if (kind === 'All' || actionKind(entry,action) === kind) return true;
  return kind === 'Attack' && !!hasAttack(action);
}
