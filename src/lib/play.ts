import { movementBudget } from './damage';
import { actionKey, fold, grantedSteps, type ActionCombo, type ActionRow } from './actionCombos';
import {
  castPlan,
  executeAction,
  isAutomation,
  itemPlan,
  prepareAction,
  previewAction,
  resolve,
  targets,
  weaponChoices,
  type Entry,
  type Sheet,
  type Target,
} from './actionBlueprint';
import type { CharacterAction, CharacterData } from '../types/character';
import { buildCharacterFormulaContext } from './characterContext';

export const rowKey = (r: ActionRow) =>
  actionKey({ source: r.source, entryId: r.entry.id, actionId: r.action.id });
export type PlayInput = {
  index?: number;
  units?: number;
  movementAP?: number;
  text?: string;
  ingredients?: number[];
};
export function inspectPlay(
  entry: Entry,
  raw: CharacterAction,
  choices: Target[],
  combat: boolean,
  input: PlayInput = {},
) {
  const base = weaponChoices(raw, choices);
  const units = input.units ?? base.spend?.min ?? 0;
  const read = (index: number) => {
    const movement = movementBudget(base, choices, index);
    const amount = movement?.separate ? input.movementAP : input.units;
    const action = prepareAction(base, choices, index, units, input.movementAP, entry);
    const preview = previewAction(entry, action, choices, combat);
    return { index, action, movement, amount, ...preview };
  };
  let result = read(input.index !== undefined && base.options?.[input.index] ? input.index : 0);
  if (input.index === undefined && result.reason && base.options?.length) {
    for (let i = 1; i < base.options.length; i++) {
      const next = read(i);
      if (!next.reason) {
        result = next;
        break;
      }
    }
  }
  const { action, reason: blocked } = result;
  const plan = isAutomation(action.automation)
    ? castPlan(itemPlan(entry, action, choices)!, choices, combat)
    : undefined;
  const text = input.text?.trim() || '';
  const required =
    (result.movement && result.amount === undefined ? 'Harcanacak Movement AP miktarını gir.' : '') ||
    (action.detailPrompt && (!text || text.length > 100) ? action.detailPrompt : '') ||
    (base.mechanic === 'mending' &&
      (!text || text.length > 100
        ? 'Nesneyi belirt.'
        : base.triedObjects?.some((x) => fold(x) === fold(text))
          ? 'Bu nesne bugün denendi.'
          : '')) ||
    (base.mechanic === 'loveAttack' && (!Number.isSafeInteger(units) || units < 0)
      ? 'Mesafe indirimini kontrol et.'
      : '') ||
    (base.mechanic === 'blightForge' && !text ? 'Üretilecek eşyanın etkisini yaz.' : '') ||
    (base.mixture &&
    (input.ingredients?.length !== base.mixture.count ||
      new Set(input.ingredients).size !== base.mixture.count ||
      input.ingredients.some((i) => !Number.isInteger(i) || !base.mixture!.effects[i]))
      ? base.mixture.count + ' farklı etki seç.'
      : '');
  const local = entry.localVariables?.some(
    (v) => v.kind === 'input' && action.macros?.some((m) => m.formula.includes('@@' + v.id)),
  );
  const locked = 'locked' in entry && entry.locked;
  const state = locked
    ? 'Locked'
    : !plan
      ? 'Manual'
      : blocked
        ? 'Unavailable'
        : required || local || plan.extraTargetAP
          ? 'Input Required'
          : 'Ready';
  const hasTarget =
    action.battleEvent?.length ||
    (action.battleSettings?.enabled && action.battleSettings.target !== 'self') ||
    action.macros?.some(
      (m) =>
        /^(damage|hasar|heal|iyileş)/i.test(m.name) ||
        (m.resultFormat === 'percent' && action.category === 'Heal'),
    );
  const flags = [
    plan ? 'Auto' : 'Manual',
    hasTarget && 'Target',
    state === 'Input Required' && 'Input',
    (('dmPrompt' in entry && entry.dmPrompt) ||
      (action.manualOutcome && !hasTarget && !plan?.gains.length && !plan?.statuses.length)) &&
      'DM',
  ].filter(Boolean) as string[];
  const costs = (plan?.costs || []).map((rule) => {
    const t = resolve(rule, choices);
    return {
      key: rule.kind + ':' + (t?.id || rule.targetId),
      amount: rule.amount,
      name:
        ({ bar_cap: 'CAP', bar_map: 'MAP', bar_rap: 'RAP' } as Record<string, string>)[t?.id || ''] ||
        t?.name ||
        rule.name,
    };
  });
  return { ...result, entry, base, units, plan, state, flags, costs, reason: blocked || required || '' };
}
export type PlayCheck = ReturnType<typeof inspectPlay>;
// Always start from the untouched action. Prepared rolls have already substituted the spend.
export function spendPreview(check: PlayCheck, choices: Target[]) {
  const { entry, base, index, movement, units } = check;
  if (movement) {
    const at = (n: number) => prepareAction(base, choices, index, movement.separate ? units : n, n, entry);
    return [at(movement.min), at(movement.max)] as const;
  }
  const variable = base.spend;
  if (
    !variable ||
    variable.gain ||
    base.magazine ||
    !(base.options?.[index]?.macros ?? base.macros)?.some(
      (m) => m.damage?.base?.includes('@units') || m.formula.includes('$units'),
    )
  )
    return;
  const bar = choices.find((t) => t.kind === 'bar' && t.id === variable.bar);
  if (!bar || !Number.isFinite(bar.base)) return;
  const fixed = [...(base.automation?.costs ?? []), ...(base.options?.[index]?.costs ?? [])]
    .filter((c) => c.targetId === bar.id)
    .reduce((n, c) => n + c.amount, 0);
  const maximum = Math.floor(bar.base - fixed);
  if (maximum < variable.min) return;
  return [
    prepareAction(base, choices, index, variable.min, undefined, entry),
    prepareAction(base, choices, index, maximum, undefined, entry),
  ] as const;
}

