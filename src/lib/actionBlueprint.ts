import {compatible,discountCost} from './talents';
import {instanceParams,withStatus,policyFor,classifyStatus} from './statusCatalog';
import {systemFor} from './characterSystems';
import {collapsed,thresholdsFor,bloodState} from './personalRules';
import {isPotionFolder} from './inventoryFolders';
import {hasCore} from './engineer';
import {boundSword,makeBlightGear,spellTransitions,swordUpdate} from './gearActions';
import {damageAP,damageContext,damagePlan,resolveDamage,movementBudget} from './damage';
import {infectionEvent} from './infection';
import {has,infer,movementPenalty,spellLevel} from './combatRules';
import {applyCharacterTimeProgression} from './characterTime';
import {validTemplate,type EventTemplate} from './battleEventSchema';
import type {
  CharacterAction, CharacterDiceMacro, CharacterBar, CharacterGeneralItem, CharacterInventoryItem, CharacterSpell,
  CharacterStatus, CustomAttribute, CharacterReplenishTrigger, CharacterStatusDurationType,
} from '../types/character';

export const kinds = ['bar', 'item', 'attribute'] as const;
export const operators = ['>=', '>', '=', '!=', '<', '<='] as const;
export const durations = ['round', 'minute', 'battle', 'short-rest', 'long-rest', 'custom'] as const;
export const replenishments = ['custom', 'short-rest', 'long-rest', 'battle', 'round'] as const;
type Kind = typeof kinds[number];
export interface Rule {
  kind: Kind;
  name: string;
  targetId?: string;
  amount: number;
  operator?: typeof operators[number];
  overflow?:'allow'|'clamp';
  scale?:'upToPercentMax'|'percentMax'|'all'|'halfCombat';
}
export interface AppliedStatus {
  ruleId?:string;turnDamage?:number;damageType?:string;
  tags?:string[];
  name: string;
  description: string;
  duration: number;
  unit: CharacterStatusDurationType;
  modifiers: Rule[];
}
export interface Automation {
  extraTargetAP?: number;
  extraTargetAPType?: 'combat' | 'reaction';
  conditions: Rule[];
  costs: Rule[];
  gains: Rule[];
  statuses: AppliedStatus[];
}
export type Book = {
  features?: import('../types/character').CharacterFeature[];
  spells: CharacterSpell[];
  inventory: CharacterInventoryItem[];
  generalItems: CharacterGeneralItem[];
  statuses: CharacterStatus[];
};
export type Source = keyof Book;
export type Entry = NonNullable<Book[Source]>[number];
export interface Sheet extends Book {
  restContext?: Pick<import('../types/character').CharacterData, 'mainAttributes'|'secondaryAttributes'|'otherAttributes'|'skills'|'resistances'|'modifierFormula'|'scripts'|'level'>;
  sessionId?:string;talentState?:import('./talents').TalentState;
  core?:import('./characterSystems').CoreProfile;
  systemId?:string;
  inventoryFolders?:import('../types/character').CharacterEntryFolder[];
  tags?:string[];
  curseImmune?:boolean;
  inCombat?: boolean;
  bars: CharacterBar[];
  attributes: CustomAttribute[];
  values: Record<string, number>;
}
import {lastHit,writeHit,type Hit} from './polymorph';
import {scales,scaleSin,sinCleansing} from './sinomorph';
export type Target = {
  jumpBonus?:number;
  featherfall?:boolean;
  infectionSpell?: CharacterSpell;
  damageValues?:Record<string,number>;
  discipline?:number;credit?:number;sessionId?:string;claimed?:boolean;
  systemId?:string; riskThresholds?:[number,string][]; bloodDown?:boolean;
  shapeLocked?:boolean; conModifier?:number;
  collar?:boolean;breaths?:number;opportunity?:boolean; hungry?:boolean; insatiable?:boolean;phasing?:boolean;
  ageBonus?:number;hit?:Hit;ringLocked?:boolean;combat?:boolean; potion?:boolean; sprint?:boolean;guard?:boolean;hasCore?:boolean;silent?:boolean;curseImmune?:boolean;ray?:boolean;inside?:boolean;critical?:boolean;overlook?:boolean;
  noAttack?:boolean; mist?:boolean; recharge?:boolean; offline?:boolean; poxVision?:boolean; disarmed?:boolean; decay?:boolean; corrosion?:boolean; sanctumBlock?:string; gear?:CharacterInventoryItem; disabled?:boolean; chain?:string[]; breath?:boolean;
  speech?:boolean; storedBonus?:number;
  kind: Kind;
  id: string;
  name: string;
  value: number;
  base: number;
  max?: number;
};
export const freshId = () => crypto.randomUUID();
export const emptyAutomation = (): Automation => ({ conditions: [], costs: [], gains: [], statuses: [] });
export function replenishNatural20<T extends CharacterStatus | CharacterInventoryItem>(entries: T[]): T[] {
  let changed = false;
  const next = entries.map(status => {
    if ('quantity' in status ? !status.equipped || status.quantity <= 0 : status.active === false) return status;
    let refreshed = false;
    const actions = status.actions?.map(action => {
      const max = Number(action.maxUsage);
      if (!action.replenishOnNatural20 || !Number.isSafeInteger(max) || max <= 0 || Number(action.usageRemaining) >= max) return action;
      refreshed = true;
      return { ...action, usageRemaining: String(max) };
    });
    if (!refreshed) return status;
    changed = true;
    return { ...status, actions };
  });
  return changed ? next : entries;
}
const numberValue = (v: string) => String(v ?? '').trim() ? Number(v) : NaN;

export function targets(sheet: Sheet): Target[] {
  const blood=bloodState(sheet.core,sheet.bars);
  const speech=sheet.statuses.some(s=>s.active!==false&&s.nextAttackSpeech);
  const storedBonus=sheet.statuses.reduce((n,s)=>n+(s.active!==false?s.storedDamage||0:0),0);
  return [
    ...sheet.bars.map((bar,barIndex) => ({
      ...(bar.id==='bar_oxygen'?{breath:has(sheet.statuses,'Breath'),breaths:sheet.statuses.filter(s=>has([s],'Breath')&&s.durationType==='minute').length}:{}),
      ...(bar.id==='bar_cap'?{collar:has(sheet.statuses,'No Howl'),opportunity:sheet.inCombat&&has(sheet.statuses,'Opportunity')&&!has(sheet.statuses,'Opportunity Spent'),hungry:has(sheet.statuses,'Hunger'),insatiable:has(sheet.statuses,'Insatiable'),phasing:has(sheet.statuses,'Phasing'),ageBonus:(has(sheet.statuses,'Form Affinity')?2:0)+(has(sheet.statuses,'Age Affinity')?1:0),hit:lastHit(sheet),ringLocked:has(sheet.statuses,'Ring Exhausted'),combat:sheet.inCombat,chain:sheet.spells.flatMap(s=>s.actions||[]).find(a=>a.grantNotes)?.sequence}:{}),
      ...((bar.id==='bar_hp'||bar.name.trim().toLowerCase()==='hp')?{conModifier:sheet.values.con_mod,shapeLocked:has(sheet.statuses,'Shape Lock'),guard:has(sheet.statuses,'Aerofall Guard'),sprint:has(sheet.statuses,'Sandevistan'),hasCore:!!hasCore(sheet),silent:has(sheet.statuses,'Silence'),ray:has(sheet.statuses,'Tempting Ray'),inside:has(sheet.statuses,'Corpse Vessel'),critical:has(sheet.statuses,'Corpse Critical'),overlook:has(sheet.statuses,'Overlook'),speech,storedBonus,decay:has(sheet.statuses,'Decay'),corrosion:has(sheet.statuses,'Armor Corrosion')&&!sheet.tags?.includes('Cüce metali'),disarmed:has(sheet.statuses,'Disarmed'),noAttack:sheet.tags?.includes('Kanıbozuk')&&has(sheet.statuses,'Restraint'),mist:has(sheet.statuses,"Mist"),recharge:has(sheet.statuses,"Wayfinder Recharge"),offline:has(sheet.statuses,'Coils Offline'),poxVision:has(sheet.statuses,'Pox-Seer'),sanctumBlock:!sheet.tags?.includes('İmparatorluk toprakları')?'Tags · İmparatorluk toprakları gerekli.':
        has(sheet.statuses,'Silence')||has(sheet.statuses,'Unconscious')||sheet.statuses.some(s=>s.active!==false&&s.spellLevel===4)?'Susturulma, baygınlık veya 4. seviye büyü ışınlanmayı engelliyor.':''}:{}),
      kind: 'bar' as const, id: bar.id, name: bar.name,
      ...(bar.id==='bar_blood'&&sheet.core?.blood?{riskThresholds:thresholdsFor(sheet.core.blood),bloodDown:collapsed(sheet)}:{}),
      sessionId:sheet.sessionId,claimed:!!sheet.sessionId&&sheet.talentState?.claims?.includes(sheet.sessionId),
      ...(bar.id==='bar_hp'||!barIndex?{systemId:sheet.systemId,damageValues:sheet.values,infectionSpell:sheet.spells?.find(s=>s.actions?.some(a=>a.damageEffects?.infection))}:{}),
      base: (sheet.values.bar_exhaustion_current>0||blood?.ap||blood?.movement) && 'level_mod' in sheet.values &&
        (['bar_cap','bar_map'].includes(bar.id)||bar.id==='bar_rap'&&sheet.values.bar_exhaustion_current>1)
        ? Math.min(numberValue(bar.currentValue),sheet.values[bar.id+'_reset']??Infinity) : numberValue(bar.currentValue),
      value: sheet.values[bar.id + '_current'] ?? numberValue(bar.currentValue),
      max: movementPenalty(sheet.statuses)&&bar.id==='bar_map'?sheet.values[bar.id+'_max']??sheet.values[bar.id+'_reset']:(bar.mode === 'resource' || !bar.maxValue ? undefined : sheet.values[bar.id + '_max'] ?? numberValue(bar.maxValue)),
    })),
    ...sheet.attributes.map(attr => ({
      ...(attr.id==='ap_movement'?{jumpBonus:has(sheet.statuses,'Cricket Jump')?30:0,featherfall:has(sheet.statuses,'Mastercrafted Featherfall')}:{}),
      kind: 'attribute' as const, id: attr.id, name: attr.name, base: numberValue(attr.value),
      value: sheet.values[attr.id] ?? numberValue(attr.value),
    })),
    ...[...sheet.inventory, ...sheet.generalItems].map(item => ({
      discipline:sheet.features?.find(f=>f.active!==false&&f.rule==='toolDiscipline')?.discount??(sheet.features?.some(f=>f.active!==false&&f.rule==='toolDiscipline')?10:0),credit:sheet.talentState?.credit?.[item.id]||0,
      ...(sheet.inventory.some(i=>i.id===item.id)?{gear:item as CharacterInventoryItem,potion:isPotionFolder(sheet.inventoryFolders||[],(item as CharacterInventoryItem).folderId),curseImmune:sheet.curseImmune,disabled:gearDisabled(item,sheet.statuses)}:{}),
      kind: 'item' as const, id: item.id, name: item.name, base: item.quantity, value: item.quantity,
    })),
  ].filter(target => target.id);
}

