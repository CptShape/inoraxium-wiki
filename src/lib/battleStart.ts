import type { CharacterBar, CharacterInventoryItem } from '../types/character';

interface StartBonus {
  reaction?: number;
  initiative?: number;
  advantage?: boolean;
  perKill?: number;
  rerolls?: number;
}
export type StartQuestion = {id:string; label:string} & (
  | {kind:'choice'; options: Array<{label:string; bonus: StartBonus}>}
  | {kind:'number'; max:number; perUnit:StartBonus}
);
export type StartPrompt = StartQuestion & { key:string; item:string };
export interface BattleResources {
  kills:number;
  spent:number;
  perKill:number;
  initial:number;
  initiative?:number;
  initiativeBonus?:number;
  advantage?:boolean;
  reaction?: {id:string; before:number};
  choices:string[];
}

export function battlePrompts(items: CharacterInventoryItem[]): StartPrompt[] {
  return items.filter(item => item.equipped && item.quantity > 0 && Array.isArray(item.battleStart))
    .flatMap(item => item.battleStart!.map(q => ({...q, key:JSON.stringify([item.id,q.id]), item:item.name})));
}

export function startPlan(prompts: StartPrompt[], answers: Record<string,string>, bars: CharacterBar[], wis?:number) {
  let reaction = 0, initiative = 0, advantage = false, perKill = 0, initial = 0;
  const choices: string[] = [];
  for (const prompt of prompts) {
    const input = answers[prompt.key];
    const n = Number(input);
    if (!input?.trim() || !Number.isSafeInteger(n) || n < 0) return;
    if (prompt.kind === 'number' && n > prompt.max) return;
    const bonus = prompt.kind === 'choice' ? prompt.options[n]?.bonus : prompt.perUnit;
    if (!bonus) return;
    const times = prompt.kind === 'choice' ? 1 : n;
    choices.push(prompt.item + ' · ' + (prompt.kind === 'choice' ? prompt.options[n].label : prompt.label + ' ' + n));
    reaction += (bonus.reaction ?? 0) * times;
    initiative += (bonus.initiative ?? 0) * times;
    advantage ||= !!bonus.advantage && times > 0;
    perKill += (bonus.perKill ?? 0) * times;
    initial += (bonus.rerolls ?? 0) * times;
  }
  if (![reaction,initiative,perKill,initial].every(v => Number.isSafeInteger(v) && v >= 0)) return;
  const bar = bars.find(b => b.id === 'bar_rap') ?? bars.find(b => /^reaction ap$/i.test(b.name.trim()));
  const before = Number(bar?.currentValue);
  const error = reaction && (!bar || !Number.isFinite(before)) ? 'Reaction AP değeri bulunamadı.'
    : !Number.isFinite(wis) ? 'Initiative için WIS MOD bulunamadı.' : '';
  const formula = (advantage ? '2d20kh1' : '1d20') + ' + @wis_mod' + (initiative ? ' + ' + initiative : '');
  const battle: BattleResources = { kills:0, spent:0, initial, perKill, choices, initiativeBonus:initiative, advantage,
    ...(reaction && bar ? {reaction:{id:bar.id,before}} : {}) };
  return {error, battle, answers, formula, advantage, initiative, reaction,
    bars: bars.map(b => b === bar && reaction ? {...b,currentValue:String(before + reaction)} : b)};
}

export function endBattleBars(bars:CharacterBar[], battle?:BattleResources) {
  bars=bars.map(b=>{if(!b.lastHit)return b;const clean={...b};delete clean.lastHit;return clean;});
  const r = battle?.reaction;
  if (!r) return bars;
  return bars.map(b => b.id === r.id && Number(b.currentValue) > r.before ?
    {...b,currentValue:String(r.before)} : b);
}

export function battleRerolls(b?:BattleResources) {
  return b ? Math.max(0,b.initial + b.perKill * b.kills - b.spent) : 0;
}

export function applyArmorSuppression(values:Record<string,number>,bars:CharacterBar[],statuses:import('../types/character').CharacterStatus[]) {
  if(statuses.some(s=>s.active!==false&&s.forceHeavy)) {
    values.armor_type=3;
    if('armor_weight' in values)values.armor_weight=3;
  }
  if(!statuses.some(s=>s.active!==false&&s.armorSuppressedUntilTurn)) return;
  const armor=bars.find(b=>['bar_armor','bar_armor_points','armor_points','bar_ar'].includes(b.id))
    ?? bars.find(b=>/^(armor|armour|armor points)$/i.test(b.name.trim()));
  if(armor) values[armor.id+'_current']=0;
}
