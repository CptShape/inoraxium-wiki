import type { BattleSettings } from './battle';

export interface CustomAttribute {
  id: string;
  name: string;
  value: string;
  favorite?: boolean;
  calculationType?: 'sum' | 'override-highest' | 'override-lowest';
  valueOptions?: Array<{
    value: string;
    label: string;
  }>;
}

export interface CharacterBar {
  recoveryRests?: number;
  lastHit?:import('../lib/polymorph').Hit;
  id: string;
  name: string;
  currentValue: string;
  maxValue: string;
  mode?: 'default' | 'resource';
  resetValue?: string;
  resetTrigger?: 'short-rest' | 'long-rest' | 'turn-end' | 'battle-end';
  color?: string;
  overflowColor?: string;
  useDefaultOverflowColor?: boolean;
  favorite?: boolean;
}

export interface SkillAttribute extends CustomAttribute {
  proficiencyMode?: 'none' | 'half' | 'proficient' | 'expertise';
  linkedMainAttributeId?: string;
}

export interface CharacterDiceMacro {
  damage?:import('../lib/damage').DamageSpec;
  bardDamage?: boolean;
  id: string;
  name: string;
  formula: string;
  resultFormat?: 'percent';
  folderId?: string | null;
}

export type CharacterReplenishTrigger = 'custom' | 'short-rest' | 'long-rest' | 'battle' | 'round';

export interface CharacterEntryFolder {
  legacyStatusColor?: string;
  id: string;
  name: string;
  color: string;
  parentId?: string | null;
  hidden?: boolean;
}

export interface ActionOption {
  damageEffects?:import('../lib/damage').DamageEffects;
  liquidId?:string;
  mechanic?:string;
  creates?:string;
  doseId?:string;
  statusEffects?:StatusEffect[];
  label:string;
  costs?:import('../lib/actionBlueprint').Rule[];
  gains?:import('../lib/actionBlueprint').Rule[];
  conditions?:import('../lib/actionBlueprint').Rule[];
  macros?:CharacterDiceMacro[];
  battleEvent?:import('../lib/battleEvents').EventTemplate[];
  resultText?:string;
  description?:string;
}
export interface CharacterAction {
  failureDamage?:number;
  damageError?:string;
  damageEffects?:import('../lib/damage').DamageEffects;
  experiment?:'magic'|'powder'|'flammable';
  experimentDC?:number;
  craftType?:'basic'|'repair'|'other';
  ranged?:boolean;
  materialCredit?:Record<string,number>;
  bleed?:{ruleId:'bleed';rounds?:number};
  freeStrike?:boolean;
  detailPrompt?:string;
  triedObjects?:string[];
  activations?:number;
  scopeApplied?:boolean;
  liquidId?:string;
  chargeSpend?:number;
  triggerToken?:string;
  forcedCritical?:boolean;
  embeddedSpellLevel?:number;
  options?:ActionOption[];
  speech?:'discount'|'heal';
  storedBonus?:number;
  arcaneCatcher?:boolean;
  note?:'Si'|'Re'|'Fa';
  noteTurns?:number[];
  sequence?:string[];
  chained?:boolean;
  grantNotes?:boolean;
  mechanic?:string;
  creates?:string;
  mixture?:{count:number;effects:string[]};
  requireCheck?:boolean;
  rechargeActionId?:string;
  magazine?:'load'|'fire';
  dose?:{id:string;quantity:number};
  spend?:{label:string;bar:string;min:number;gain?:boolean};
  combatOnly?:boolean;
  requiresGearId?:string;
  requiresEquipped?:boolean;
  manualOutcome?:boolean;
  battleEvent?: import('../lib/battleEvents').EventTemplate[];
  instrumentAction?: 'resonance' | 'countermelody' | 'bonus-damage';
  resonanceReady?: boolean;
  requiresSpellSchool?: string;
  followUpReady?: boolean;
  isSpellCast?: boolean;
  previewText?: string;
  resultText?: string;
  category?: 'Attack' | 'Heal' | 'Defense' | 'Control' | 'Utility';
  replenishOnNatural20?: boolean;
  rollResolution?: {
    modifierId: string;
    outcomes: Array<{ max?: number; label: string; description: string; healBase?: number; curse?: { key: string; name: string; amount: number } }>;
  };
  automation?: import('../lib/actionBlueprint').Automation;
  id: string;
  name: string;
  description: string;
  cost: string;
  usageRemaining: string;
  maxUsage?: string;
  replenishTrigger?: CharacterReplenishTrigger;
  replenishAmount?: string;
  macros?: CharacterDiceMacro[];
  effects?: StatusEffect[];
  battleSettings?: BattleSettings;
}