const fold = (s: string) => s.trim().toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
export function resolve(rule: Rule, choices: Target[]) {
  const matches = choices.filter(t => t.kind === rule.kind && (rule.targetId
    ? t.id === rule.targetId
    : fold(t.name) === fold(rule.name)));
  return matches.length === 1 ? matches[0] : undefined;
}

// Old sheet exports are untrusted. A broken action must not prevent opening the sheet.
export function isAutomation(value: unknown): value is Automation {
  if (!value || typeof value !== 'object') return false;
  const plan = value as Automation;
  const validRules = (group: Rule[]) => Array.isArray(group) && group.every(r => r &&
    kinds.includes(r.kind) && typeof r.name === 'string' && typeof r.amount === 'number'
    && (r.operator === undefined || operators.includes(r.operator))
    && (r.targetId === undefined || typeof r.targetId === 'string'));
  return (plan.extraTargetAP === undefined || (Number.isSafeInteger(plan.extraTargetAP) && plan.extraTargetAP > 0 && plan.extraTargetAP <= 1000000))
    && (plan.extraTargetAPType === undefined || plan.extraTargetAPType === 'combat' || plan.extraTargetAPType === 'reaction')
    && validRules(plan.conditions) && validRules(plan.costs) && validRules(plan.gains)
    && Array.isArray(plan.statuses) && plan.statuses.every(s => s && typeof s.name === 'string'
      && typeof s.description === 'string' && typeof s.duration === 'number' && durations.includes(s.unit)
      && (s.tags===undefined||Array.isArray(s.tags)&&s.tags.every(t=>typeof t==='string')) && validRules(s.modifiers));
}

export function rules(plan: Automation) {
  return [...plan.conditions, ...plan.costs, ...plan.gains, ...plan.statuses.flatMap(s => s.modifiers)];
}

// Only consume documented fields. Never copy arbitrary JSON into the sheet.
function object(input: unknown, allowed: string[], path: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(path + ' must be an object.');
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw Error(path + ' has an unsupported field “' + key + '”.');
  }
  return input as Record<string, unknown>;
}
function list(input: unknown, field: string) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 32) throw Error(field + ' must be an array of up to 32 entries.');
  return input as unknown[];
}
function label(input: unknown, field: string, optional = false) {
  if (optional && input === undefined) return '';
  if (typeof input !== 'string' || (!optional && !input.trim()) || input.length > (optional ? 4000 : 120))
    throw Error('Check ' + field + '. Expected text.');
  return input.trim();
}
function integer(input: unknown, field: string, signed = false) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || Math.abs(input) > 1000000 || (!signed && input < 1))
    throw Error(field + ' needs a ' + (signed ? 'whole' : 'positive whole') + ' number up to 1,000,000.');
  return input;
}
function oneOf<T extends string>(input: unknown, options: readonly T[], field: string) {
  if (!options.includes(input as T)) throw Error(field + ' must be one of ' + options.join(', ') + '.');
  return input as T;
}
function parseRules(input: unknown, group: string): Rule[] {
  return list(input, group).map((value, index) => {
    const field = group + ' #' + (index + 1);
    const condition = group === 'conditions';
    const modifier = group === 'modifiers';
    const r = object(value, condition ? ['kind','name','amount','operator'] : ['kind','name','amount'], field);
    const kind = oneOf(r.kind, modifier ? ['attribute'] as const : kinds, field);
    const rule: Rule = { kind, name: label(r.name, field), amount: integer(r.amount, field, condition || modifier) };
    if (condition) rule.operator = oneOf(r.operator, operators, field);
    return rule;
  });
}

export function readBlueprint(text: string) {
  if (text.length > 150000) throw Error('JSON is too large (150,000 characters maximum).');
  const raw = object(JSON.parse(text), ['version','type','name','description','level','school','quantity','actions'], 'Blueprint');
  if (raw.version !== 1) throw Error('Expected blueprint version 1.');
  const type = oneOf(raw.type, ['spell','item'] as const, 'type');
  if (type === 'spell' && raw.quantity !== undefined) throw Error('Only items can have quantity.');
  if (type === 'item' && (raw.school !== undefined || raw.level !== undefined)) throw Error('Only spells have level and school.');
  const actions: CharacterAction[] = list(raw.actions, 'actions').map((value, i) => {
    const field = 'Action #' + (i + 1);
    const a = object(value, ['name','description','uses','recharge','battleEvent','previewText','extraTargetAP','extraTargetAPType','conditions','costs','gains','statuses'], field);
    const battleEvent=a.battleEvent as EventTemplate[]|undefined;
    if (battleEvent!==undefined && !validTemplate(battleEvent,0)) throw Error(field+' invalid battleEvent');
    const uses = a.uses === undefined ? '' : String(integer(a.uses, field + ' uses'));
    if (a.recharge !== undefined && !uses) throw Error(field + ' needs uses to recharge.');
    const automation: Automation = {
      ...(a.extraTargetAPType !== undefined ? { extraTargetAPType: oneOf(a.extraTargetAPType, ['combat','reaction'] as const, field + ' extraTargetAPType') } : {}),
      ...(a.extraTargetAP !== undefined ? { extraTargetAP: integer(a.extraTargetAP, field + ' extraTargetAP') } : {}),
      conditions: parseRules(a.conditions, 'conditions'),
      costs: parseRules(a.costs, 'costs'),
      gains: parseRules(a.gains, 'gains'),
      statuses: list(a.statuses, 'statuses').map(value => {
        const s = object(value, ['name','description','duration','unit','modifiers','tags'], 'Status');
        return {
          ...(s.tags===undefined?{}:{tags:list(s.tags,'tags').map(t=>label(t,'status tag'))}),
          name: label(s.name, 'status name'), description: label(s.description, 'description', true),
          duration: integer(s.duration, 'status duration'), unit: oneOf(s.unit, durations, 'duration unit'),
          modifiers: parseRules(s.modifiers, 'modifiers'),
        };
      }),
    };
    return {
      ...(battleEvent?{battleEvent}:{}),
      ...(a.previewText !== undefined ? { previewText: label(a.previewText, field + ' previewText') } : {}),
      id: freshId(), name: label(a.name, field), description: label(a.description, field + ' description', true),
      usageRemaining: uses, maxUsage: uses, replenishAmount: uses, cost: '',
      replenishTrigger: oneOf<CharacterReplenishTrigger>(a.recharge === undefined ? 'custom' : a.recharge, replenishments, 'recharge'),
      automation, effects: [], macros: [],
    };
  });
  if (!actions.length) throw Error('Include at least one action.');
  return {
    id: freshId(), type, name: label(raw.name, 'name'), description: label(raw.description, 'description', true),
    level: label(raw.level, 'level', true), school: label(raw.school, 'school', true),
    quantity: raw.quantity === undefined ? 1 : integer(raw.quantity, 'quantity'), actions,
  };
}
export type Blueprint = ReturnType<typeof readBlueprint>;

