import {runTalents} from './talents';
import {systemFor} from './characterSystems';
import {policyFor} from './statusCatalog';
import {personalTurn,runStatusEvent,announceExpiry,expiredStatuses,type StatusNotice} from './statusEvents';
import {recover} from './exhaustion';
import {hasCore,resetDay,rewardStock,endEngineerBattle} from './engineer';
import {expireNotes,movementPenalty,tagged} from './combatRules';
import { endBattleBars } from './battleStart';
import { expireFollowUps } from './actionCombos';
import {
  CharacterAction,
  CharacterBar,
  CharacterData,
  CharacterInventoryItem,
  CharacterLocalVariable,
  CharacterReplenishTrigger,
  CharacterScript,
  CharacterScriptBarUpdateEntry,
  CharacterScriptCondition,
  CharacterScriptStatusEntry,
  CharacterScriptTrigger,
  CharacterSpell,
  CharacterStatus,
  CharacterStatusDurationType,
} from '../types/character';
import {
  buildCharacterFormulaContext,
  buildLocalVariableContext,
  evalCharacterFormula,
  getCharacterBarMode,
  normalizeCharacterLocalVariables,
} from './characterContext';

export type CharacterTimeAction = 'short-rest' | 'long-rest' | 'skip-minute' | 'end-battle' | 'end-turn';

