import {damageIssue,isDamageRoll} from './damage';
import { bindPlan, emptyAutomation, isAutomation, resolvesAction, validatePlan, type Target } from './actionBlueprint';
import { validTemplate, type EventTemplate } from './battleEventSchema';
import { battleOperations, validateBattleSettings } from './battleSettings';
import type { ActionOption, CharacterAction, CharacterLocalVariable } from '../types/character';

const rollKeys = ['amountRoll','attackRoll','dcRoll'] as const;

// Events refer to positions, not macro IDs. A shared event may also be used with
// a different option's rolls, so never silently move that option's references.
export function removeMacro(action: CharacterAction, scope: number, index: number): CharacterAction | undefined {
  const next = structuredClone(action);
  const owner = scope < 0 ? next : next.options?.[scope];
  if (!owner?.macros?.[index]) return;
  owner.macros.splice(index, 1);
  if (next.rollResolution) return next;
  const links = new Map<EventTemplate[], Set<boolean>>();
  function record(groups: EventTemplate[] | undefined, affected: boolean) {
    if (!groups) return;
    if (!links.has(groups)) links.set(groups, new Set());
    links.get(groups)!.add(affected);
  }
  record(next.battleEvent, scope < 0);
  next.options?.forEach((o,i) => record(o.battleEvent ?? next.battleEvent, (o.macros ? i : -1) === scope));
  for (const [groups, affected] of links) {
    if (!affected.has(true)) continue;
    for (const group of groups) for (const op of [...group.effects, ...group.combo || []]) {
      for (const key of rollKeys) {
        const roll = op[key];
        if (roll === undefined || roll < index) continue;
        if (roll === index || affected.size > 1) return;
        op[key] = roll - 1;
      }
    }
  }
  return next;
}

function optionRules(option: ActionOption) {
  return { ...emptyAutomation(), conditions: option.conditions ?? [], costs: option.costs ?? [], gains: option.gains ?? [] };
}

export function actionIssue(action: CharacterAction, locals: CharacterLocalVariable[], choices: Target[], entry?: object) {
  if (!action.name?.trim()) return 'Genel · Aksiyon adı gerekli.';
  if (locals.some(v => !v.id.trim()) || new Set(locals.map(v => v.id)).size !== locals.length)
    return 'Formüller · Her değişkene benzersiz bir kimlik ver.';
  if (action.maxUsage && Number(action.usageRemaining) > Number(action.maxUsage))
    return 'Kullanım · Kalan hak üst sınırı aşıyor.';
  const resolution = action.rollResolution;
  if (resolution) {
    const rows = resolution.outcomes;
    if (!resolution.modifierId.trim() || !rows.length || rows.some((r,i) => !r.label.trim() ||
      (i === rows.length-1 ? r.max !== undefined : !Number.isSafeInteger(r.max) || (i > 0 && r.max! <= rows[i-1].max!)) ||
      (r.curse && (!r.curse.key.trim() || !r.curse.name.trim() || !Number.isSafeInteger(r.curse.amount)))))
      return 'Formüller · Zar sonuçlarını artan sırayla gir ve son üst sınırı boş bırak.';
  }
  if (action.battleSettings?.enabled) {
    try { validateBattleSettings(action.battleSettings); }
    catch (e) { return 'Hedefler · ' + (e as Error).message; }
    if (battleOperations(action.battleSettings).some(op => op.kind === 'effect' && !action.effects?.some(e => e.id === op.effectId)))
      return 'Hedefler · Battle Settings içinde bağlı etkiyi seç.';
  }
  const problem=damageIssue(action,choices,entry);
  if(problem)return problem;
  const plan = action.automation;
  if (plan && !isAutomation(plan)) return 'Otomasyon · Hedef başına AP ve kaynak kurallarını kontrol et.';
  if (action.spend && (!action.spend.label.trim() || !action.spend.bar || !Number.isSafeInteger(action.spend.min) || action.spend.min < 0))
    return 'Otomasyon · Değişken miktar için ad, bar ve en düşük miktarı gir.';
  if (action.mixture && (!Number.isSafeInteger(action.mixture.count) || action.mixture.count < 1 ||
    action.mixture.effects.filter(e => e.trim()).length < action.mixture.count)) return 'Özel kurallar · Karışım sayısını ve etkilerini kontrol et.';
  for (const option of [undefined, ...action.options ?? []]) {
    const prefix = option ? 'Seçenekler · ' + option.label + ' · ' : '';
    if (option && !option.label.trim()) return 'Seçenekler · Seçeneğe bir ad ver.';
    const groups = option?.battleEvent ?? action.battleEvent;
    const macros = option?.macros ?? action.macros ?? [];
    if (macros.some((m,i) => !m.name?.trim() || (!m.formula?.trim()&&!isDamageRoll(m,action,i,option))))
      return prefix + 'Formüller · Zar adı ve formülü gerekli.';
    const playable = !!option || !action.options?.length;
    if (playable && groups?.length && !validTemplate(groups, resolution ? 1 : macros.length))
      return prefix + 'Hedefler · Etkileri ve zar bağlantılarını kontrol et.';
    if (option) {
      const error = validatePlan(optionRules(option), choices, true);
      if (error) return prefix + error;
    }
    if (plan && playable) {
      const combined = { ...plan, costs: [...plan.costs, ...option?.costs ?? []], gains: [...plan.gains, ...option?.gains ?? []] };
      const resolves = !!action.spend || resolvesAction({...action, macros, battleEvent:groups, effects:option?.statusEffects ?? action.effects});
      const error = validatePlan(combined, choices, !!(action.maxUsage || action.usageRemaining), resolves);
      if (error) return prefix + 'Otomasyon · ' + error;
    }
  }
  return '';
}

export function bindAction(action: CharacterAction, choices: Target[]): CharacterAction {
  const result = { ...action };
  if (action.automation) result.automation = bindPlan(action.automation, choices);
  if (action.options) result.options = action.options.map(option => {
    const bound = bindPlan(optionRules(option), choices);
    const next = { ...option };
    for (const key of ['conditions','costs','gains'] as const) if (option[key]) next[key] = bound[key];
    return next;
  });
  return result;
}