export function validatePlan(plan: Automation, choices: Target[], limited = false, resolvesAction = false) {
  if (!isAutomation(plan)) return 'Invalid automation. Open the editor to repair it.';
  if (plan.extraTargetAPType === 'reaction') {
    if (!plan.extraTargetAP) return 'Enter the Reaction AP per extra target.';
    if (!reactionBar(choices)) return 'Choose a sheet with one Reaction AP bar.';
  } else if (plan.extraTargetAP && plan.costs.filter(r => apType(r, choices) === 'combat').length !== 1)
    return 'Choose one Combat AP cost for additional targets.';
  if (!limited && !resolvesAction && !plan.costs.length && !plan.gains.length && !plan.statuses.length)
    return 'Add a cost, gain, status or limited use before enabling automation.';
  for (const rule of rules(plan)) {
    if (!resolve(rule, choices)) return 'Choose a ' + rule.kind + ' for “' + (rule.name || 'unassigned') + '”.';
    if (!Number.isSafeInteger(rule.amount) || Math.abs(rule.amount) > 1000000) return 'Enter whole numbers up to 1,000,000.';
  }
  if ([...plan.costs, ...plan.gains].some(r => r.amount <= 0)) return 'Costs and gains must be positive.';
  if (plan.conditions.some(r => !r.operator || !operators.includes(r.operator))) return 'Choose a comparison.';
  if (plan.statuses.some(s => !s.name.trim() || s.turnDamage!==undefined&&(!Number.isSafeInteger(s.turnDamage)||s.turnDamage<0||s.turnDamage>1000000) || !durations.includes(s.unit) || !Number.isSafeInteger(s.duration) || s.duration < 1 || s.duration > 1000000 || s.modifiers.some(m => m.kind !== 'attribute')))
    return 'Check status name, duration and attribute modifiers.';
  return '';
}
export function bindPlan(plan: Automation, choices: Target[]) {
  const copy = structuredClone(plan);
  for (const r of rules(copy)) r.targetId = resolve(r, choices)!.id;
  return copy;
}
function matches(n: number, rule: Rule) {
  switch (rule.operator) {
    case '>=': return n >= rule.amount;
    case '>': return n > rule.amount;
    case '=': return n === rule.amount;
    case '!=': return n !== rule.amount;
    case '<': return n < rule.amount;
    case '<=': return n <= rule.amount;
  }
}
const key = (t: Target) => t.kind + ':' + t.id;
function usesLeft(current: string, max?: string) {
  return (current == null || current === '') && !max ? Infinity : numberValue(current);
}

export function apType(rule: Rule, choices: Target[]) {
  if (rule.kind !== 'bar') return;
  const target = resolve(rule, choices);
  const name = fold(target?.name ?? rule.name).replace(/[. _-]/g, '');
  if (target?.id === 'bar_cap' || /^(combatap|cap|ap|combatactionpoints?)$/.test(name)) return 'combat';
  if (target?.id === 'bar_ferferi'||target?.id === 'bar_rap' || /^(rap|reactionap|reactionactionpoints?)$/.test(name)) return 'reaction';
  if (target?.id === 'bar_map' || /^movement(ap|actionpoints?)$/.test(name)) return 'other';
}

export function reactionBar(choices: Target[]) {
  const bars = choices.filter(t => t.kind === 'bar' &&
    apType({kind:'bar', targetId:t.id, name:t.name, amount:1}, choices) === 'reaction');
  return bars.length === 1 ? bars[0] : undefined;
}

// Keep the saved plan intact. Cards, confirmation, payment and reports all use the same costs.
export function castPlan(plan: Automation, choices: Target[], inCombat: boolean, count = 1): Automation {
  const required = (r: Rule) => inCombat || !apType(r, choices);
  const costs = plan.costs.filter(required);
  if (inCombat && count > 1 && plan.extraTargetAP) {
    const type = plan.extraTargetAPType ?? 'combat';
    const amount = (count - 1) * plan.extraTargetAP;
    const index = costs.findIndex(r => apType(r, choices) === type);
    if (index >= 0) costs[index] = { ...costs[index], amount: costs[index].amount + amount };
    else if (type === 'reaction') {
      const bar = reactionBar(choices);
      if (bar) costs.push({kind:'bar', targetId:bar.id, name:bar.name, amount});
    }
  }
  const movement=costs.filter(r=>apType(r,choices)==='other').reduce((n,r)=>n+r.amount,0);
  const gains=[...plan.gains];
  if(movement&&choices.some(t=>t.hasCore)&&choices.some(t=>t.id==='bar_pressure'))
    gains.push({kind:'bar',name:'Pressure',targetId:'bar_pressure',amount:movement,overflow:'clamp'});
  return { ...plan, conditions: plan.conditions.filter(required), costs, gains };
}

export function isBardDamage(entry: Entry, macro: CharacterDiceMacro) {
  // Notes granted by a Bard spell live on a status, so they carry an explicit marker.
  if ('magicSchool' in entry) return fold(entry.magicSchool || '') === 'bard' &&
    (macro.bardDamage || /^(damage|hasar)\b/i.test(macro.name));
  return !!macro.bardDamage;
}

export function bardDamageType(name:string) {
  const type=name.match(/\(([^)]+)\)/)?.[1];
  return type&&!/^(Sound|Ses)$/i.test(type)?type+' / Ses':'Ses';
}
export function bardDamageText(base: number, name='') {
  return Math.floor(base*1.5)+' '+bardDamageType(name);
}

export function instrumentEffects(inventory: CharacterInventoryItem[]) {
  const actions = inventory.filter(i => i.equipped && i.quantity > 0).flatMap(i => i.actions || []);
  return {
    resonance: actions.some(a => a.instrumentAction === 'resonance' && a.resonanceReady && a.automation),
    bonus: actions.some(a => a.instrumentAction === 'bonus-damage' && a.automation),
  };
}

export function canResonate(entry: Entry, action: CharacterAction) {
  return 'magicSchool' in entry && fold(entry.magicSchool || '') === 'bard' &&
    action.isSpellCast !== false && !action.rollResolution && !/\b5\b/.test(entry.level || '');
}

export function clearResonance(item: CharacterInventoryItem): CharacterInventoryItem {
  if (!item.actions?.some(a => a.resonanceReady)) return item;
  return { ...item, actions: item.actions.map(a => a.resonanceReady ? { ...a, resonanceReady: false } : a) };
}

import {updateFollowUps} from './actionCombos';
export {updateFollowUps,expireFollowUps} from './actionCombos';