export interface CharacterLocalVariable {
  id: string;
  description: string;
  value: string;
  kind?: 'variable' | 'input' | 'resource';
  replenishTrigger?: CharacterReplenishTrigger;
  replenishMode?: 'gain' | 'set';
  replenishAmount?: string;
  maxValue?: string;
}

export interface CharacterDisplayStat {
  id: string;
  referenceId: string;
  row?: number;
  column?: number;
  colors?: {
    background?: string;
    value?: string;
    label?: string;
  };
}

export interface CharacterAttributeSectionModes {
  main?: 'all' | 'favorites' | 'hidden';
  secondary?: 'all' | 'favorites' | 'hidden';
  skills?: 'all' | 'favorites' | 'hidden';
  other?: 'all' | 'favorites' | 'hidden';
  resistances?: 'all' | 'favorites' | 'hidden';
  bars?: 'all' | 'favorites' | 'hidden';
}

export interface CharacterAttributeSectionColumns {
  display?: number;
  main?: number;
  secondary?: number;
  skills?: number;
  other?: number;
  resistances?: number;
  bars?: number;
}

export interface CharacterOverviewValueBox {
  id: string;
  mode?: 'default' | 'two-sided' | 'double-value' | 'pip-counter' | 'two-sided-pip';
  valueId: string;
  secondaryValueId?: string;
  barId: string;
  secondaryBarId?: string;
  color?: string;
  secondaryColor?: string;
  pipCount?: number;
  secondaryPipCount?: number;
  label?: string;
}

export interface CharacterOverviewSettings {
  mainAttributeIds?: string[];
  valueBoxes?: CharacterOverviewValueBox[];
}

export type CharacterGalleryImageTag = 'main' | 'splash-art' | 'token' | (string & {});
export type CharacterGalleryTagCategory = 'character' | 'meta' | 'general' | 'character-specific';

export interface CharacterGalleryImage {
  favorite?:boolean;
  id: string;
  url: string;
  thumbUrl?: string;
  label?: string;
  tags?: CharacterGalleryImageTag[];
  createdAt?: number;
  /** Character-local role selection referencing an image from the shared gallery. */
  globalGalleryImageId?: string;
  /** Tags scoped to this character; never published to the global tag registry. */
  characterSpecificTags?: string[];
  /** Inherited tags suppressed for this particular image in the public gallery. */
  galleryExcludedTags?: string[];
}

export interface CharacterSpell {
  rarity?: import('../lib/rarity').Rarity;
  spellType?: 'Active'|'Passive'|'Reaction'|'Conditional';
  special?:boolean;
  spellTags?:string[];
  targetType?:string;
  range?:string;
  durationLabel?:string;
  damageType?:string;
  locked?:boolean;
  lockReason?:string;
  customColor?:boolean;
  mechanicId?:string;
  favorite?:boolean;
  dmPrompt?:string;
  trigger?:{
    event:'turn-start'|'turn-end'|'cast'|'targeted'|'deal-damage'|'damage'|'status'|'save'|'threshold';
    bar:string; amount:number; conditionBar?:string; threshold?:number;
    requireStatus?:string; confirm?:boolean;
  };
  passive?:'schizophrenicPlague';
  passiveDamage?:import('../lib/damage').DamageSpec;
  id: string;
  name: string;
  description: string;
  homebrewImageUrl?: string;
  homebrewImageThumbUrl?: string;
  level: string;
  resourceCost: string;
  usageRemaining: string;
  totalUsage: string;
  replenishTrigger?: CharacterReplenishTrigger;
  replenishAmount?: string;
  magicSchool: string;
  color: string;
  macros: CharacterDiceMacro[];
  actions?: CharacterAction[];
  localVariables?: CharacterLocalVariable[];
  hidden?: boolean;
  folderId?: string | null;
}

