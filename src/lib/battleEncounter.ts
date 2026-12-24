import {tagged,movementPenalty} from './combatRules';
import { buildCharacterFormulaContext, evalCharacterFormula } from './characterContext';
import { battlePrompts } from './battleStart';
import type { CharacterData } from '../types/character';

export const INITIATIVE_FORMULA = '1d20 + @wis_mod + @initiative';
export const AP_TYPES = ['combat', 'movement', 'reaction'] as const;
export type ApType = typeof AP_TYPES[number];
export const AP_LABELS: Record<ApType,string> = { combat:'Combat AP', movement:'Movement AP', reaction:'Reaction AP' };
export const BATTLE_STATUSES = { fighting:'Fighting', downed:'Downed', stunned:'Stunned', defeated:'Defeated', unknown:'Unknown' } as const;
export type BattleStatus = keyof typeof BATTLE_STATUSES;
export type InitiativeMode = 'normal' | 'adv' | 'disadv';

export interface Encounter {
  id: string;
  closing?: boolean;
  name: string;
  dmId: string;
  dmName: string;
  dmPresenceId: string;
  turnId: string | null;
  round: number;
  createdAt: number;
}
export interface BattleViewer {
  id: string;
  uid: string;
  name: string;
  seenAt: number;
}
export interface InitiativeResult {
  total: number;
  dice: number[];
  kept: number;
  wis: number;
  bonus: number;
  mode: InitiativeMode;
}
export type ApVisibility = 'default' | 'hidden' | 'revealed';
export const AP_VISIBILITY: ApVisibility[] = ['default', 'hidden', 'revealed'];
export const ARMOR_TYPES = ['No armor', 'Light', 'Medium', 'Heavy', 'Encumbered'] as const;
export interface BattleMeter { current: number; max: number }
export interface BattleVitals { hp: BattleMeter; armor: BattleMeter; ac: number; armorType: number }

export const VITALS = ['armor','hp','ac','armorType'] as const;
export type Vital = typeof VITALS[number];
export const STATS = ['str','con','dex','int','wis','cha'] as const;
export type Visibility = Record<Vital,ApVisibility>;
export const DEFAULT_VISIBILITY:Visibility = {armor:'default',hp:'default',ac:'default',armorType:'default'};

export function initiativeEffects(character:CharacterData) {
  const battle = character.inCombat ? character.battleResources : undefined;
  // Older sheets persisted the option labels but not the numeric bonuses.
  const choices = battlePrompts(character.inventory || []).flatMap(q => q.kind === 'choice'
    ? q.options.filter(o => battle?.choices.includes(q.item+' · '+o.label)).map(o=>o.bonus) : []);
  const modifier = (character.statuses || []).reduce((n,status) =>
    n + (status.active !== false && Number.isFinite(status.rollModifier) ? status.rollModifier! : 0),0);
  return {
    bonus: modifier + (battle?.initiativeBonus ?? choices.reduce((n,b)=>n+(b.initiative ?? 0),0)),
    advantage: !!character.statuses?.some(s=>tagged(s,'Heightened Focus')) || (battle?.advantage ?? choices.some(b=>b.advantage)),
  };
}

export const statusIcon=(name:string)=>{
  if(/beyaz sis/i.test(name))return '🌫️';
  if(/ilgen/i.test(name))return '⛓️';
  const key=name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'');
  return ([
    [/fire|burn|yan[ıi]yor|alev/,'🔥'],[/frozen|\bice\b|donmu|buz/,'❄️'],[/poison|zehir|pox/,'☠️'],
    [/bleed|kanama/,'🩸'],[/silence|sessiz/,'🔇'],[/stun|sersem/,'💫'],[/shield|guard|kalkan|armor|koruma/,'🛡️'],
    [/heal|regen|iyile/,'💚'],[/invis|gorunmez/,'👻'],[/charm|lust|buyulen/,'💘'],[/sleep|uyku/,'💤'],
    [/haste|hız|speed/,'⚡'],[/slow|yavas/,'🐌'],[/fear|terror|korku/,'😱'],[/curse|lanet/,'🧿']
  ] as const).find(([pattern])=>pattern.test(key))?.[1];
};