// Resolve transient choices into a fresh action. Never persist the selection over its template.
export function prepareAction(base:CharacterAction,choices:Target[],index=0,units=base.spend?.min??0,movementInput?:number,entry?:object):CharacterAction {
  const map=movementBudget(base,choices,index);
  const movementAP=map?.separate?(movementInput??map.min):units;
  if(map&&(!Number.isSafeInteger(movementAP)||movementAP<map.min||movementAP>map.max))
    return {...base,damageError:'Movement AP için '+map.min+'–'+map.max+' arasında bir tam sayı gir.'};
  const ctx={...damageContext(choices,entry),units,movementAP};
  if(!isAutomation(base.automation)){
    try{return resolveDamage(base,damageAP(base),ctx)}
    catch{return {...base,damageError:'Geçersiz hasar formülü'}}
  }
  const option=base.options?.[index];
  const {costs=[],gains=[],conditions=[],label,doseId,statusEffects,...patch}=option||{};
  const plan=base.automation;
  const scale=(r:Rule)=>{
    if(!r.scale) return r;
    const t=resolve(r,choices);
    const amount=r.scale==='upToPercentMax'?Math.min(t?.base??NaN,Math.floor((t?.max??NaN)*r.amount/100))
      :r.scale==='all'?t?.base:r.scale==='percentMax'?Math.floor((t?.max??NaN)*r.amount/100)
      :Math.floor((choices.find(t=>t.id==='bar_cap')?.base??NaN)/2);
    return {...r,scale:undefined,amount:amount??NaN};
  };
  const variable=base.spend;
  const loading=base.magazine==='load';
  const paid=[...plan.costs,...costs.map(r=>loading?{...r,amount:r.amount*units}:r)].map(scale);
  const extra:Rule[]=[];
  if(variable && !scales[base.mechanic||''] && !['craftAmmo','pressure'].includes(base.mechanic||'') && !loading && (units!==0 || variable.min>0))(variable.gain?extra:paid).push({kind:'bar',name:variable.label,targetId:variable.bar,overflow:variable.gain?'clamp':undefined,
    amount:Number.isSafeInteger(units)&&units>=variable.min?units:NaN});
  let picked:CharacterAction={...base,...patch,effects:statusEffects??base.effects,
    dose:doseId?{id:doseId,quantity:loading?units:-1}:undefined,name:label?base.name+' · '+label:base.name,options:undefined,spend:undefined,
    automation:{...plan,conditions:[...plan.conditions,...conditions],costs:paid,gains:[...plan.gains,...gains,...extra].map(scale)}};
  const ap=damageAP(base,option);
  try{
    picked=resolveDamage(picked,ap,ctx);
    if(picked.mechanic==='speedSyringe')picked.failureDamage=damagePlan(picked.damageEffects?.syringe??{stat:'con'},ap,ctx).value;
    if(picked.mechanic==='endurance')picked.failureDamage=damagePlan(picked.damageEffects?.flight??{stat:'con'},ap,ctx).value;
  }catch{
    // Imported rows with invalid formulas remain editable but cannot be cast.
    return {...picked,damageError:'Geçersiz hasar formülü'};
  }
  if(variable&&scales[base.mechanic||'']){
    const extra=index===0?units:0;
    if(extra!==0)picked.automation!.gains.push({kind:'bar',name:'Ek Mutagen',targetId:'bar_mutagen',amount:Number.isSafeInteger(extra)&&extra>0?extra:NaN,overflow:'allow'});
    scaleSin(picked,extra);
  }
  if(picked.mechanic==='sleepSix'&&choices.some(t=>t.hungry)){
    const bar=choices.find(t=>t.id==='bar_mutagen')!;
    const amount=Math.min(bar.base,Math.max(0,Math.floor((bar.max||0)/2)-1));
    picked.automation!.costs=amount?[{kind:'bar',name:'Mutagen',targetId:'bar_mutagen',amount}]:[];
  }
  if(picked.mechanic==='insatiable'||choices.some(t=>t.insatiable)){
    picked.automation!.gains=picked.automation!.gains.map(g=>g.targetId==='bar_mutagen'?{...g,overflow:'clamp'}:g);
  }
  if(variable&&(base.mechanic==='craftAmmo'||base.mechanic==='pressure')){
    const qty=Number.isSafeInteger(units)&&units>=variable.min?units:NaN;
    const multiply=(rule:Rule)=>({...rule,amount:rule.amount*qty});
    picked.automation!.costs=paid.map(multiply);
    picked.automation!.gains=picked.automation!.gains.map(multiply);
    if(base.mechanic==='craftAmmo'){
      const products=picked.automation!.gains.filter(g=>g.kind==='item').map(g=>
        (resolve(g,choices)?.name||g.name)+' ×'+g.amount);
      picked.resultText=(products.join(', ')||((label||base.name)+' ×'+qty))+' üretildi.';
    }else picked.resultText='Pressure · '+(paid.length?'−':'+')+qty;
  }
  if(base.mechanic==='sandevistan'){
    const on=choices.some(t=>t.sprint);
    const n=(base.activations||0)+1;
    const pressure=choices.find(t=>t.id==='bar_pressure')?.base??10;
    picked.previewText=on?'Kapat · '+(n-1)+' kullanım':'Aç · '+n+'. kullanım';
    picked.resultText=on?'Sandevistan kapandı.':'Sandevistan açık · +5 MAP, +2 AC · Düşman Reaction kullanamaz.';
    if(!on){
      picked.automation!.statuses=[{name:'Sandevistan',tags:['Sandevistan','Buff','Equipment'],unit:'long-rest',duration:1,
        description:'INT +5, savaşta INT saldırılarına +3. Sana karşı Reaction kullanılamaz.',modifiers:[
          {kind:'attribute',name:'AC',targetId:'ac',amount:2},{kind:'attribute',name:'MAP',targetId:'ap_movement',amount:5}]}];
      if(pressure<10)picked.automation!.gains.push({kind:'bar',targetId:'bar_pressure',name:'Pressure',amount:10-pressure});
      picked.automation!.gains.push({kind:'bar',targetId:'bar_map',name:'Movement AP',amount:5,overflow:'allow'});
      if(n>=2)picked.macros=[{id:base.id,name:n===2?'CON':'INT',formula:n===2?'DC(15, 1d20 + @con_mod)':'DC(18, 1d20 + @int_mod)'}];
    }
  }
  if((base.craftType==='basic'||base.craftType==='repair'||base.mechanic==='craftAmmo'&&!base.craftType)&&!base.materialCredit){
    const credit:Record<string,number>={};
    picked.automation!.costs=picked.automation!.costs.map(c=>({...c}));
    for(const cost of picked.automation!.costs){
      if(cost.kind!=='item')continue;
      const target=resolve(cost,choices);
      if(!target?.discipline||!Number.isSafeInteger(cost.amount)||cost.amount<=0)continue;
      const price=discountCost(cost.amount,Math.min(100,Math.max(0,target.discipline)),credit[target.id]??target.credit);
      credit[target.id]=price.credit;cost.amount=price.amount;
    }
    if(Object.keys(credit).length){
      picked.materialCredit=credit; picked.automation!.costs=picked.automation!.costs.filter(c=>c.amount!==0);
      picked.previewText=[picked.previewText,'Tool Discipline'].filter(Boolean).join(' · ');
    }
  }
  if(base.ranged&&choices.some(t=>t.gear?.scope&&compatible(t.gear,'scope')&&t.gear.equipped&&t.gear.actions?.some(a=>a.id===base.id))&&!picked.scopeApplied){
    picked.macros=picked.macros?.map(m=>/^(Attack|Saldırı)\b/i.test(m.name)?{...m,formula:'('+m.formula+') + 1'}:m);
    picked.scopeApplied=true;
  }
  const weapon=choices.find(t=>t.gear?.loveHurts&&t.gear.actions?.some(a=>a.id===base.id))?.gear;
  if(weapon?.loveHurts){
    const {charges,whip}=weapon.loveHurts;
    if(picked.mechanic==='loveAttack'){
      const reduction=Number.isSafeInteger(units)&&units>=0?units:0;
      picked.macros=picked.macros?.map(m=>({...m,formula:m.formula.split('$loss').join(String(reduction))}));
      if(whip){
        picked.mechanic='loveWhip';
        picked.macros=[...picked.macros||[],{id:'whip-heal',name:'BDSM iyileşme',formula:'max(0, 250 * (@int_mod + 1) + '+(charges*50)+')'}];
      }
      picked.resultText=(whip?'BDSM · ':'')+(reduction?'Mesafe indirimi −'+reduction:'');
    }
    if(picked.mechanic==='temptingRay'&&picked.chargeSpend===undefined){
      picked.chargeSpend=units;
      picked.macros=picked.macros?.map(m=>({...m,formula:m.formula.split('$charges').join(String(units||0))}));
      picked.resultText=units+' şehvet yükü harcandı. Çekim alanındaki humanoidlerin yürüme bedeli 1 tur iki kat. MAP elle takip edilir.';
      picked.previewText='20 × 2 m · 5 m çekim · 1 tur';
    }
    if(picked.mechanic==='loveMode'){
      picked.previewText=whip?'Kılıca dön':'BDSM moduna geç';
      picked.resultText=whip?'Kılıç modu aktif.':'BDSM modu aktif · Kanca 4 m.';
    }
    if(picked.mechanic==='lustCharge')picked.resultText='Şehvet '+Math.min(10,charges+1)+' / 10';
  }
  if(plan.statuses.some(s=>s.tags?.includes('Boiling Blood'))){
    const con=choices.find(t=>Number.isFinite(t.conModifier))?.conModifier??0;
    const duration=Math.max(1,3+Math.floor(con));
    picked.automation!.statuses=plan.statuses.map(s=>s.tags?.includes('Boiling Blood')?{...s,duration,unit:'round'}:s);
    picked.previewText=picked.resultText=duration+' tur · Isıran iyileşmek yerine aynı miktarda hasar alır.';
  }
  if(picked.mechanic==='age'||picked.mechanic==='ageOutside'){
    const bonus=choices.find(t=>t.ageBonus)?.ageBonus;
    if(bonus)picked.macros=picked.macros?.map(m=>m.formula==='1d20 + @int_mod'?{...m,formula:m.formula+' + '+bonus}:m);
  }
  if(picked.mechanic==='absorbLast'){
    const hit=choices.find(t=>t.hit)?.hit;
    if(hit)picked.previewText=picked.resultText='Geri al · Zırh +'+hit.armor+' · HP +'+hit.hp+' · Ardından '+(hit.armor+hit.hp)+' HP iyileşme';
  }
  if(picked.mechanic==='jump'){
    const movement=choices.find(t=>t.id==='ap_movement');
    if(choices.some(t=>t.combat))picked.macros=[];
    if(movement&&Number.isFinite(movement.value))picked.resultText=picked.previewText=
      (movement.value+(movement.jumpBonus||0))+' m · '+(movement.featherfall?'Featherfall koruması':'Düşme hasarı geçerli');
  }
  if(picked.mechanic==='evolution'){
    const bar=choices.find(t=>t.id==='bar_mutagen');
    const risk=Math.min(100,Math.max(0,10*((bar?.base||0)-(bar?.max??Infinity))));
    picked.previewText='Kalıcı etki riski %'+risk;
    picked.macros=[{id:picked.id,name:'Kontrol',formula:'1d20'},{id:picked.id+'-risk',name:'Risk (%)',formula:String(risk)}];
  }
  if(picked.mechanic==='reload'){
    const map=choices.some(t=>t.overlook);
    picked.automation!.costs=[{kind:'bar',name:map?'Movement AP':'Combat AP',targetId:map?'bar_map':'bar_cap',amount:1}];
    picked.resultText='Küçük hazne +1'+(map?' · Marshall’s Overlook':'');
  }
  const hp=choices.find(t=>t.kind==='bar'&&(t.speech||t.storedBonus||t.critical));
  if(hp && !base.speech && (picked.category==='Attack'||picked.battleEvent?.some(g=>g.effects.some(o=>o.attackRoll!==undefined))||picked.macros?.some(m=>/^(attack|saldırı|saldiri)\b/i.test(m.name)))){
    if(hp.critical&&(picked.macros?.some(m=>/^(attack|saldırı|saldiri)\b/i.test(m.name))||picked.battleEvent?.some(g=>g.effects.some(o=>o.attackRoll!==undefined))))picked.forcedCritical=true;
    if(hp.storedBonus)picked.storedBonus=hp.storedBonus;
    if(hp.speech){
      picked.speech=hp.max&&hp.value>=hp.max?'discount':'heal';
      if(picked.speech==='discount'){
        let remaining=2;
        picked.automation!.costs=paid.flatMap(r=>{
          if(!remaining||apType(r,choices)!=='combat'||!(r.amount>0))return [r];
          const delta=Math.min(remaining,r.amount);
          remaining-=delta;
          return r.amount>delta?[{...r,amount:r.amount-delta}]:[];
        });
      }
    }
  }
  if(base.note){
    const sequence=choices.find(t=>t.chain)?.chain||[];
    picked.chained=base.note==='Re'?sequence.at(-1)==='Si':base.note==='Fa'&&sequence.slice(-2).join()==='Si,Re';
    picked.macros=picked.macros?.filter(m=>/^Attack/i.test(m.name)||(/^Damage\+/.test(m.name)===picked.chained))
      .map(m=>({...m,name:m.name.replace('Damage+','Damage')}));
    picked.resultText=picked.chained?'Kombo · AC bağımsız '+(base.note==='Fa'?6:3)+' m itme':'';
  }
  if(loading)picked.resultText=units+' doz '+label+' dolduruldu.';
  if(variable)picked.macros=picked.macros?.map(m=>({...m,formula:m.formula.split('$units').join(String(units))}));
  if(choices.some(t=>t.opportunity)&&choices.some(t=>t.gear?.actions?.some(a=>a.id===base.id))&&
      (picked.category==='Attack'||picked.macros?.some(m=>/^attack\b/i.test(m.name)))){
    picked.automation!.costs=picked.automation!.costs.filter(r=>apType(r,choices)!=='combat');
    picked.previewText='Wrath · İlk silah saldırısı ücretsiz';
    picked.freeStrike=true;
  }
  if(map&&movementAP&&!map.reuse)
    picked.automation!.costs.push({kind:'bar',targetId:'bar_map',name:'Movement AP',amount:movementAP});
  return picked;
}