export function nextSheet(sheet: Sheet, paid: ReturnType<typeof executeAction>, character?: CharacterData): Sheet {
  const attributes = sheet.attributes.map((a) =>
    paid.attributeChanges.has('attribute:' + a.id)
      ? { ...a, value: String(paid.attributeChanges.get('attribute:' + a.id)) }
      : a,
  );
  const { inventory, bars, statuses, features, spells, generalItems, talentState } = paid;
  const next = { ...sheet, inventory, bars, statuses, features, spells, generalItems, talentState, attributes };
  const values = { ...sheet.values };
  if (character) {
    const merge = <T extends { id: string }>(a?: T[]) =>
      a?.map((x) => ({ ...x, ...attributes.find((v) => v.id === x.id) }));
    Object.assign(
      values,
      buildCharacterFormulaContext({
        ...character,
        ...next,
        mainAttributes: merge(character.mainAttributes),
        skills: merge(character.skills),
        otherAttributes: merge(character.otherAttributes),
        secondaryAttributes: merge(character.secondaryAttributes),
      }),
    );
  } else for (const b of bars) values[b.id + '_current'] = Number(b.currentValue);
  for (const [key, v] of paid.attributeChanges) if (key.startsWith('attribute:')) values[key.slice(10)] = v;
  return { ...next, values };
}
export function planCombo(
  combo: ActionCombo,
  rows: ActionRow[],
  initial: Sheet,
  skip: string[] = [],
  inputs: Record<string, PlayInput> = {},
) {
  let sheet = structuredClone(initial);
  const granted = grantedSteps(rows);
  const totals = new Map<string, { name: string; amount: number }>();
  const steps = combo.steps.map((step) => {
    if (skip.includes(step.id)) return { note: 'Geçildi', cost: '', reason: '' };
    const row = rows.find((r) => rowKey(r) === actionKey(step)) || granted(step)?.matches[0];
    const entry = row && sheet[row.source]?.find((x) => x.id === row.entry.id);
    const a = entry?.actions?.find((x) => x.id === row?.action.id);
    if (!row || !entry || !a) return { note: '', cost: '', reason: 'Adım henüz kullanılamıyor' };
    const choices = targets(sheet);
    const input = inputs[step.id];
    const check = inspectPlay(entry, a, choices, !!sheet.inCombat, input);
    for (const cost of check.costs)
      totals.set(cost.key, { name: cost.name, amount: (totals.get(cost.key)?.amount || 0) + cost.amount });
    const cost = check.costs.map((c) => c.amount + ' ' + c.name).join(' · ');
    let reason = check.reason;
    if (!reason && check.plan)
      try {
        const paid = executeAction(
          sheet,
          row.source,
          entry.id,
          a.id,
          1,
          check.index,
          check.units,
          input?.ingredients,
          input?.text,
          input?.movementAP,
        );
        sheet = nextSheet(sheet, paid);
      } catch (e) {
        reason = (e as Error).message;
      }
    const note = sheet.bars
      .filter((b) => ['bar_cap', 'bar_map', 'bar_rap'].includes(b.id))
      .map((b) => b.id.slice(4).toUpperCase() + ' ' + b.currentValue)
      .join(' · ');
    const pending = [
      check.state === 'Manual' ? 'Manuel' : check.state === 'Input Required' ? 'Girdi gerekli' : '',
      check.action.macros?.some((m) => /\d*d\d+/i.test(m.formula)) ? 'Zar' : '',
      check.flags.includes('Target') ? 'Hedef' : '',
    ].filter(Boolean);
    return { cost, reason, note: [...pending, reason ? '' : note].filter(Boolean).join(' · ') };
  });
  return { steps, total: [...totals.values()].map((t) => t.amount + ' ' + t.name).join(' · ') };
}