export interface CombatSnapshot {
  icons?:string[];
  ap: Record<ApType, BattleMeter>;
  vitals: BattleVitals;
  wis: number;
  initiativeBonus: number;
}
export interface BattleCombatant extends Omit<CombatSnapshot, 'ap' | 'vitals'> {
  relations?:Record<string,'ally'|'enemy'>;
  addedBy?: string;
  addedOwner?: string;
  id: string;
  name: string;
  characterId: string;
  instance: number | null;
  schemaVersion?: 2 | 3;
  apVisibility?: ApVisibility;
  visibility?: Visibility;
  vitals?: BattleVitals;
  // Legacy rows are readable only by the DM until their AP is migrated.
  ap?: CombatSnapshot['ap'];
  death?:import('./deathSave').DeathState;
  status: BattleStatus;
  initiative: InitiativeResult | null;
  createdAt: number;
}

export const AP_BAR_IDS = { combat:'bar_cap', movement:'bar_map', reaction:'bar_rap' };
const apIds = { combat:'ap_combat', movement:'ap_movement', reaction:'ap_reaction' };

export function combatSnapshot(character: CharacterData): CombatSnapshot {
  const attributes = [...(character.mainAttributes || []), ...(character.secondaryAttributes || []),
    ...(character.otherAttributes || []), ...(character.skills || []), ...(character.resistances || [])];
  const initiativeAlias = attributes.find(a => a.name.trim().toLowerCase() === 'initiative' && a.id !== 'initiative');
  const hasInitiative = attributes.some(a => a.id === 'initiative');
  const context = buildCharacterFormulaContext(hasInitiative ? character : {
    ...character,
    otherAttributes: [...(character.otherAttributes || []), { id:'initiative',name:'Initiative',value:'0' }],
  });
  const meter = (ids: string[], names: string[], fallback = 0): BattleMeter => {
    const bar = character.bars?.find(b => ids.includes(b.id)) ||
      character.bars?.find(b => names.includes(b.name.trim().toLowerCase()));
    return {
      current: bar ? context[bar.id + '_current'] ?? evalCharacterFormula(bar.currentValue,context) : fallback,
      max: Math.max(0, bar ? (movementPenalty(character.statuses)&&bar.id==='bar_map'?context[bar.id+'_max']??context[bar.id+'_reset']??fallback:evalCharacterFormula(bar.maxValue || bar.resetValue || String(fallback),context)) : fallback),
    };
  };
  const attribute = (aliases: string[], fallback: number) => {
    const found = attributes.find(a => aliases.includes(a.id) || aliases.includes(a.name.trim().toLowerCase()));
    return found ? context[found.id] ?? fallback : fallback;
  };
  const getAp = (type: ApType) => meter([AP_BAR_IDS[type]], [AP_LABELS[type].toLowerCase()], context[apIds[type]] ?? 0);
  return {
    icons:[...new Set((character.statuses||[]).filter(s=>s.active!==false && !s.hidden)
      .map(s=>tagged(s,'Spell Shield')?'🛡️✨':statusIcon(s.name||'')).filter(Boolean) as string[])],
    ap: { combat:getAp('combat'), movement:getAp('movement'), reaction:getAp('reaction') },
    vitals: {
      hp: meter(['bar_hp', 'hp'], ['hp', 'health', 'hit points'], context.hp ?? context.max_hp ?? 0),
      armor: meter(['bar_armor', 'bar_armor_points', 'armor_points', 'bar_ar'], ['armor', 'armour', 'armor points']),
      ac: attribute(['ac', 'armor_class', 'armor class', 'armour class'], context.ac ?? 0),
      armorType: Math.max(0, Math.min(4, Math.trunc(attribute(['armor_type', 'armor_weight', 'armor type', 'armor weight', 'armour type'], 0)))),
    },
    wis: context.initiative_base ?? context.wis_mod ?? 0,
    initiativeBonus: initiativeEffects(character).bonus + (context.initiative ?? 0) + (!hasInitiative && initiativeAlias ? context[initiativeAlias.id] ?? 0 : 0),
  };
}

export interface QuickCharacterInput {
  name: string;
  hp: number;
  armor: number;
  ac: number;
  armorType: number;
  ap: Record<ApType, number>;
  initiative: number;
  stats?: Partial<Record<typeof STATS[number],number>>;
}