import {gearDisabled} from './combatRules';
export function resolvesAction(action: CharacterAction) {
  return !!(action.speech || action.manualOutcome || action.battleEvent?.length || action.rollResolution ||
    action.macros?.some(m => m.bardDamage || action.instrumentAction === 'bonus-damage') ||
    action.effects?.some(e => e.effectType === 'status' && e.statusEntry && e.active !== false));
}

// A per-item consumption default must never charge a second dose on explicit self costs.
export function itemPlan(entry:Entry,action:CharacterAction,choices:Target[]){
  const plan=action.automation;
  if(!plan||!('consumable' in entry)||!entry.consumable||plan.costs.some(r=>r.kind==='item'&&resolve(r,choices)?.id===entry.id))return plan;
  // Producing a consumable from its own card is not a use of the finished item.
  if(isProduction(action)&&plan.gains.some(r=>r.kind==='item'&&resolve(r,choices)?.id===entry.id))return plan;
  return {...plan,costs:[...plan.costs,{kind:'item' as const,name:entry.name,targetId:entry.id,amount:1}]};
}
export function isProduction(action:CharacterAction){
  return action.craftType!=='repair'&&(action.mechanic==='craftAmmo'||action.craftType==='basic'||action.craftType==='other');
}
export function previewAction(entry: Entry, action: CharacterAction, choices: Target[], inCombat = true, count = 1):{reason:string;changes:Map<string,number>} {
  if(action.damageError)return {reason:action.damageError,changes:new Map()};
  if('locked' in entry&&entry.locked)return {reason:entry.lockReason||'Spell locked',changes:new Map()};
  const changes = new Map<string, number>();
  const blocked = (reason: string) => ({ reason, changes: new Map<string, number>() });
  if(action.mechanic==='sessionIncome'){
    if(count!==1)return blocked('Oturum geliri bir kez alınabilir.');
    const current=choices.find(t=>t.sessionId);
    if(!current)return blocked('Katıldığın açık bir oturum gerekli.');
    if(current.claimed)return blocked('Bu oturumun geliri alındı.');
  }
  if(choices.some(t=>t.bloodDown))return blocked('Blood · Baygınken eylem kullanılamaz.');
  if(inCombat&&choices.some(t=>t.kind==='bar'&&t.id==='bar_exhaustion'&&t.base>=3)&&choices.some(t=>t.id==='level_mod'))
    return blocked('Exhaustion • Baygınken eylem kullanılamaz.');
  if(isAutomation(action.automation)&&(action.craftType&&!action.materialCredit&&choices.some(c=>c.discipline)||action.mechanic==='reload'||action.options?.length||action.spend||action.automation?.costs?.some?.(r=>r?.scale)||action.automation?.gains?.some?.(r=>r?.scale))){
    if(action.options?.length){
      const modes=action.options.map((_,i)=>previewAction(entry,prepareAction(action,choices,i,undefined,undefined,entry),choices,inCombat,count));
      return modes.find(m=>!m.reason)??modes[0];
    }
    action=prepareAction(action,choices,0,undefined,undefined,entry);
  }
  if(!action.freeStrike&&choices.some(t=>t.opportunity)&&'equipped' in entry)action=prepareAction(action,choices,0,undefined,undefined,entry);
  if(!action.speech&&choices.some(t=>t.speech))action=prepareAction(action,choices,0,undefined,undefined,entry);
  if(action.battleEvent?.length&&!validTemplate(action.battleEvent,action.rollResolution ? 1 : action.macros?.length??0))return blocked('Geçersiz hedef veya zar bağlantısı');
  if('loveHurts' in entry&&entry.loveHurts){
    if(!choices.some(t=>t.id===entry.id&&t.gear))return blocked('Kılıcı Equipment klasörüne taşı.');
    const sword=entry.loveHurts;
    if(action.mechanic==='temptingRay'&&action.chargeSpend!==undefined&&(!Number.isSafeInteger(action.chargeSpend)||action.chargeSpend<0||action.chargeSpend>sword.charges))return blocked('0 ile '+sword.charges+' arasında şehvet yükü seç.');
    if(['curseSave','freeBlade'].includes(action.mechanic||'')&&choices.some(t=>t.id===entry.id&&t.curseImmune))return blocked('Curse bağışıklığın var. Lanet seni etkilemiyor.');
    if(action.mechanic==='lustCharge'&&sword.charges>=10)return blocked('Şehvet yükleri dolu.');
    if(['curseSave','freeBlade'].includes(action.mechanic||'')&&!sword.bound)return blocked('Lanet yok.');
    if(action.mechanic==='whipHook'&&!sword.whip)return blocked('Önce BDSM moduna geç.');
  }
  if(isAutomation(action.automation)&&action.automation.costs.some(r=>r.targetId==='bar_ferferi')&&!choices.some(t=>t.gear?.equipped&&!t.disabled&&t.gear.quantity>0&&t.gear.actions?.some(a=>a.mechanic==='ringSpend')))return blocked('Önce Ferferi yüzüğünü kuşan.');
  if(action.mechanic==='sleepSix'&&choices.some(t=>t.id==='bar_mutagen'&&t.base===0))return blocked('Mutagen zaten 0.');
  if(choices.some(t=>t.shapeLocked)&&(action.mechanic==='animal'||action.automation?.statuses?.some(s=>s.tags?.includes('Transformation')||s.tags?.includes('Polymorph'))))
    return blocked('Şekil değiştirme engellendi.');
  if(action.mechanic==='phase'&&choices.some(t=>t.phasing))return blocked('Geçiş zaten aktif.');
  if(action.mechanic==='absorbLast'&&!choices.some(t=>t.hit))return blocked('Henüz geri alınabilecek hasar yok.');
  if(action.mechanic==='sim'){
    const liquid=choices.find(t=>t.potion&&t.id===action.liquidId);
    if(!liquid||liquid.disabled||liquid.base<1)return blocked('Stokta olan bir iksir seç.');
    if('liquidId' in entry&&entry.liquidId===liquid.id)return blocked('Bu doz zaten hazır.');
  }
  if(action.mechanic==='inject'&&(!action.liquidId||choices.find(t=>t.id===action.liquidId)?.disabled))return blocked('Önce iksir hazırla.');
  if(action.mechanic==='guard'&&choices.some(t=>t.guard))return blocked('Yüksek Kontrol zaten hazır.');
  if(action.mechanic==='rearArmor')return blocked('Otomatik sırt koruması.');
  if(['emergencyRefill','rearRepair'].includes(action.mechanic||'')&&Number(entry.actions?.find(a=>a.id===action.rechargeActionId)?.usageRemaining)>0)return blocked('Kullanım hakkın henüz bitmedi.');
  if(action.mechanic==='kinetic'&&choices.some(t=>t.silent))return blocked('Konuşamıyorsun.');
  if(action.mechanic==='coilShot'&&action.name.includes('W-04')&&choices.some(t=>t.silent))return blocked('Silence · Bu iğneye yön veremezsin.');
  if(action.mechanic==='temptingRay'&&choices.some(t=>t.ray))return blocked('Tempting Ray zaten açık.');
  if(action.mechanic==='vesselExit'&&!choices.some(t=>t.inside))return blocked('Önce bir cesedin içinde kal.');
  if(['vesselHide','vesselBurst'].includes(action.mechanic||'')&&choices.some(t=>t.inside))return blocked('Önce bulunduğun cesetten çık.');
  if(action.mechanic==='smallChamber'&&Number(action.usageRemaining)<=0)return blocked('Hazne boş · Reload ile bir mermi doldur.');
  if(action.rechargeActionId){
    const slot=entry.actions?.find(a=>a.id===action.rechargeActionId);
    if(!slot||slot.id===action.id||!Number.isSafeInteger(Number(slot.maxUsage))||Number(slot.maxUsage)<1)
      return blocked('Yenilenecek hak bulunamadı.');
    if(!(Number(slot.usageRemaining)<Number(slot.maxUsage)))return blocked(slot.name+' zaten dolu.');
  }
  if(action.magazine){
    const pool='magazine' in entry?entry.magazine:undefined;
    const dose=action.dose;
    if(!pool||!dose||!Number.isSafeInteger(dose.quantity))return blocked('Geçerli doz seç.');
    if(action.magazine==='fire'&&(pool.loaded[dose.id]??0)<1)return blocked('Önce bu iksiri doldur.');
    if(action.magazine==='load'&&(dose.quantity<1||Object.values(pool.loaded).reduce((n,x)=>n+x,0)+dose.quantity>pool.capacity))
      return blocked('Boş yuva sayısını kontrol et.');
  }
  if(['inspiration','mist','sibbir'].includes(action.mechanic||''))return blocked('Otomatik ekipman etkisi.');
  if(action.mechanic==='wayfinder'&&choices.some(t=>t.recharge))return blocked('Yüzük şarj oluyor · Statülerden kalan süreyi kontrol et.');
  if(choices.some(t=>t.mist)&&(action.battleEvent?.some(g=>g.effects.some(o=>['damage','currentHpDamage','bleed'].includes(o.kind)))||action.macros?.some(m=>/damage|hasar/i.test(m.name))))return blocked('Beyaz sis · Hasar veremezsin.');
  if(['coils','coilBlock'].includes(action.mechanic||'')&&choices.some(t=>t.offline))return blocked('I.E.C. bekleme süresinde.');
  if(action.mechanic==='poxExtend'&&!choices.some(t=>t.poxVision))return blocked('Önce Pox-Seer kullan.');
  if(choices.some(t=>t.noAttack)&&(action.category==='Attack'||action.macros?.some(m=>/^attack|saldırı/i.test(m.name))||action.battleEvent?.some(g=>g.effects.some(o=>o.attackRoll!==undefined))))return blocked('Chains of Restrainment · Kanıbozuk saldırı yapamaz.');
  if(choices.some(t=>t.disarmed)&&'equipped' in entry&&(action.category==='Attack'||action.macros?.some(m=>/^attack/i.test(m.name))))return blocked('Koşullu etkilerden silahı geri al.');
  const sanctum=choices.find(t=>t.sanctumBlock)?.sanctumBlock;
  if(action.mechanic==='sanctum'&&sanctum)return blocked(sanctum);
  const air=choices.find(t=>t.id==='bar_oxygen');
  if(air&&air.base<=100)return blocked('Baygın · O₂ desteği gerekli.');
  if(air&&air.base<=200&&!action.name.endsWith('Nefes al'))return blocked('O₂ düşük · Yalnız nefes alabilirsin.');
  if(action.mechanic==='breathe'&&!inCombat&&(air?.breaths||0)>=10)return blocked('Dakikada en fazla 10 nefes.');
  if(choices.some(t=>t.collar)&&/\b(howl|uluma)\b/i.test(entry.name+' '+action.name))return blocked('Kurtadam Tasması · Uluyamazsın.');
  if(action.name.endsWith('Nefes al')&&air?.breath&&inCombat)return blocked('Bu tur nefes aldın.');
  if(choices.some(t=>t.id===entry.id&&t.disabled))return blocked('Büyülü eşya devre dışı.');
  if(action.mechanic==='stab'&&!action.macros?.some(m=>m.name.startsWith('Damage'))&&!weaponChoices(action,choices).options?.length)return blocked('Silah saldırısı bulunamadı.');
  if(action.mechanic==='ageOutside'&&inCombat)return blocked('Savaşta diğer modu kullan.');
  if(action.combatOnly&&!inCombat)return blocked('Yalnızca savaşta kullanılır.');
  if(action.requiresGearId&&!choices.some(t=>t.id===action.requiresGearId&&t.gear?.equipped&&t.gear.quantity>0&&!t.disabled))return blocked('Bağlı ekipman kuşanılmalı.');
  if(action.requiresEquipped&&(!('equipped' in entry)||!entry.equipped))return blocked('Önce ekipmanı kuşan.');
  if('requiresEquipped' in entry&&entry.requiresEquipped&&!entry.equipped)return blocked('Önce ekipmanı kuşan.');
  const saved = itemPlan(entry,action,choices);
  if (!saved) return blocked('Manual action');
  const problem = validatePlan(saved, choices, !!(action.maxUsage || action.usageRemaining), resolvesAction(action));
  if (problem) return blocked(problem);
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000000 || (count !== 1 && !saved.extraTargetAP))
    return blocked('Geçerli bir hedef sayısı gir.');
  const plan = castPlan(saved, choices, inCombat, count);
  if ('active' in entry && entry.active === false) return blocked('group' in entry?'Talent devre dışı.':'Status is inactive');
  if ('quantity' in entry && !(entry.quantity > 0) && !plan.gains.some(r=>r.kind==='item'&&r.targetId===entry.id)) return blocked('Item out of stock');
  if (action.instrumentAction && !('equipped' in entry && entry.equipped)) return blocked('Önce ekipmanı kuşan.');
  if (action.instrumentAction === 'countermelody' && !inCombat) return blocked('Yalnızca savaşta kullanılır.');
  if (action.instrumentAction === 'resonance' && action.resonanceReady) return blocked('Sonraki uygun Bard büyüsü için hazır.');
  if (action.requiresSpellSchool) {
    if (!('equipped' in entry && entry.equipped)) return blocked('Önce ekipmanı kuşan.');
    if (!action.followUpReady) return blocked('Önce bir ' + action.requiresSpellSchool + ' büyüsü kullan.');
  }
  if (!(usesLeft(action.usageRemaining, action.maxUsage) >= 1)) return blocked('No action uses left');
  if ('totalUsage' in entry && !(usesLeft(entry.usageRemaining, entry.totalUsage) >= 1)) return blocked('No spell uses left');
  for (const rule of plan.conditions) {
    const target = resolve(rule, choices)!;
    if (!Number.isFinite(target.value) || !matches(target.value, rule))
      return blocked(target.name + ' ' + rule.operator + ' ' + rule.amount + ' required · current ' + target.value);
  }
  if(choices.some(t=>t.ringLocked)&&[...plan.costs,...plan.gains].some(r=>apType(r,choices)==='reaction'))return blocked('Ferferi · Long Rest’e kadar Reaction kapalı.');
  if(action.mechanic==='absorbLast'){
    const {armor,hp}=choices.find(t=>t.hit)!.hit!;
    const health=choices.find(t=>t.id==='bar_hp')!;
    const shield=choices.find(t=>t.id==='bar_armor');
    const life=health.base+hp;
    const armorNow=(shield?.base||0)+armor;
    const decay=health.decay?hp+armor:0;
    if(shield)changes.set(key(shield),Math.max(0,armorNow-decay));
    changes.set(key(health),decay?life-Math.max(0,decay-armorNow):Math.max(life,Math.min(health.max??life,life+hp+armor)));
  }
  // All costs must be affordable before any gains are credited.
  for (const [sign, group] of [[-1, plan.costs], [1, plan.gains]] as const) {
    for (const rule of group) {
      const target = resolve(rule, choices)!;
      const id = key(target);
      if (!Number.isFinite(target.base)) return blocked(target.name + ' is calculated. Choose a numeric resource.');
      if(target.gear&&(target.gear.bound&&target.gear.equipped||boundSword(target.gear,target.curseImmune))&&(changes.get(id)??target.base)+sign*rule.amount<1)return blocked('Lanetli kılıç bırakılamaz.');
      if(sign>0&&target.decay){
        const armor=choices.find(t=>t.kind==='bar'&&['bar_armor','bar_armor_points','armor_points','bar_ar'].includes(t.id))||choices.find(t=>t.kind==='bar'&&['armor','armour','armor points'].includes(t.name.toLowerCase()));
        const armorKey=armor&&key(armor);
        const currentArmor=armor&&armorKey?Math.max(0,changes.get(armorKey)??armor.base):0;
        const factor=target.corrosion?2:1;
        const block=Math.min(currentArmor,rule.amount*factor);
        if(armorKey)changes.set(armorKey,currentArmor-block);
        changes.set(id,(changes.get(id)??target.base)-rule.amount+Math.ceil(block/factor));
        continue;
      }
      const next = (changes.get(id) ?? target.base) + sign * rule.amount;
      if(sign<0&&target.id==='bar_pressure'&&next<10&&choices.some(t=>t.sprint))return blocked('Sandevistan açıkken en az 10 Pressure kalmalı.');
      if (sign < 0 && (next < 0 || target.value + next - target.base < 0))
        return blocked('Needs ' + (target.base - next) + ' ' + target.name + ' · available ' + Math.min(target.base, target.value));
      if (sign > 0 && target.max !== undefined && next > target.max && rule.overflow!=='allow') {
        if(rule.overflow==='clamp'){changes.set(id,Math.max(target.base,target.max));continue;}
        return blocked(target.name + ' would exceed ' + target.max);
      }
      changes.set(id, next);
    }
  }
  return { reason: '', changes };
}

