import type { CharacterData, CharacterSpell } from '../types/character';
import { buildCharacterFormulaContext } from './characterContext';
import { fold } from './actionCombos';

type Event = NonNullable<CharacterSpell['trigger']>['event'];
type Options = {
  before?: CharacterData;
  ask?: (question: string) => boolean;
  announce?: (note: { title: string; text: string }) => void;
};
// A single pass over the original book. A passive cannot recursively trigger itself.
export function runPassives(sheet: CharacterData, event: Event, options: Options = {}) {
  for (const s of sheet.spells || []) {
    const t = s.trigger;
    if (!t || t.event !== event || s.locked || !Number.isSafeInteger(t.amount) || !t.amount) continue;
    const required = fold(t.requireStatus || '');
    if (
      required &&
      !sheet.statuses?.some(
        (x) => x.active !== false && [x.name, ...(x.tags || [])].some((tag) => fold(tag) === required),
      )
    )
      continue;
    if (s.totalUsage && !(Number(s.usageRemaining) > 0)) continue;
    const bar = sheet.bars?.find((b) => b.id === t.bar);
    if (!bar || !Number.isFinite(Number(bar.currentValue))) continue;
    const condition = t.conditionBar || (event === 'threshold' ? t.bar : '');
    if (condition) {
      const n = (c?: CharacterData) => Number(c?.bars?.find((b) => b.id === condition)?.currentValue);
      if (
        !(n(sheet) <= (t.threshold ?? 0)) ||
        (event === 'threshold' && !(n(options.before) > (t.threshold ?? 0)))
      )
        continue;
    }
    const current = Number(bar.currentValue);
    const max = bar.maxValue ? buildCharacterFormulaContext(sheet)[bar.id + '_max'] : undefined;
    const value = Math.max(
      0,
      Math.min(Number.isFinite(max) ? Math.max(current, max!) : Number.MAX_SAFE_INTEGER, current + t.amount),
    );
    if (current === value) continue;
    const text = bar.name + ' ' + current + ' → ' + value;
    if (t.confirm && !options.ask?.(s.name + ' · ' + text)) continue;
    sheet = {
      ...sheet,
      bars: sheet.bars!.map((b) => (b === bar ? { ...b, currentValue: String(value) } : b)),
      ...(s.totalUsage
        ? {
            spells: sheet.spells!.map((x) =>
              x.id === s.id ? { ...x, usageRemaining: String(Number(x.usageRemaining) - 1) } : x,
            ),
          }
        : {}),
    };
    options.announce?.({ title: s.name, text });
  }
  return sheet;
}
export function rememberAnswers(ask?: (message: string) => boolean) {
  const answers = new Map<string, boolean>();
  return (message: string) => {
    if (!answers.has(message)) answers.set(message, ask?.(message) ?? false);
    return answers.get(message)!;
  };
}