export interface CharacterTimeProgressionOptions {
  minutes?: number;
  announce?:(message:StatusNotice)=>void;
  trackerTurn?:boolean;
  legacyTurnBarIds?: readonly string[];
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const parseAmount = (value?: string): number => {
  const parsed = Number.parseFloat(value || '0');
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatAmount = (amount: number): string => (
  Number.isInteger(amount) ? `${amount}` : `${Math.round(amount * 100) / 100}`
);

const replenishValue = (currentValue: string | undefined, maxValue: string | undefined, amountValue: string | undefined): string => {
  const current = parseAmount(currentValue);
  const max = parseAmount(maxValue);
  const amount = parseAmount(amountValue);
  if (amount <= 0) return currentValue || '';

  const next = max > 0 ? Math.min(current + amount, max) : current + amount;
  return formatAmount(next);
};

const getStatusDurationType = (status: Partial<CharacterStatus>): CharacterStatusDurationType => (
  status.durationType || 'custom'
);

const getStatusDurationEndBehavior = (status: Partial<CharacterStatus>) => (
  status.durationEndBehavior || 'delete'
);

import {sinSleep} from './sinomorph';
import {focusExpires} from './polymorph';

const applyStatusTimePassage = (
  statuses: CharacterStatus[] | undefined,
  changes: Partial<Record<CharacterStatusDurationType, number | 'deactivate'>>,
  clock?:CharacterData,
): CharacterStatus[] => (
  (statuses || [])
    .map((status) => {
      const durationType = getStatusDurationType(status);
      const change = changes[durationType];
      if(clock&&durationType==='round'){
        const when=policyFor(status,systemFor(clock)?.statusRules).p.countdown;
        if(when&&when!=='turn-end')return status;
      }
      if (!change || durationType === 'custom') return status;

      if (change === 'deactivate') {
        return { ...status, active: false };
      }

      const nextAmount = parseAmount(status.duration) - change;
      if (nextAmount <= 0) {
        return getStatusDurationEndBehavior(status) === 'deactivate'
          ? { ...status, duration: '0', active: false }
          : null;
      }

      return {
        ...status,
        duration: formatAmount(nextAmount),
      };
    })
    .filter((status): status is CharacterStatus => Boolean(status))
);

const replenishActions = (actions: CharacterAction[] | undefined, triggers: CharacterReplenishTrigger[]): CharacterAction[] => (
  (actions || []).map(action => (
    action.replenishTrigger && triggers.includes(action.replenishTrigger)
      ? { ...action, usageRemaining: replenishValue(action.usageRemaining, action.maxUsage, action.replenishAmount) }
      : action
  ))
);

const replenishLocalVariables = (
  variables: CharacterLocalVariable[] | undefined,
  triggers: CharacterReplenishTrigger[],
): CharacterLocalVariable[] => (
  normalizeCharacterLocalVariables(variables).map((variable) => {
    if (variable.kind !== 'resource' || !variable.replenishTrigger || !triggers.includes(variable.replenishTrigger)) {
      return variable;
    }

    const amount = parseAmount(variable.replenishAmount);
    const current = parseAmount(variable.value);
    const nextValue = variable.replenishMode === 'set'
      ? amount
      : (() => {
        const gained = current + amount;
        const max = parseAmount(variable.maxValue);
        return max > 0 ? Math.min(gained, max) : gained;
      })();

    return {
      ...variable,
      value: formatAmount(nextValue),
    };
  })
);

const replenishSpellUsage = (spell: CharacterSpell, triggers: CharacterReplenishTrigger[]): CharacterSpell => (
  spell.replenishTrigger && triggers.includes(spell.replenishTrigger)
    ? { ...spell, usageRemaining: replenishValue(spell.usageRemaining, spell.totalUsage, spell.replenishAmount) }
    : spell
);

const applyReplenish = (character: CharacterData, triggers: CharacterReplenishTrigger[]): CharacterData => ({
  ...character,
  ...(character.features?{features:character.features.map(item=>({...item,
    actions:replenishActions(item.actions,triggers),
    localVariables:replenishLocalVariables(item.localVariables,triggers),
  }))}:{}),
  generalItems: (character.generalItems || []).map(item => ({
    ...item,
    actions: replenishActions(item.actions, triggers),
    localVariables: replenishLocalVariables(item.localVariables, triggers),
  })),
  inventory: (character.inventory || []).map(item => ({
    ...item,
    actions: replenishActions(item.actions, triggers),
    localVariables: replenishLocalVariables(item.localVariables, triggers),
  })),
  spells: (character.spells || []).map(spell => ({
    ...replenishSpellUsage(spell, triggers),
    actions: replenishActions(spell.actions, triggers),
    localVariables: replenishLocalVariables(spell.localVariables, triggers),
  })),
  statuses: (character.statuses || []).map(status => ({
    ...status,
    duration: status.replenishTrigger && triggers.includes(status.replenishTrigger)
      ? replenishValue(status.duration, status.maxDuration, status.replenishAmount)
      : status.duration,
    active: status.replenishTrigger && triggers.includes(status.replenishTrigger) && parseAmount(status.replenishAmount) > 0
      ? true
      : status.active,
    actions: replenishActions(status.actions, triggers),
    localVariables: replenishLocalVariables(status.localVariables, triggers),
  })),
});

const resetResourceBars = (character: CharacterData, trigger: NonNullable<CharacterBar['resetTrigger']>, legacyTurnBarIds: readonly string[]): CharacterData => {
  const context = buildCharacterFormulaContext(character);
  return {
    ...character,
    bars: (character.bars || []).map((bar) => {
      const resource = getCharacterBarMode(bar) === 'resource';
      const legacyTurnReset = !resource && trigger === 'turn-end' && legacyTurnBarIds.includes(bar.id);
      if (!legacyTurnReset && (!resource || bar.resetTrigger !== trigger)) return bar;
      const formula = legacyTurnReset ? bar.maxValue : bar.resetValue;
      const resetValue = bar.id==='bar_map'&&movementPenalty(character.statuses)?context[bar.id+(legacyTurnReset?'_max_free':'_reset_free')]??context[bar.id+(legacyTurnReset?'_max':'_reset')]??evalCharacterFormula(formula||'0',context):evalCharacterFormula(formula || '0', context);
      return {
        ...bar,
        currentValue: `${Math.round(resetValue * 100) / 100}`,
      };
    }),
  };
};

const buildScriptAppliedStatus = (
  template: Partial<CharacterStatus>,
  conditionId: string,
  scriptStatusEntryId: string,
  folderId: string | null,
): CharacterStatus => ({
  id: `st_${uid()}`,
  name: template.name || 'Script Status',
  tags:template.tags,spellLevel:template.spellLevel,disabledBy:template.disabledBy,
  duration: template.duration || 'Script',
  durationType: template.durationType || 'custom',
  durationEndBehavior: template.durationEndBehavior || 'delete',
  maxDuration: template.maxDuration || '',
  replenishTrigger: template.replenishTrigger || 'custom',
  replenishAmount: template.replenishAmount || '',
  description: template.description || '',
  effects: (template.effects || []).map(effect => ({ ...effect })),
  actions: (template.actions || []).map(action => ({
    ...action,
    macros: (action.macros || []).map(macro => ({ ...macro })),
    effects: (action.effects || []).map(effect => ({ ...effect })),
  })),
  localVariables: (template.localVariables || []).map(variable => ({ ...variable })),
  scripts: (template.scripts || []).map(script => ({ ...script })),
  active: true,
  color: template.color,customColor:template.customColor,
  hidden: template.hidden ?? false,
  folderId,
  scriptSourceConditionId: conditionId,
  scriptSourceTemplateStatusId: scriptStatusEntryId,
});

const getScriptValue = (
  valueId: string,
  context: Record<string, number>,
  localContext: Record<string, number> = {},
): number => {
  if (valueId.startsWith('@@')) return localContext[valueId.slice(2)] ?? 0;
  return context[valueId] ?? 0;
};

const evaluateScriptCondition = (
  condition: CharacterScriptCondition,
  context: Record<string, number>,
  localContext: Record<string, number> = {},
): boolean => {
  const left = getScriptValue(condition.leftId, context, localContext);
  const value = evalCharacterFormula(condition.compareValue || '0', context, localContext);
  const min = evalCharacterFormula(condition.minValue || '0', context, localContext);
  const max = evalCharacterFormula(condition.maxValue || '0', context, localContext);

  switch (condition.operator) {
    case 'lt':
      return left < value;
    case 'lte':
      return left <= value;
    case 'gt':
      return left > value;
    case 'gte':
      return left >= value;
    case 'eq':
      return left === value;
    case 'neq':
      return left !== value;
    case 'between':
      return left >= Math.min(min, max) && left <= Math.max(min, max);
    case 'outside':
      return left < Math.min(min, max) || left > Math.max(min, max);
    default:
      return false;
  }
};

const getScriptRuntimeLocalVariables = (
  script: CharacterScript,
  character: CharacterData,
): CharacterLocalVariable[] | undefined => {
  if (!script.linkedScriptSourceType || !script.linkedScriptSourceId) return script.localVariables;
  if (script.linkedScriptSourceType === 'general-item') {
    return (character.generalItems || []).find(item => item.id === script.linkedScriptSourceId)?.localVariables || script.localVariables;
  }
  if (script.linkedScriptSourceType === 'inventory-item') {
    return (character.inventory || []).find(item => item.id === script.linkedScriptSourceId)?.localVariables || script.localVariables;
  }
  return (character.statuses || []).find(status => status.id === script.linkedScriptSourceId)?.localVariables || script.localVariables;
};

const applyScriptTrigger = (
  character: CharacterData,
  trigger: CharacterScriptTrigger,
): CharacterData => {
  const context = buildCharacterFormulaContext(character);
  const triggerNonce = Date.now() + Math.random();
  let nextStatuses = [...(character.statuses || [])];
  const pendingBarUpdates: Array<{ entry: CharacterScriptBarUpdateEntry; localContext: Record<string, number> }> = [];
  let scriptsChanged = false;

  const processScript = (script: CharacterScript): CharacterScript => {
    if ((script.active ?? true) === false) return script;
    const localVariables = getScriptRuntimeLocalVariables(script, character);
    const localContext = buildLocalVariableContext(localVariables, context);
    const scriptTriggerMatched = (script.triggerIds || []).includes(trigger);
    let changed = false;

    const updatedConditions = (script.conditions || []).map((condition) => {
      if (!condition.leftId) return condition;

      const isMatched = evaluateScriptCondition(condition, context, localContext);
      const legacyStatusEntries = (condition.statusIds || [])
        .flatMap<CharacterScriptStatusEntry>((statusId) => {
          const template = nextStatuses.find(status => status.id === statusId && !status.scriptSourceConditionId);
          if (!template) return [];
          return {
            id: statusId,
            name: template.name || statusId,
            entry: template,
            statusFolderId: template.folderId ?? null,
            onFalse: condition.onFalse || 'remove',
            appliedStatusInstanceIds: condition.appliedStatusInstanceIds || [],
          };
        });
      const statusEntries = condition.statusEntries?.length ? condition.statusEntries : legacyStatusEntries;
      const normalizedEntries = statusEntries.map(entry => ({
        ...entry,
        appliedStatusInstanceIds: (entry.appliedStatusInstanceIds || []).filter(statusId => (
          nextStatuses.some(status => status.id === statusId)
        )),
      }));
      const normalizedBarUpdates = (condition.barUpdates || []).map(entry => ({
        ...entry,
        canOverflow: entry.canOverflow ?? false,
        lastMatched: entry.lastMatched ?? false,
        lastTriggeredNonce: entry.lastTriggeredNonce,
      }));
      let entryChanged = JSON.stringify(normalizedEntries) !== JSON.stringify(condition.statusEntries || []);
      let barUpdatesChanged = JSON.stringify(normalizedBarUpdates) !== JSON.stringify(condition.barUpdates || []);

      if (isMatched) {
        const nextStatusEntries = normalizedEntries.map((entry) => {
          const alreadyApplied = nextStatuses.some(status => (
            status.scriptSourceConditionId === condition.id && status.scriptSourceTemplateStatusId === entry.id
          ));
          if (alreadyApplied) return entry;

          const createdStatus = buildScriptAppliedStatus(entry.entry, condition.id, entry.id, entry.statusFolderId ?? null);
          nextStatuses = [...nextStatuses, createdStatus];
          entryChanged = true;
          return {
            ...entry,
            appliedStatusInstanceIds: [...(entry.appliedStatusInstanceIds || []), createdStatus.id],
          };
        });

        const nextBarUpdates = normalizedBarUpdates.map((entry) => {
          const shouldApplyForValueMatch = !entry.lastMatched;
          const shouldApplyForTrigger = Boolean(
            scriptTriggerMatched && entry.lastTriggeredNonce !== triggerNonce
          );

          if ((shouldApplyForValueMatch || shouldApplyForTrigger) && entry.targetId) {
            pendingBarUpdates.push({ entry, localContext });
          }

          const nextEntry = {
            ...entry,
            lastMatched: true,
            lastTriggeredNonce: shouldApplyForTrigger ? triggerNonce : entry.lastTriggeredNonce,
          };
          if (JSON.stringify(nextEntry) !== JSON.stringify(entry)) {
            barUpdatesChanged = true;
          }
          return nextEntry;
        });

        if (entryChanged || barUpdatesChanged || condition.statusIds?.length || condition.appliedStatusInstanceIds?.length) {
          changed = true;
          return {
            ...condition,
            statusEntries: nextStatusEntries,
            barUpdates: nextBarUpdates,
            statusIds: [],
            appliedStatusInstanceIds: [],
          };
        }
        return condition;
      }

      const removeIds = new Set(
        normalizedEntries
          .filter(entry => entry.onFalse === 'remove')
          .flatMap(entry => entry.appliedStatusInstanceIds || [])
      );
      if (removeIds.size > 0) {
        nextStatuses = nextStatuses.filter(status => !removeIds.has(status.id));
      }

      const nextStatusEntries = normalizedEntries.map(entry => (
        entry.onFalse === 'remove'
          ? { ...entry, appliedStatusInstanceIds: [] }
          : entry
      ));
      const nextBarUpdates = normalizedBarUpdates.map(entry => (
        entry.lastMatched ? { ...entry, lastMatched: false } : entry
      ));

      if (
        removeIds.size > 0
        || entryChanged
        || JSON.stringify(nextBarUpdates) !== JSON.stringify(condition.barUpdates || [])
        || condition.statusIds?.length
        || condition.appliedStatusInstanceIds?.length
        || JSON.stringify(nextStatusEntries) !== JSON.stringify(condition.statusEntries || [])
      ) {
        changed = true;
        return {
          ...condition,
          statusEntries: nextStatusEntries,
          barUpdates: nextBarUpdates,
          statusIds: [],
          appliedStatusInstanceIds: [],
        };
      }

      return condition;
    });

    if (!changed) return script;
    scriptsChanged = true;
    return { ...script, conditions: updatedConditions };
  };

  const nextScripts = (character.scripts || []).map(processScript);
  let nextCharacter: CharacterData = {
    ...character,
    statuses: nextStatuses,
    scripts: scriptsChanged ? nextScripts : character.scripts,
  };

  if (pendingBarUpdates.length > 0) {
    nextCharacter = {
      ...nextCharacter,
      bars: (nextCharacter.bars || []).map((bar) => {
        const updates = pendingBarUpdates.filter(({ entry }) => entry.targetId === bar.id);
        if (updates.length === 0) return bar;

        const current = evalCharacterFormula(bar.currentValue || '0', context);
        const delta = updates.reduce((sum, { entry, localContext }) => (
          sum + evalCharacterFormula(entry.value || '0', context, localContext)
        ), 0);
        const max = getCharacterBarMode(bar) === 'resource' ? 0 : evalCharacterFormula(bar.maxValue || '0', context);
        const unclampedNext = current + delta;
        const canOverflow = updates.some(({ entry }) => entry.canOverflow ?? false);
        const nextCurrent = getCharacterBarMode(bar) === 'resource' || canOverflow || !Number.isFinite(max) || max <= 0
          ? unclampedNext
          : Math.min(unclampedNext, max);
        return {
          ...bar,
          currentValue: `${Math.round(nextCurrent * 100) / 100}`,
        };
      }),
    };
  }


  return nextCharacter;
};

// Both the sheet and the tracker advance game time, including fractional turns.
export function produceHourly(items: CharacterInventoryItem[], minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0 || !items.some(i => i.hourlyProduction)) return items;
  return items.map(item => {
    const production = item.hourlyProduction;
    if (!production || item.quantity <= 0 || !(production.amount > 0)) return item;
    const stock = item.localVariables?.find(v => v.kind === 'resource' && v.id === production.resourceId);
    if (!stock || !Number.isFinite(Number(stock.value))) return item;
    const total = Math.round(((production.elapsedMinutes || 0) + minutes) * 1e6) / 1e6;
    const hours = Math.floor(total / 60);
    const value = Number(stock.value) + hours * production.amount * item.quantity;
    if (!Number.isFinite(value)) return item;
    return {
      ...item, hourlyProduction: { ...production, elapsedMinutes: total % 60 },
      localVariables: item.localVariables!.map(v => v === stock ? { ...v, value: String(value) } : v),
    };
  });
}

export const applyCharacterTimeProgression = (
  character: CharacterData,
  action: CharacterTimeAction,
  options: CharacterTimeProgressionOptions = {},
): CharacterData => {
  if(action==='end-turn'&&!options.trackerTurn)character=personalTurn(character,options);
  if(action==='short-rest'||action==='long-rest')character=runStatusEvent(character,action,options);
  let nextCharacter = character;
  if (character.inventory && (action !== 'skip-minute' || (options.minutes ?? 1) > 0)) {
    nextCharacter = { ...character, inventory: expireFollowUps(character.inventory) };
  }
  let replenishTriggers: CharacterReplenishTrigger[] = [];
  let resetTrigger: NonNullable<CharacterBar['resetTrigger']> | null = null;
  let scriptTrigger: CharacterScriptTrigger | null = null;

  if (action === 'short-rest') {
    nextCharacter = {
      ...nextCharacter,
      statuses: applyStatusTimePassage(nextCharacter.statuses, {
        'short-rest': 1,
        minute: 60,
        round: 'deactivate',
      }),
    };
    replenishTriggers = ['short-rest'];
    resetTrigger = 'short-rest';
    scriptTrigger = 'short-rest';
  }

  if (action === 'long-rest') {
    nextCharacter = {
      ...nextCharacter,
      inventory:resetDay(nextCharacter.inventory||[]),spells:resetDay(nextCharacter.spells||[]),
      statuses: applyStatusTimePassage(nextCharacter.statuses, {
        'short-rest': 2,
        'long-rest': 1,
        minute: options.minutes ?? 480,
        round: 'deactivate',
      }),
    };
    replenishTriggers = ['short-rest', 'long-rest'];
    resetTrigger = 'long-rest';
    scriptTrigger = 'long-rest';
  }

  if (action === 'end-turn') {
    nextCharacter = {
      ...nextCharacter,
      statuses: applyStatusTimePassage(nextCharacter.statuses, {
        round: 1,
        minute: 0.2,
      },character),
    };
    replenishTriggers = ['round'];
    resetTrigger = 'turn-end';
    scriptTrigger = 'round-end';
  }

  if (action === 'end-battle') {
    nextCharacter = {
      ...nextCharacter,
      inCombat: false,
      inventory:nextCharacter.inCombat?rewardStock(nextCharacter.inventory||[],nextCharacter.features,'end'):nextCharacter.inventory,
      bars: endBattleBars(nextCharacter.bars || [], nextCharacter.battleResources),
      battleResources: undefined,
      statuses: applyStatusTimePassage(endEngineerBattle(nextCharacter.statuses||[]), {
        battle: 1,
      }).filter(s=>!s.removal?.battle&&!s.tags?.some(tag=>['Overlook','Tempting Ray','Ray Pull'].includes(tag))),
    };
    if(character.inCombat)nextCharacter=runTalents(nextCharacter,'battle-end',options);
    replenishTriggers = ['battle'];
    resetTrigger = 'battle-end';
    scriptTrigger = 'battle-end';
  }

  if (action === 'skip-minute') {
    nextCharacter = {
      ...nextCharacter,
      statuses: applyStatusTimePassage(nextCharacter.statuses, {
        minute: options.minutes ?? 1,
        round: 'deactivate',
      }),
    };
  }

  nextCharacter=announceExpiry(nextCharacter,expiredStatuses(character.statuses,nextCharacter.statuses),options);
  if(['long-rest','short-rest','skip-minute','end-turn'].includes(action)){
    const minutes=action==='end-turn'?0.2:action==='short-rest'?60:options.minutes??(action==='skip-minute'?1:480);
    if(nextCharacter.bars)nextCharacter.bars=focusExpires(nextCharacter.bars,character.statuses||[],minutes);
    if(nextCharacter.inventory)nextCharacter.inventory=produceHourly(nextCharacter.inventory,minutes);
  }
  if(action==='end-turn'||action==='skip-minute'){
    const expired=(character.statuses||[]).filter(s=>tagged(s,'Speed Potion')
      && !nextCharacter.statuses?.some(next=>next.id===s.id&&next.active!==false));
    if(expired.length)nextCharacter.bars=nextCharacter.bars?.map(b=>
      b.id==='bar_exhaustion'&&Number.isFinite(Number(b.currentValue))
        ? {...b,currentValue:String(Math.min(Number(b.maxValue)||4,Number(b.currentValue)+expired.length)),recoveryRests:0}:b);
  }
  if (replenishTriggers.length > 0) {
    nextCharacter = applyReplenish(nextCharacter, replenishTriggers);
  }
  if (resetTrigger) {
    nextCharacter = resetResourceBars(nextCharacter, resetTrigger, options.legacyTurnBarIds || []);
  }
  if (scriptTrigger) {
    nextCharacter = applyScriptTrigger(nextCharacter, scriptTrigger);
  }

  if(character.core&&nextCharacter.bars&&(action==='long-rest'||action==='short-rest')){
    nextCharacter={...nextCharacter,bars:recover(nextCharacter.bars,action)};
  }
  if(action==='long-rest'&&(options.minutes??480)>=360){
    const sleep=sinSleep(character);
    if(sleep!==character)nextCharacter.bars=nextCharacter.bars?.map(b=>b.id==='bar_mutagen'?sleep.bars!.find(x=>x.id===b.id)!:b);
  }
  if(action==='long-rest'&&hasCore(character)){
    const sprint=character.statuses?.some(s=>s.active!==false&&s.tags?.includes('Sandevistan'));
    nextCharacter.bars=nextCharacter.bars?.map(b=>b.id==='bar_pressure'?{...b,currentValue:'20'}:
      b.id==='bar_map'&&sprint?{...b,currentValue:String(Math.max(0,Number(b.currentValue)-5))}:b);
  }
  if(action==='short-rest'&&nextCharacter.statuses?.some(s=>s.active!==false&&s.tags?.includes('Sandevistan')))
    nextCharacter.bars=nextCharacter.bars?.map(b=>b.id==='bar_pressure'&&Number(b.currentValue)<10?{...b,currentValue:'10'}:b);
  if((action==='end-turn'||action==='end-battle')&&nextCharacter.spells)nextCharacter.spells=expireNotes(nextCharacter.spells,action==='end-battle');
  return nextCharacter;
};