export function executeAction(sheet: Sheet, source: Source, entryId: string, actionId: string, count = 1, index=0, units?:number, ingredients:number[]=[],customText='',movementInput?:number) {
  const entry = sheet[source]?.find(e => e.id === entryId);
  const raw = entry?.actions?.find(a => a.id === actionId);
  const base = raw&&weaponChoices(raw,targets(sheet));
  if(!base || (base.options?.length && !base.options[index]))throw Error('Seçenek bulunamadı.');
  if(base.mechanic==='loveAttack'&&units!==undefined&&(!Number.isSafeInteger(units)||units<0))throw Error('Mesafe indirimini kontrol et.');
  const map=movementBudget(base,targets(sheet),index);
  if(map&&(map.separate?movementInput:units)===undefined)throw Error('Harcanacak Movement AP miktarını gir.');
  const action = prepareAction(base,targets(sheet),index,units,movementInput,entry);
  if(action.damageError)throw Error(action.damageError);
  if (!entry || !action?.automation) throw Error('Action is unavailable.');
  action.automation=itemPlan(entry,action,targets(sheet))!;
  if(base.mixture){
    const {count:required,effects}=base.mixture;
    if(ingredients.length!==required||new Set(ingredients).size!==required||ingredients.some(i=>!Number.isInteger(i)||!effects[i]))
      throw Error(required+' farklı etki seç.');
    const description=ingredients.map(i=>effects[i]).join(' · ');
    action.resultText=description;
    if(base.mechanic==='infection'){
      const ctx={...damageContext(targets(sheet),entry),movementAP:map?.separate?movementInput:units};
      const ap=damageAP(base);
      action.battleEvent=infectionEvent(ingredients,sheet.values.level,{
        instant:damagePlan(action.damageEffects?.infection??{stat:'int',base:'@recommended / 2'},ap,ctx).value,
        tick:damagePlan(action.damageEffects?.poison??{stat:'int',base:'@recommended / 4'},ap,ctx).value
      });
    }
    else action.automation={...action.automation,statuses:[...action.automation.statuses,{name:entry.name,description,duration:1,unit:'custom',modifiers:[]}]};
  }
  const choices = targets(sheet);
  const { reason, changes } = previewAction(entry, action, choices, sheet.inCombat, count);
  if (reason) throw Error(reason);
  const objectName=customText.trim().replace(/\s+/g,' ');
  if(action.detailPrompt){
    if(!objectName||objectName.length>100)throw Error(action.detailPrompt);
    action.resultText=[objectName,action.resultText].filter(Boolean).join(' · ');
    action.automation={...action.automation,statuses:action.automation.statuses.map(s=>({...s,description:action.resultText||objectName}))};
    action.battleEvent=action.battleEvent?.map(g=>({...g,effects:g.effects.map(e=>e.status?
      {...e,status:{...e.status,description:[objectName,e.status.description].filter(Boolean).join(' · ')}}:e)}));
  }
  if(action.mechanic==='mending'){
    if(!objectName||objectName.length>100)throw Error('Tamir edilecek nesneyi yaz.');
    if(action.triedObjects?.some(v=>fold(v)===fold(objectName)))throw Error('Bugün bu nesne için Mending denendi.');
    action.name+=' · '+objectName;
  }
  const switchingOff=action.mechanic==='sandevistan'&&has(sheet.statuses,'Sandevistan');
  if(switchingOff)changes.set('bar:bar_map',Math.max(0,(sheet.values.bar_map_current||0)-5));
  const school = source === 'spells' && 'magicSchool' in entry && action.isSpellCast !== false
    ? entry.magicSchool : '';
  const instrument = instrumentEffects(sheet.inventory.filter(i=>!gearDisabled(i,sheet.statuses)));
  const resonating = instrument.resonance && canResonate(entry, action);
  const spendUse = (value: string) => value ? String(Number(value) - 1) : value;
  function update<T extends Entry>(item: T, collection: Source): T {
    const next = { ...item };
    if ('quantity' in next) next.quantity = changes.get('item:' + item.id) ?? next.quantity;
    if (source === collection && item.id === entryId) {
      if ('totalUsage' in next) next.usageRemaining = spendUse(next.usageRemaining);
      if(action.magazine&&action.dose&&'magazine' in next&&next.magazine){
        const {id,quantity}=action.dose;
        const pool=next.magazine;
        next.magazine={...pool,loaded:{...pool.loaded,[id]:(pool.loaded[id]??0)+quantity}};
      }
      next.actions = item.actions?.map(a => a.id === actionId ? { ...a, usageRemaining: spendUse(a.usageRemaining),
        ...(a.mechanic==='mending'?{triedObjects:[...a.triedObjects||[],objectName]}:{}),
        ...(a.mechanic==='sandevistan'&&!switchingOff?{activations:(a.activations||0)+1}:{}) }
        : action.rechargeActionId && a.id === action.rechargeActionId ? {...a,usageRemaining:action.mechanic==='reload'?String(Math.min(Number(a.maxUsage),Number(a.usageRemaining)+1)):a.maxUsage!} : a);
    }
    return next;
  }
  const originLevel=source==='spells'&&action.isSpellCast!==false&&'level' in entry?spellLevel(entry.level):undefined;
  const statuses = action.automation.statuses;
  const policy=systemFor(sheet)?.statusRules;
  const applied: CharacterStatus[] = (resonating ? statuses.concat(statuses) : statuses).map(status => instanceParams({
    ...(status.ruleId?{ruleId:status.ruleId}:{}),...(status.turnDamage!==undefined?{turnDamage:status.turnDamage,damageType:status.damageType}:{}),
    id: freshId(), tags: status.tags??infer(status.name), name: status.name, description: status.description, active: true, folderId: null,
    durationType: status.unit, duration: String(status.duration), maxDuration: String(status.duration),
    durationEndBehavior: 'delete', effects: status.modifiers.map(r => ({
      id: freshId(), effectType: 'attribute', targetId: resolve(r, choices)!.id, value: String(r.amount), active: true,
    })),
  },policy));
  if(source==='statuses'&&action.mechanic==='situationalDie'){
    const disadvantage=has([entry as CharacterStatus],'Situational Disadvantage');
    applied.push({id:freshId(),name:'Sonraki zar · '+(disadvantage?'Dezavantaj':'Avantaj'),description:entry.name,armedMode:disadvantage?'disadv':'adv',active:true,effects:[],duration:'1',durationType:'short-rest',durationEndBehavior:'delete',tags:['Potion Roll']});
  }
  if(action.mechanic==='phase'&&applied[0])applied[0].pending='Koşmaya başla · Koşarken saldırılar isabet etmez';
  if(action.freeStrike)applied.push({id:freshId(),name:'Wrath · Ücretsiz saldırı kullanıldı',effects:[],description:'Tur sonunda yenilenir.',durationType:'round',duration:'1',durationEndBehavior:'delete',tags:['Opportunity Spent'],active:true});
  if(action.mechanic==='temptingRay')applied.push({id:freshId(),folderId:null,name:'Tempting Ray',description:'Işın 1 tur açık. Görüş hattını ve 5 m çekim alanını takip et.',duration:'1',durationType:'round',durationEndBehavior:'delete',spellLevel:4,active:true,effects:[],tags:['Magic','Tempting Ray']});
  if(action.mechanic==='coilShot'){
    if(!sheet.inCombat||has(sheet.statuses,'Coils Used')||has(sheet.statuses,'Coils Offline')||
      !sheet.inventory.some(i=>i.equipped&&i.quantity>0&&!gearDisabled(i,sheet.statuses)&&i.actions?.some(a=>a.mechanic==='coils')))delete action.mechanic;
    else applied.push({id:freshId(),name:'I.E.C. · İlk saldırı yapıldı',description:'Tur sonunda yenilenir.',duration:'1',durationType:'round',durationEndBehavior:'delete',active:true,effects:[],tags:['Coils Used']});
  }
  if(action.mechanic==='poxVision')applied.push({id:freshId(),name:'Pox-Seer',description:'Bakteriler görünür.',duration:'1',durationType:'round',durationEndBehavior:'delete',active:true,effects:[],tags:['Vision','Pox-Seer','Magic']});
  if(base.mixture&&base.mechanic!=='infection'&&applied.length){
    Object.assign(applied.at(-1)!,{mixtureParts:ingredients,tags:['Infection'],pending:'Karışımı hazırla · Koşullu etkilerden kullan'});
  }
  if(action.mechanic==='elastic'){
    const length=1.5*((sheet.values.con_mod||0)+1);
    applied.push({id:freshId(),name:'Body Elasticity',description:'Uzamış uzvunu kullanırsan · '+length+' m',active:true,effects:[],durationType:'battle',duration:'1',pending:'Uzamış uzvunu kullanırsan',chargeBonus:1+Math.max(0,Math.floor(length/1.5)-3)});
  }
  if(action.mechanic==='breathe'&&!sheet.inCombat)applied.push({id:freshId(),name:'Nefes',description:'Dakikada 10',active:true,hidden:true,effects:[],durationType:'minute',duration:'1',durationEndBehavior:'delete',tags:['Breath']});
  if(action.name.endsWith('Nefes al')&&sheet.inCombat)applied.push({id:freshId(),name:'Nefes',description:'Turda bir',active:true,effects:[],durationType:'round',duration:'1',tags:['Breath']});
  const spells=sheet.spells.map(s=>update(s,'spells')).map(s=>!s.actions?.some(a=>a.grantNotes)?s:{...s,actions:s.actions.map(a=>{
    if(a.grantNotes)return {...a,sequence:action.note?[...a.sequence||[],action.note].slice(-2):[]};
    if(!a.note)return a;
    const turns=[...a.noteTurns||[]];
    if(action.grantNotes&&s.id===entryId)turns.push(...(resonating?[3,3]:[3]));
    if(action.note&&a.id===actionId)turns.shift();
    return {...a,noteTurns:turns,usageRemaining:String(turns.length),maxUsage:String(Math.max(1,turns.length))};
  })});
  if(sheet.core?.ring?.enabled!==false&&changes.get('bar:bar_ferferi')===0&&Number(sheet.values.bar_ferferi_current)>0){
    const amount=(sheet.core?.ring?.armor??50)*Math.max(0,sheet.values.level||0);
    if(sheet.core?.ring?.legacy){
      const current=Number(sheet.bars.find(b=>b.id==='bar_armor')?.currentValue||0);
      changes.set('bar:bar_armor',Math.max(current,Math.min(current+amount,sheet.values.armor_max??current)));
    }else{
    applied.push({id:freshId(),name:'Ferferi · Reaction tükendi',description:'Long Rest’e kadar Reaction kullanılamaz. Ek zırh +'+amount,
      tags:['Ring Exhausted'],duration:'1',durationType:'long-rest',durationEndBehavior:'delete',active:true,effects:[]});
    changes.set('bar:bar_armor',Number(sheet.bars.find(b=>b.id==='bar_armor')?.currentValue||0)+amount);
    changes.set('bar:bar_rap',0);
    }
  }
  const bar=choices.find(t=>t.id==='bar_mutagen');
  const overflow=bar&&bar.max!==undefined&&bar.base+action.automation.gains.filter(g=>g.targetId===bar.id).reduce((n,g)=>n+g.amount,0)>bar.max;
  const cleanse=action.mechanic==='untouchable'?sinCleansing(sheet.statuses):sheet.statuses;
  if(overflow&&action.mechanic==='insatiable')for(const s of applied)if(has([s],'Insatiable'))applied.splice(applied.indexOf(s),1);
  const previous=spellTransitions(action,cleanse.filter(s=>!(overflow&&has([s],'Insatiable')||action.mechanic==='sleepSix'&&has([s],'Hunger')||source==='statuses'&&s.id===entryId&&action.mechanic==='staminaCheck')),applied);
  if(['gas','blood','animal','phase'].includes(action.mechanic||'')&&applied.length){
    for(const s of applied){
      const prior=previous.findIndex(p=>p.active!==false&&p.name===s.name);
      if(prior>=0)previous.splice(prior,1);
    }
  }
  for(const [i,s] of applied.entries()){
    s.tags??=infer(s.name);
    if(s.tags.includes('Superior Vitality'))
      s.effects.push({id:freshId(),effectType:'attribute',targetId:'con_mod',value:'1',active:true});
    if(s.tags.includes('Cricket Jump'))
      s.actions=[{id:freshId(),name:'Zıplama mesafesi',mechanic:'jump',description:s.description,cost:'',usageRemaining:'',
        manualOutcome:true,automation:emptyAutomation()}];
    if(originLevel!==undefined)s.spellLevel=originLevel;
    applied[i]=classifyStatus(s,policy);
  }
  const generalItems=sheet.generalItems.map(i=>update(i,'generalItems'));
  if(action.mechanic==='blightForge'){
    const forged=makeBlightGear(customText);
    generalItems.push(forged);
    action.resultText='Blight Forged üretildi · '+forged.description;
  }
  if(action.creates)generalItems.push({id:freshId(),name:action.creates,quantity:1,macros:[],status:'unequipped',description:entry.name});
  const paid = {
    talentState: action.materialCredit||action.mechanic==='sessionIncome'?{
      ...sheet.talentState,...(action.materialCredit?{credit:{...sheet.talentState?.credit,...action.materialCredit}}:{}),
      ...(action.mechanic==='sessionIncome'&&sheet.sessionId?{claims:[...sheet.talentState?.claims||[],sheet.sessionId]}:{})
    }:sheet.talentState,
    resolvedAction:action, resonating,
    bars: (action.mechanic==='absorbLast'?writeHit(sheet.bars):sheet.bars).map(b => ({ ...b, currentValue: String(changes.get('bar:' + b.id) ?? b.currentValue) })),
    paidCosts: castPlan(action.automation, choices, sheet.inCombat ?? true, count).costs,
    attributeChanges: changes,
    inventory: sheet.inventory.map(item => {
      let next = update(item, 'inventory');
      if(source==='inventory'&&item.id===entryId){
        next=swordUpdate(next,action);
        if(action.mechanic==='inject')next={...next,liquidId:''};
        if(action.mechanic==='sim')next={...next,liquidId:action.liquidId};
      }
      if (resonating || !next.equipped || next.quantity <= 0) next = clearResonance(next);
      if (source === 'inventory' && item.id === entryId && action.instrumentAction === 'resonance') {
        next.actions = next.actions?.map(a => a.id === actionId ? { ...a, resonanceReady: true } : a);
      }
      return action.instrumentAction === 'bonus-damage' ? next : updateFollowUps(next, school);
    }),
    generalItems,spells,features:sheet.features?.map(f=>update(f,'features')),
    statuses: applied.reduce((list,s)=>withStatus(list,{...s,appliedBy:{action:entry.name+' · '+action.name}},policyFor(s,policy).p),previous.filter(s=>!(switchingOff&&has([s],'Sandevistan')||action.mechanic==='guard'&&has([s],'Aerofall Guard')||applied.some(a=>a.tags?.includes('Anti Projectile'))&&has([s],'Anti Projectile')||source==='statuses'&&s.id===entryId&&has([s],'Trapped Projectile'))).filter(s=>!(action.mechanic==='poxVision'&&(has([s],'Pox-Seer')||has([s],'Pox Renewal')))).filter(s=>!(source==='statuses'&&s.id===entryId&&action.mechanic==='infection'&&has([s],'Infection Preparation')&&Number(action.usageRemaining)===1)).filter(s=>s.active===false||!(action.speech&&s.nextAttackSpeech||action.storedBonus&&s.storedDamage)).map(s => action.mechanic==='poxExtend'&&has([s],'Pox-Seer')?{...s,duration:String(Number(s.duration)+1)}:update(s, 'statuses'))),
  };
  // A prepared S.I.M. dose takes effect only when its stock is actually spent.
  const consumedId=action.mechanic==='inject'?action.liquidId:entryId;
  const effect=source==='inventory'&&paid.paidCosts.some(r=>r.kind==='item'&&r.targetId===consumedId&&r.amount>0)
    ?sheet.inventory.find(item=>item.id===consumedId)?.onConsume:undefined;
  if(effect==='satiety'){
    paid.statuses=paid.statuses.filter(s=>!has([s],'Hunger')&&!/^(hunger|açlık)$/i.test(s.name));
  }
  if(effect==='wakeAndRest'){
    const statuses=paid.statuses.filter(s=>!has([s],'Sleep')&&!/^(sleep|asleep|uyku|uyuyor)$/i.test(s.name));
    const rested=applyCharacterTimeProgression({
      id:'',name:'',race:'',className:'',...sheet.restContext,...sheet,...paid,statuses,
    },'long-rest',{minutes:0});
    paid.bars=rested.bars??paid.bars;
    paid.statuses=rested.statuses??[];
    paid.inventory=rested.inventory??paid.inventory;
    paid.generalItems=rested.generalItems??paid.generalItems;
    paid.spells=rested.spells??paid.spells;
    paid.features=rested.features??paid.features;
    paid.talentState=rested.talentState??paid.talentState;
  }
  return paid;
}