export interface CharacterGeneralItem {
  magicLevel?:number;
  magical?:boolean;
  magazine?:{capacity:number;loaded:Record<string,number>};
  deathSave?: import('../lib/deathSave').DeathRule;
  id: string;
  name: string;
  description: string;
  homebrewImageUrl?: string;
  homebrewImageThumbUrl?: string;
  quantity: number;
  status: string;
  rarity?: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical' | 'unique';
  equipped?: boolean;
  macros: CharacterDiceMacro[];
  effects?: StatusEffect[];
  actions?: CharacterAction[];
  localVariables?: CharacterLocalVariable[];
  scripts?: CharacterScript[];
  hidden?: boolean;
}

export interface CharacterInventoryItem {
  onConsume?: 'wakeAndRest' | 'satiety';
  hourlyProduction?: { resourceId: string; amount: number; elapsedMinutes?: number };
  slot?:string;
  equippable?:boolean;
  requiresEquipped?:boolean;
  consumable?:boolean;
  bound?:boolean;
  favorite?:boolean;
  itemTags?:string[];
  accountKind?:'account'|'investment';
  injection?:{kind:'heal'|'healPercent'|'status';amount:number};
  liquidId?:string;
  groupActions?:boolean;
  scope?:boolean;
  loveHurts?:{bound:boolean;whip:boolean;charges:number};
  grantedTraits?: string[];
  magicLevel?:number;
  magical?:boolean;
  magazine?:{capacity:number;loaded:Record<string,number>};
  deathSave?: import('../lib/deathSave').DeathRule;
  battleStart?: import('../lib/battleStart').StartQuestion[];
  id: string;
  name: string;
  description: string;
  homebrewImageUrl?: string;
  homebrewImageThumbUrl?: string;
  quantity: number;
  status: string;
  rarity?: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical' | 'unique';
  equipped?: boolean;
  macros: CharacterDiceMacro[];
  effects?: StatusEffect[];
  actions?: CharacterAction[];
  localVariables?: CharacterLocalVariable[];
  scripts?: CharacterScript[];
  hidden?: boolean;
  folderId?: string | null;
}

export interface StatusEffect {
  operation?:'add'|'subtract'|'multiply'|'set'|'minimum'|'maximum';
  requiredTag?:string;
  id?: string;
  effectType?: 'attribute' | 'status' | 'bar-update' | 'item-update';
  targetId: string;
  value: string;
  canOverflow?: boolean;
  itemUpdateArrayMode?: boolean;
  itemUpdateIds?: string[];
  active?: boolean;
  useTargetPicker?: boolean;
  targetLabel?: string;
  statusName?: string;
  statusEntry?: Partial<CharacterStatus>;
  statusFolderId?: string | null;
  barUpdateDescription?: string;
}

export type CharacterScriptConditionOperator = 'lte' | 'lt' | 'gte' | 'gt' | 'eq' | 'neq' | 'between' | 'outside';
export type CharacterScriptTrigger = 'short-rest' | 'long-rest' | 'round-end' | 'battle-end';

export interface CharacterScriptStatusEntry {
  id: string;
  name: string;
  entry: Partial<CharacterStatus>;
  statusFolderId?: string | null;
  onFalse: 'remove' | 'keep';
  appliedStatusInstanceIds?: string[];
}

export interface CharacterScriptBarUpdateEntry {
  id: string;
  targetId: string;
  value: string;
  canOverflow?: boolean;
  lastMatched?: boolean;
  lastTriggeredNonce?: number;
}

export interface CharacterScriptPlaceholder {
  id: string;
  kind: 'value' | 'bar' | 'status-folder';
  label: string;
}

export interface CharacterScriptCondition {
  id: string;
  leftId: string;
  operator: CharacterScriptConditionOperator;
  compareValue?: string;
  minValue?: string;
  maxValue?: string;
  statusEntries?: CharacterScriptStatusEntry[];
  barUpdates?: CharacterScriptBarUpdateEntry[];
  /** Legacy field kept so older saved scripts do not crash. */
  statusIds: string[];
  /** Legacy field kept so older saved scripts do not crash. */
  onFalse: 'remove' | 'keep';
  /** Legacy field kept so older saved scripts do not crash. */
  appliedStatusInstanceIds?: string[];
}

export interface CharacterScript {
  id: string;
  name: string;
  watchIds: string[];
  triggerIds?: CharacterScriptTrigger[];
  conditions: CharacterScriptCondition[];
  importedValueLabels?: Record<string, string>;
  placeholders?: CharacterScriptPlaceholder[];
  localVariables?: CharacterLocalVariable[];
  active?: boolean;
  color?: string;
  hidden?: boolean;
  folderId?: string | null;
  linkedScriptSourceType?: 'general-item' | 'inventory-item' | 'status';
  linkedScriptSourceId?: string;
  linkedScriptSourceScriptId?: string;
}