export function quickCharacter(input: QuickCharacterInput, id: string): CharacterData {
  const values = [...STATS.map(key=>input.stats?.[key] ?? 10),input.hp, input.armor, input.ac, input.armorType, ...AP_TYPES.map(type => input.ap[type])];
  const name = input.name.trim();
  if (!name || name.length > 100 || values.some(n => !Number.isInteger(n) || n < 0 || n > 100000)
    || input.armorType > 4 || !Number.isInteger(input.initiative) || Math.abs(input.initiative) > 100000)
    throw Error('Enter a name and valid whole numbers for combat stats.');
  const bar = (id: string, name: string, max: number) => ({id,name,currentValue:String(max),maxValue:String(max),color:'#c38b64'});
  return {
    id, name, race:'', className:'', visibility:'private', sendToSpreadsheet:false,
    mainAttributes: STATS.map(id=>({id,name:id.toUpperCase(),value:String(input.stats?.[id] ?? 10)})),
    otherAttributes: [
      {id:'ac',name:'Armor Class',value:String(input.ac)},
      {id:'armor_type',name:'Armor Type',value:String(input.armorType)},
      {id:'initiative',name:'Initiative',value:String(input.initiative)},
    ],
    bars:[
      bar('bar_hp','HP',input.hp), bar('bar_armor','Armor',input.armor),
      ...AP_TYPES.map(type => bar(AP_BAR_IDS[type],AP_LABELS[type],input.ap[type])),
    ],
  };
}

export function temporaryCharacter(source: CharacterData, id: string, name: string): CharacterData {
  const copy = structuredClone(source);
  return {...copy, id, name, visibility:'private', userId:null, controlUserIds:[], viewUserIds:[],
    ownerEmail:'', ownerTransferredAt:0, sendToSpreadsheet:false};
}

export function withBattleAp(character: CharacterData, ap: CombatSnapshot['ap']): CharacterData {
  const bars = [...(character.bars || [])];
  for (const type of AP_TYPES) {
    const index = bars.findIndex(bar => bar.id === AP_BAR_IDS[type] || bar.name.trim().toLowerCase() === AP_LABELS[type].toLowerCase());
    const values = {currentValue:String(ap[type].current),maxValue:String(ap[type].max)};
    if (index >= 0) bars[index] = {...bars[index],...values};
    else bars.push({id:AP_BAR_IDS[type],name:AP_LABELS[type],color:'#c38b64',...values});
  }
  return {...character,bars};
}

export function setBattleAp(character: CharacterData, type: ApType, current: number): CharacterData {
  if(type==='reaction'&&character.statuses?.some(s=>tagged(s,'Ring Exhausted'))&&current!==0)throw Error('Ferferi · Long Rest’e kadar Reaction kapalı.');
  const bar = character.bars?.find(b => b.id === AP_BAR_IDS[type]) ||
    character.bars?.find(b => b.name.trim().toLowerCase() === AP_LABELS[type].toLowerCase());
  const context = buildCharacterFormulaContext(character);
  if (!bar) {
    const max = context[apIds[type]] ?? 0;
    return {...character,bars:[...(character.bars || []),
      {id:AP_BAR_IDS[type],name:AP_LABELS[type],currentValue:String(current),maxValue:String(max)}]};
  }
  const base = evalCharacterFormula(bar.currentValue,context);
  const bonus = (context[bar.id+'_current'] ?? base) - base;
  if(type==='movement'&&movementPenalty(character.statuses))current=Math.min(current,combatSnapshot(character).ap.movement.max);
  return {...character,bars:character.bars?.map(b => b === bar ? {...b,currentValue:String(current-bonus)} : b)};
}

export function rollInitiative(row: Pick<BattleCombatant,'wis'|'initiativeBonus'>, mode: InitiativeMode, rng = Math.random): InitiativeResult {
  const die = () => Math.floor(rng() * 20) + 1;
  const dice = mode === 'normal' ? [die()] : [die(), die()];
  const kept = mode === 'disadv' ? Math.min(...dice) : Math.max(...dice);
  return { dice, kept, wis:row.wis, bonus:row.initiativeBonus, mode, total:kept + row.wis + row.initiativeBonus };
}

export function initiativeOrder(rows: BattleCombatant[]) {
  return [...rows].sort((a,b) => {
    if (a.initiative && b.initiative && a.initiative.total !== b.initiative.total)
      return b.initiative.total - a.initiative.total;
    if (!!a.initiative !== !!b.initiative) return a.initiative ? -1 : 1;
    return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  });
}

export function nextEncounterTurn(rows: BattleCombatant[], turnId: string | null, round: number) {
  const ordered = initiativeOrder(rows);
  const current = ordered.findIndex(row => row.id === turnId);
  for (let step = 1; step <= ordered.length; step++) {
    const index = (current + step) % ordered.length;
    if (['fighting','downed'].includes(ordered[index].status)) return {
      turnId: ordered[index].id,
      round: current >= 0 && current + step >= ordered.length ? round + 1 : Math.max(1, round),
    };
  }
  return { turnId:null, round };
}