// Build weapon options from the live equipment list so upgrades are reflected immediately.
export function weaponChoices(base:CharacterAction,choices:Target[]):CharacterAction{
 if(base.mechanic==='sim'||base.mechanic==='inject'||base.mechanic==='drink'){
   const config=choices.find(t=>t.gear?.actions?.some(a=>a.id===base.id))?.gear;
   const liquid=choices.find(t=>t.gear&&t.potion&&t.id===(base.mechanic==='drink'?config?.id:config?.liquidId));
   if(base.mechanic==='sim'){
     const options=choices.flatMap(t=>t.gear&&t.potion&&!t.disabled?[{
       label:t.name+' · '+t.base+' adet',liquidId:t.id,description:t.gear.description,
       resultText:'S.I.M. · '+t.name+' hazır. Enjeksiyon için 0 AP.'+(t.gear.injection?.kind.startsWith('heal')?' Decay yoksa death save başarısını elle işaretle.':'')
     }]:[]);
     return {...base,previewText:liquid?'Hazır · '+liquid.name:'Enjeksiyon için 1 doz hazırla',options};
   }
   if(!liquid?.gear)return base;
   const item=liquid.gear;
   const dose=item.injection;
   const drink=item.actions?.find(a=>a.mechanic!=='drink'&&a.automation);
   const plan=emptyAutomation();
   plan.costs=[{kind:'item',name:item.name,targetId:item.id,amount:1}];
   if(dose&&dose.kind!=='status'){
     plan.gains=[{kind:'bar',name:'HP',amount:dose.amount,targetId:'bar_hp',overflow:'clamp',scale:dose.kind==='healPercent'?'percentMax':undefined}];
     plan.statuses=item.actions?.find(a=>a.mechanic==='drink')?.automation?.statuses??[];
   }else if(!dose&&drink?.automation){
     plan.statuses=drink.automation.statuses;
     plan.gains=drink.automation.gains;
   }else if(dose)plan.statuses=[{name:item.name,description:item.description||'',duration:1,unit:'round',modifiers:[]}];
   return {...base,liquidId:item.id,automation:plan,previewText:item.name,resultText:item.name+' · '+(dose?.kind.startsWith('heal')?
     (choices.some(t=>t.decay)?'Decay · Hasar ':'İyileşme ')+dose.amount+(dose.kind==='healPercent'?'%':' HP'):item.description||'Kullanıldı')};
 }
 if(base.mechanic!=='stab')return base;
 const rounds=base.bleed?.rounds??systemFor({systemId:choices.find(t=>t.systemId)?.systemId})?.statusRules?.bleed?.rounds??2;
 const options=choices.flatMap(t=>!t.gear||t.disabled||t.gear.quantity<=0?[]:(t.gear.actions||[]).flatMap(a=>{
   if(a.category!=='Attack'&&a.name!=='Attack')return [];
   const m=a.macros?.find(x=>/damage|hasar/i.test(x.name));
   if(!m)return [];
   const formula=m.formula.replace(/@@([\w-]+)/g,(_,key)=>String(Number(t.gear?.localVariables?.find(v=>v.id===key)?.value||0))).split('$units').join('0');
   return ['Slash','Piercing'].map((type,i)=>({
     label:t.name+' · '+a.name+' · '+(i?'Arkadan':'Önden'),
     macros:[{...m,formula,name:'Damage ('+type+')',...(m.damage?{damage:{stat:m.damage.stat,base:'@recommended * 0.6'}}:{})},...(base.macros||[])],
     resultText:(i?'Arkadan delme':'Önden kesme')+' · '+rounds+' tur kanama',
     battleEvent:[{label:'Hedef',limit:1,effects:[{kind:'damage' as const,amountRoll:0,type},{kind:'bleed' as const,ruleId:'bleed' as const,rounds,amountRoll:1}]}]
   }));
 }));
 return {...base,options};
}