export type CharacterStatusDurationType = 'custom' | 'round' | 'battle' | 'short-rest' | 'long-rest' | 'minute';
export type CharacterStatusDurationEndBehavior = 'delete' | 'deactivate';

/** Permanent rules live outside expiring, dispellable combat statuses. */
export interface CharacterFeature extends Pick<CharacterStatus,'id'|'name'|'description'|'effects'|'actions'|'localVariables'|'hidden'|'active'> {
  group:string;
  kind?:'Passive'|'Active'|'Triggered'|'Hybrid'|'Reaction';
  color?:string;
  icon?:string;
  favorite?:boolean;
  sourceLabel?:string;
  rank?:number;
  dmPrompt?:string;
  lowest?:string[];
  discount?:number;
  retryType?:'magic'|'powder';
  condition?:{tag?:string;level?:number;item?:string;bar?:string;atMost?:number};
  triggers?:import('../lib/talents').TalentTrigger[];
  progress?:Record<string,{count:number;cooldown:number}>;
  templateId?:string;
  templateBase?:CharacterFeature;
  unavailable?:string;
  enabled?:boolean;
  grantedTraits?:string[];
  rule?:string;
  experimentRetry?:boolean;
  rewards?:{start?:string;end?:string};
}
export type WorldDate={day:string;month:string;year:string};
export interface CharacterStatus {
  customColor?: boolean;
  categoryOverride?: boolean;
  appliedBy?: {actor?:string; action:string; round?:number};
  // Snapshot eligibility on application, including for battle-only copies.
  removal?: {dispel?:boolean;cleanse?:boolean;minDispel?:number;death?:boolean;battle?:boolean};
  ruleId?:string;
  contestWins?:number;contestLosses?:number;attackPenalty?:number;pool?:number;
  sustained?:boolean;
  sustain?:{target:string;stamp:number;effect:string;ap:number};
  extraTurn?:{target:string;stamp:number;effect:string;type:'combat'|'movement'|'reaction'};
  resumeAfter?:string;
  extraReactionBase?:number;
  tags?:string[];
  disabledBy?:string[];
  targetRolls?:{tag:string;mode:'normal'|'adv'|'disadv';bonus:number}[];
  sourceRow?:string;
  sourceStamp?:number;
  linkedRows?:string[];
  battleId?:string;
  spellLevel?:number;
  pending?:string;
  armedBonus?:number;
  armedMode?:'adv'|'disadv';
  mixtureParts?:number[];
  mixtureReady?:boolean;
  damageType?:string;
  chargeBonus?:number;
  mental?:'adv'|'disadv'|'plus'|'minus';
  nextAttackSpeech?:boolean;
  storedDamage?:number;
  movementDamage?:number;
  turnDamage?:number;
  forceHeavy?:boolean;
  armorSuppressedUntilTurn?:boolean;
  deathSave?: import('../lib/deathSave').DeathRule;
  rollModifier?: number;
  rollModifierKey?: string;
  id: string;
  name: string;
  duration: string;
  durationType?: CharacterStatusDurationType;
  durationEndBehavior?: CharacterStatusDurationEndBehavior;
  maxDuration?: string;
  replenishTrigger?: CharacterReplenishTrigger;
  replenishAmount?: string;
  description: string;
  effects: StatusEffect[];
  actions?: CharacterAction[];
  localVariables?: CharacterLocalVariable[];
  scripts?: CharacterScript[];
  active?: boolean;
  color?: string;
  hidden?: boolean;
  folderId?: string | null;
  scriptSourceConditionId?: string;
  scriptSourceTemplateStatusId?: string;
  linkedStatusSourceType?: 'general-item' | 'inventory-item' | 'spell' | 'status';
  restraintMinutes?:number;
  disabledItemId?:string;
  linkedStatusSourceId?: string;
  linkedStatusSourceEffectId?: string;
}

export const CHARACTER_CATEGORIES = { player: 'Player Characters', npc: 'NPC', monster: 'Monster' } as const;
export type CharacterCategory = keyof typeof CHARACTER_CATEGORIES;

export interface CharacterData {
  economy?:{gold:number;accounts?:{id:string;name:string;kind:'account'|'investment';amount:number}[]};
  systemId?: string;
  core?: import('../lib/characterSystems').CoreProfile;
  favoriteActions?: string[];
  playLayouts?:{combat?:string[];peace?:string[]};
  combos?: import('../lib/actionCombos').ActionCombo[];
  inCombat?: boolean;
  battleResources?: import('../lib/battleStart').BattleResources;
  rerolls?: number;
  updatedAt?: number;
  sprites?: import('./sprites').CharacterSprites;
  id: string;
  name: string;
  race: string;
  className: string;
  category?: CharacterCategory;
  level?: number;
  age?: string;
  bodyAge?: string;
  mentalAge?: string;
  spiritualAge?: string;
  lifeDates?: {birth:WorldDate;death:WorldDate;alive:boolean};
  alignment?: string;
  visibility?: 'private' | 'public';
  sendToSpreadsheet?: boolean;
  userId?: string | null;
  ownerEmail?: string;
  ownerTransferredAt?: number;
  controlUserIds?: string[];
  viewUserIds?: string[];
  bio?: string;
  backstory?: string;
  notes?: string;
  portraitUrl?: string;
  /** Relative GLB or FBX path within public/models; empty string clears the selection. */
  model3dPath?: string;
  gallery?: CharacterGalleryImage[];
  /** Global gallery Character tag used to collect this character's images. */
  galleryCharacterTag?: string;
  /** Images matching any selected Character tag are included in this gallery. */
  galleryCharacterTags?: string[];
  galleryTagCategories?: Record<string, CharacterGalleryTagCategory>;
  createdAt?: number;
  tags?: string[];
  displayStats?: CharacterDisplayStat[];
  displaySlotStates?: Record<string, 'unlocked' | 'locked' | 'blocked'>;
  overviewSettings?: CharacterOverviewSettings;
  attributeSectionModes?: CharacterAttributeSectionModes;
  attributeSectionColumns?: CharacterAttributeSectionColumns;
  mainAttributes?: CustomAttribute[];
  secondaryAttributes?: CustomAttribute[];
  skills?: SkillAttribute[];
  otherAttributes?: CustomAttribute[];
  resistances?: CustomAttribute[];
  bars?: CharacterBar[];
  diceMacros?: CharacterDiceMacro[];
  diceMacroFolders?: CharacterEntryFolder[];
  collapsedDiceMacroFolderIds?: string[];
  scripts?: CharacterScript[];
  scriptFolders?: CharacterEntryFolder[];
  collapsedScriptFolderIds?: string[];
  features?: CharacterFeature[];
  talentState?:import('../lib/talents').TalentState;
  statuses?: CharacterStatus[];
  statusFolders?: CharacterEntryFolder[];
  collapsedStatusFolderIds?: string[];
  generalItems?: CharacterGeneralItem[];
  inventory?: CharacterInventoryItem[];
  inventoryFolders?: CharacterEntryFolder[];
  collapsedInventoryFolderIds?: string[];
  collapsedSheetQuickRoll?: boolean;
  spells?: CharacterSpell[];
  spellFolders?: CharacterEntryFolder[];
  collapsedSpellFolderIds?: string[];
  modifierFormula?: string;
}

export interface FavoriteRecord {
  userId: string;
  characterId: string;
  /** Firestore doc id is `${userId}_${characterId}` */
}

export type CampaignRole = 'dm' | 'player';

export interface CampaignMember {
  uid: string;
  email?: string;
  displayName?: string;
  role: CampaignRole;
  joinedAt: number;
}

export interface CampaignData {
  id: string;
  name: string;
  createdBy: string;
  inviteCode: string;
  joinInviteCode?: string;
  dmUserIds: string[];
  playerUserIds: string[];
  members: CampaignMember[];
  createdAt: number;
  updatedAt: number;
}

export interface PartyData {
  id: string;
  campaignId: string;
  name: string;
  createdBy: string;
  visibility: 'private' | 'public';
  characterIds: string[];
  generalItems?: CharacterGeneralItem[];
  inventory?: CharacterInventoryItem[];
  inventoryFolders?: CharacterEntryFolder[];
  spells?: CharacterSpell[];
  spellFolders?: CharacterEntryFolder[];
  statuses?: CharacterStatus[];
  statusFolders?: CharacterEntryFolder[];
  createdAt: number;
  updatedAt: number;
}
