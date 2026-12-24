import {operate} from './talents';
import {bloodState,collapsed} from './personalRules';
import {withRules, type CharacterSystem} from './characterSystems';
import {fatigue,fatigueLimits} from './exhaustion';
import {ringValues} from './polymorph';
import {suppressed,oxygenContext,movementContext} from './combatRules';
import {applyArmorSuppression} from './battleStart';
import {gearDisabled} from './combatRules';
import { immune } from './resistance';
import {
  CharacterBar,
  CharacterData,
  CharacterGeneralItem,
  CharacterLocalVariable,
  CustomAttribute,
  SkillAttribute,
} from '../types/character';

type AttributeCalculationType = NonNullable<CustomAttribute['calculationType']>;

const DEFAULT_ATTRIBUTE_CALCULATION_TYPE: AttributeCalculationType = 'sum';

export const getCharacterBarMode = (bar: Partial<CharacterBar>): NonNullable<CharacterBar['mode']> => bar.mode || 'default';

const formatSyncAttributeOutput = (attr: CustomAttribute | SkillAttribute, value: number): string => {
  const option = (attr.valueOptions || []).find(item => Number(item.value) === value);
  return option?.label || String(value);
};

const splitFormulaArgs = (argsString: string): string[] => {
  const args: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < argsString.length; i += 1) {
    const char = argsString[i];
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      args.push(argsString.slice(start, i).trim());
      start = i + 1;
    }
  }

  args.push(argsString.slice(start).trim());
  return args;
};

const findFormulaFunctionCall = (expr: string, functionNames: string[]) => {
  const lower = expr.toLowerCase();

  for (let i = 0; i < expr.length; i += 1) {
    for (const functionName of functionNames) {
      const nameLength = functionName.length;
      if (lower.slice(i, i + nameLength) !== functionName) continue;
      const before = i > 0 ? expr[i - 1] : '';
      const after = expr[i + nameLength] || '';
      if (/[a-zA-Z0-9_]/.test(before) || after !== '(') continue;

      let depth = 0;
      for (let j = i + nameLength; j < expr.length; j += 1) {
        if (expr[j] === '(') depth += 1;
        if (expr[j] === ')') {
          depth -= 1;
          if (depth === 0) {
            return {
              name: functionName,
              start: i,
              end: j + 1,
              argsString: expr.slice(i + nameLength + 1, j),
            };
          }
        }
      }
    }
  }

  return null;
};

const normalizeFormulaConditionOperators = (expr: string): string => (
  expr
    .replace(/=</g, '<=')
    .replace(/=>/g, '>=')
    .replace(/(^|[^<>=!])=(?!=)/g, '$1===')
);

const transformIfFunctions = (expr: string): string => {
  let result = expr;
  let match = findFormulaFunctionCall(result, ['if']);

  while (match) {
    const args = splitFormulaArgs(match.argsString);
    if (args.length !== 3) return result;
    const condition = normalizeFormulaConditionOperators(transformIfFunctions(args[0]));
    const whenTrue = transformIfFunctions(args[1]);
    const whenFalse = transformIfFunctions(args[2]);
    result = `${result.slice(0, match.start)}((${condition}) ? (${whenTrue}) : (${whenFalse}))${result.slice(match.end)}`;
    match = findFormulaFunctionCall(result, ['if']);
  }

  return result;
};

export const evalCharacterFormula = (
  formula: string,
  context: Record<string, number>,
  localContext: Record<string, number> = {},
): number => {
  if (!formula) return 0;

  let expr = formula.replace(/@@([a-zA-Z0-9_-]+)/g, (_match, refId) => (
    (localContext[refId] ?? 0).toString()
  ));

  expr = expr.replace(/(^|[^@])@([a-zA-Z0-9_-]+)/g, (_match, prefix, refId) => (
    `${prefix}${(context[refId] ?? 0).toString()}`
  ));

  expr = transformIfFunctions(expr);

  expr = expr
    .replace(/roundup/g, 'Math.ceil')
    .replace(/(?<![.\w])floor\s*\(/g,'Math.floor(')
    .replace(/rounddown/g, 'Math.floor')
    .replace(/round/g, 'Math.round')
    .replace(/max/g, 'Math.max')
    .replace(/min/g, 'Math.min');

  try {
    // Shared talent formulas are arithmetic. Only numeric expressions and known Math calls are valid.
    const numeric=expr.replace(/\bMath\.(?:floor|ceil|round|trunc|min|max|abs|sqrt|pow|sign)\s*(?=\()/g,'').replace(/(\d)[eE]([+-]?\d+)/g,'$1$2');
    if(/[^0-9.\s+*/%(),?:<>=!&|^-]/.test(numeric)||expr.includes('=>'))return 0;
    const fn = new Function(`"use strict"; return (${expr});`);
    const result = fn();
    return typeof result === 'number' && Number.isFinite(result) ? result : 0;
  } catch {
    return 0;
  }
};

export interface CharacterFormulaResult {
  total: number;
  outcome?: 'success' | 'failure';
  dc?: number;
  rollTotal?: number;
}

export const evalCharacterRollFormula = (formula: string): CharacterFormulaResult => {
  const dcMatch = findFormulaFunctionCall(formula.trim(), ['dc']);
  if (dcMatch && dcMatch.start === 0 && dcMatch.end === formula.trim().length) {
    const args = splitFormulaArgs(dcMatch.argsString);
    if (args.length === 2) {
      const dc = evalCharacterFormula(args[0], {});
      const rollTotal = evalCharacterFormula(args[1], {});
      return {
        total: rollTotal,
        dc,
        rollTotal,
        outcome: rollTotal >= dc ? 'success' : 'failure',
      };
    }
  }

  return { total: evalCharacterFormula(formula, {}) };
};

export const normalizeCharacterLocalVariables = (variables?: CharacterLocalVariable[]): CharacterLocalVariable[] => (
  Array.isArray(variables)
    ? variables.map(variable => ({
      id: variable.id || '',
      description: variable.description || '',
      value: variable.value || '0',
      kind: variable.kind === 'input' || variable.kind === 'resource' ? variable.kind : 'variable',
      replenishTrigger: variable.replenishTrigger || 'custom',
      replenishMode: variable.replenishMode === 'set' ? 'set' : 'gain',
      replenishAmount: variable.replenishAmount || '0',
      maxValue: variable.maxValue || '',
    }))
    : []
);

export const buildLocalVariableContext = (
  variables: CharacterLocalVariable[] | undefined,
  globalContext: Record<string, number> = {},
): Record<string, number> => {
  const localContext: Record<string, number> = {};
  normalizeCharacterLocalVariables(variables).forEach((variable) => {
    if (!variable.id || variable.kind === 'input') return;
    if (variable.kind === 'resource') {
      const parsed = Number.parseFloat(variable.value || '0');
      localContext[variable.id] = Number.isFinite(parsed) ? parsed : 0;
      return;
    }
    localContext[variable.id] = evalCharacterFormula(variable.value || '0', globalContext, localContext);
  });
  return localContext;
};

const normalizeGeneralItemForContext = (item: CharacterGeneralItem): CharacterGeneralItem => ({
  ...item,
  description: item.description || '',
  homebrewImageUrl: item.homebrewImageUrl || '',
  homebrewImageThumbUrl: item.homebrewImageThumbUrl || '',
  quantity: Number.isFinite(item.quantity) ? item.quantity : 1,
  status: item.status || (item.equipped ? 'equipped' : 'unequipped'),
  rarity: item.rarity || 'common',
  equipped: item.equipped ?? false,
  macros: item.macros || [],
  effects: item.effects || [],
  actions: item.actions || [],
  localVariables: normalizeCharacterLocalVariables(item.localVariables),
  scripts: item.scripts || [],
  hidden: item.hidden ?? false,
});

export const buildCharacterFormulaContext = (character: CharacterData | null | undefined, immunities = new Set<string>(), system?:CharacterSystem): Record<string, number> => {
  if (!character) return {};
  character=withRules(character,system);
  const stage=fatigue(character);
  const blood=bloodState(character.core,character.bars);
  const unconscious=collapsed(character);

  const context: Record<string, number> = {};
  const mainAttrs = character.mainAttributes || [];
  const secondaryAttrs = character.economy?[...character.secondaryAttributes||[],{id:'gold',name:'Gold',value:String(character.economy.gold)} as CustomAttribute]:character.secondaryAttributes||[];
  const skills = character.skills || [];
  const otherAttrs = character.otherAttributes || [];
  const resistances = character.resistances || [];
  const bars = character.bars || [];
  const charStatuses = character.statuses || [];
  const charGeneralItems = character.generalItems || [];
  const charInventory = character.inventory || [];
  const charSpells = character.spells || [];
  const modFormula = character.modifierFormula || 'Math.floor((@value - 10) / 2)';


  const resistanceIds = new Set(resistances.map(attr => attr.id));
  resistances.forEach(attr => { if (immune(attr.value)) immunities.add(attr.id); });
  const baseAttrs = [...mainAttrs, ...secondaryAttrs, ...otherAttrs, ...resistances];
  const skillAttrs = skills;
  const allAttrs = [...baseAttrs, ...skillAttrs];
  const mainAttrIds = mainAttrs.map(a => a.id).filter(Boolean);
  const baseAttrIds = baseAttrs.map(a => a.id).filter(Boolean);
  const skillIds = skillAttrs.map(a => a.id).filter(Boolean);
  const attrIds = allAttrs.map(a => a.id).filter(Boolean);
  const modIds = mainAttrIds.map(id => `${id}_mod`);

  const getAttributeCalculationType = (attributeId: string): AttributeCalculationType => (
    allAttrs.find((attr) => attr.id === attributeId)?.calculationType || DEFAULT_ATTRIBUTE_CALCULATION_TYPE
  );

  const applyAttributeEffectValue = (
    targetId: string,
    baseValue: number,
    contributions: number[],
  ) => {
    const calculationType = getAttributeCalculationType(targetId);
    if (calculationType === 'override-highest') {
      return baseValue + (contributions.length > 0 ? Math.max(...contributions) : 0);
    }
    if (calculationType === 'override-lowest') {
      return baseValue + (contributions.length > 0 ? Math.min(...contributions) : 0);
    }
    return baseValue + contributions.reduce((sum, contribution) => sum + contribution, 0);
  };

  const applyStatusEffects = (
    targetIds: string[],
    baseValues: Record<string, number>,
    sourceContext: Record<string, number>,
  ) => {
    const nextValues = { ...baseValues };
    const effectBuckets: Record<string, number[]> = {};

    const transforms:{id:string;value:number;op:NonNullable<import('../types/character').StatusEffect['operation']>}[]=[];
    [...charStatuses,...character.features||[]].forEach(status => {
      if ('group' in status?status.active===false:suppressed(status,charStatuses,character.tags,charInventory)) return;
      const statusLocalContext = buildLocalVariableContext(status.localVariables, sourceContext);
      (status.effects || []).forEach(effect => {
        if(effect.requiredTag&&!character.tags?.includes(effect.requiredTag))return;
        if (effect.effectType && effect.effectType !== 'attribute') return;
        if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
          if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
          const effVal = evalCharacterFormula(effect.value || '0', sourceContext, statusLocalContext);
          if('group' in status&&effect.operation&&effect.operation!=='add'){
            transforms.push({id:effect.targetId,value:effVal,op:effect.operation});return;
          }
          if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
          effectBuckets[effect.targetId].push(effVal);
        }
      });

      (status.actions || []).forEach(action => {
        (action.effects || []).forEach(effect => {
          if (effect.effectType && effect.effectType !== 'attribute') return;
          if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
            if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
            const effVal = evalCharacterFormula(effect.value || '0', sourceContext, statusLocalContext);
            if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
            effectBuckets[effect.targetId].push(effVal);
          }
        });
      });
    });

    Object.entries(effectBuckets).forEach(([targetId, values]) => {
      nextValues[targetId] = applyAttributeEffectValue(targetId, nextValues[targetId] || 0, values);
    });

    for(const {id,value,op} of transforms)nextValues[id]=operate(nextValues[id]||0,value,op);
    return nextValues;
  };

  const applyInventoryEffects = (
    targetIds: string[],
    baseValues: Record<string, number>,
    sourceContext: Record<string, number>,
  ) => {
    const nextValues = { ...baseValues };
    const effectBuckets: Record<string, number[]> = {};

    charInventory.forEach(item => {
      if (!item.equipped||gearDisabled(item,charStatuses)) return;
      const itemLocalContext = buildLocalVariableContext(item.localVariables, sourceContext);

      (item.effects || []).forEach(effect => {
        if(effect.requiredTag&&!character.tags?.includes(effect.requiredTag))return;
        if (effect.effectType && effect.effectType !== 'attribute') return;
        if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
          if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
          const effVal = evalCharacterFormula(effect.value || '0', sourceContext, itemLocalContext);
          if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
          effectBuckets[effect.targetId].push(effVal);
        }
      });

      (item.actions || []).forEach(action => {
        (action.effects || []).forEach(effect => {
          if (effect.effectType && effect.effectType !== 'attribute') return;
          if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
            if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
            const effVal = evalCharacterFormula(effect.value || '0', sourceContext, itemLocalContext);
            if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
            effectBuckets[effect.targetId].push(effVal);
          }
        });
      });
    });

    charGeneralItems.map(normalizeGeneralItemForContext).forEach(item => {
      if (!item.equipped) return;
      const itemLocalContext = buildLocalVariableContext(item.localVariables, sourceContext);

      (item.effects || []).forEach(effect => {
        if (effect.effectType && effect.effectType !== 'attribute') return;
        if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
          if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
          const effVal = evalCharacterFormula(effect.value || '0', sourceContext, itemLocalContext);
          if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
          effectBuckets[effect.targetId].push(effVal);
        }
      });

      (item.actions || []).forEach(action => {
        (action.effects || []).forEach(effect => {
          if (effect.effectType && effect.effectType !== 'attribute') return;
          if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
            if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
            const effVal = evalCharacterFormula(effect.value || '0', sourceContext, itemLocalContext);
            if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
            effectBuckets[effect.targetId].push(effVal);
          }
        });
      });
    });

    charSpells.forEach(spell => {
      if(spell.locked)return;
      const spellLocalContext = buildLocalVariableContext(spell.localVariables, sourceContext);
      (spell.actions || []).forEach(action => {
        (action.effects || []).forEach(effect => {
          if (effect.effectType && effect.effectType !== 'attribute') return;
          if ((effect.active ?? true) && effect.targetId && targetIds.includes(effect.targetId)) {
            if (resistanceIds.has(effect.targetId) && immune(effect.value)) { immunities.add(effect.targetId); return; }
            const effVal = evalCharacterFormula(effect.value || '0', sourceContext, spellLocalContext);
            if (!effectBuckets[effect.targetId]) effectBuckets[effect.targetId] = [];
            effectBuckets[effect.targetId].push(effVal);
          }
        });
      });
    });

    Object.entries(effectBuckets).forEach(([targetId, values]) => {
      nextValues[targetId] = applyAttributeEffectValue(targetId, nextValues[targetId] || 0, values);
    });

    return nextValues;
  };

  attrIds.forEach((id) => {
    context[id] = 0;
  });
  modIds.forEach((id) => {
    context[id] = 0;
  });
  bars.forEach((bar) => {
    if (bar.id) {
      context[`${bar.id}_current`] = 0;
      if (getCharacterBarMode(bar) === 'resource') {
        context[`${bar.id}_reset`] = 0;
      } else {
        context[`${bar.id}_max`] = 0;
      }
    }
  });

  for (let pass = 0; pass < 12; pass += 1) {
    const previousContext = { ...context };
    const nextContext: Record<string, number> = {};

    baseAttrs.forEach(attr => {
      if (attr.id) {
        nextContext[attr.id] = immunities.has(attr.id) ? 100 : evalCharacterFormula(attr.value || '0', previousContext);
      }
    });

    const attributesWithStatuses = applyStatusEffects(
      baseAttrIds,
      nextContext,
      { ...previousContext, ...nextContext },
    );

    const attributesWithItemEffects = applyInventoryEffects(
      baseAttrIds,
      attributesWithStatuses,
      { ...previousContext, ...attributesWithStatuses },
    );

    immunities.forEach(id => { attributesWithItemEffects[id] = 100; });
    mainAttrIds.forEach(attrId => {
      const attrValue = attributesWithItemEffects[attrId] || 0;
      const formula = modFormula.replace(/@value/g, attrValue.toString());
      attributesWithItemEffects[`${attrId}_mod`] = evalCharacterFormula(formula, {
        ...previousContext,
        ...attributesWithItemEffects,
      });
    });

    const withModStatuses = applyStatusEffects(
      modIds,
      attributesWithItemEffects,
      { ...previousContext, ...attributesWithItemEffects },
    );

    const withModItemEffects = applyInventoryEffects(
      modIds,
      withModStatuses,
      { ...previousContext, ...withModStatuses },
    );

    if(blood?.mod)for(const id of ['str','dex','con','int','wis','cha'])withModItemEffects[id+'_mod']-=blood.mod;
    skillAttrs.forEach((skill) => {
      if (!skill.id) return;
      const legacyBaseValue = evalCharacterFormula(skill.value || '0', {
        ...previousContext,
        ...withModItemEffects,
      });
      const linkedModifierValue = skill.linkedMainAttributeId
        ? withModItemEffects[`${skill.linkedMainAttributeId}_mod`] ?? 0
        : 0;
      const baseValue = legacyBaseValue + linkedModifierValue;
      const proficiencyValue = withModItemEffects.proficiency ?? 0;
      const mode = skill.proficiencyMode || 'none';
      const proficiencyBonus = mode === 'half'
        ? Math.floor(proficiencyValue / 2)
        : mode === 'proficient'
          ? proficiencyValue
          : mode === 'expertise'
            ? proficiencyValue * 2
            : 0;
      withModItemEffects[skill.id] = applyAttributeEffectValue(
        skill.id,
        baseValue,
        proficiencyBonus !== 0 ? [proficiencyBonus] : [],
      );
    });

    const skillValuesWithStatuses = applyStatusEffects(
      skillIds,
      withModItemEffects,
      { ...previousContext, ...withModItemEffects },
    );

    const allValuesWithEffects = applyInventoryEffects(
      skillIds,
      skillValuesWithStatuses,
      { ...previousContext, ...skillValuesWithStatuses },
    );

    if(character.core){
      allValuesWithEffects.armor_max+=allValuesWithEffects.armor_base||0;
      if(blood){
        const v=allValuesWithEffects;
        v.ap_combat=Math.max(0,v.ap_combat-blood.ap);
        v.ap_movement=Math.max(0,v.ap_movement-Math.ceil(v.ap_movement*blood.movement/100));
      }
      fatigueLimits(allValuesWithEffects,unconscious?3:stage);
    }
    bars.forEach(bar => {
      if (bar.id) {
        const barMode = getCharacterBarMode(bar);
        const baseCurrentId = `${bar.id}_current`;
        allValuesWithEffects[baseCurrentId] = evalCharacterFormula(bar.currentValue || '0', {
          ...previousContext,
          ...allValuesWithEffects,
        });
        if (barMode === 'resource') {
          allValuesWithEffects[`${bar.id}_reset`] = evalCharacterFormula(bar.resetValue || '0', {
            ...previousContext,
            ...allValuesWithEffects,
          });
        } else {
          allValuesWithEffects[`${bar.id}_max`] = evalCharacterFormula(bar.maxValue || '0', {
            ...previousContext,
            ...allValuesWithEffects,
          });
        }
      }
    });

    const resourceBarCurrentIds = bars
      .filter(bar => bar.id && getCharacterBarMode(bar) === 'resource')
      .map(bar => `${bar.id}_current`);
    if (resourceBarCurrentIds.length > 0) {
      const resourceValuesWithStatuses = applyStatusEffects(
        resourceBarCurrentIds,
        allValuesWithEffects,
        { ...previousContext, ...allValuesWithEffects },
      );
      Object.assign(allValuesWithEffects, applyInventoryEffects(
        resourceBarCurrentIds,
        resourceValuesWithStatuses,
        { ...previousContext, ...resourceValuesWithStatuses },
      ));
    }

    if(stage||unconscious||blood?.ap||blood?.movement){
      for(const [bar,attr] of [['bar_cap','ap_combat'],['bar_map','ap_movement'],['bar_rap','ap_reaction']]){
        if(!unconscious&&stage<=1&&bar==='bar_rap')continue;
        const current=bar+'_current';
        allValuesWithEffects[current]=Math.min(allValuesWithEffects[current]||0,allValuesWithEffects[attr]||0);
      }
    }
    oxygenContext(allValuesWithEffects,bars||[]);
    ringValues(allValuesWithEffects,bars||[],charStatuses||[]);
    movementContext(allValuesWithEffects,bars||[],charStatuses);
    applyArmorSuppression(allValuesWithEffects,bars||[],charStatuses);
    const nextKeys = new Set([...Object.keys(context), ...Object.keys(allValuesWithEffects)]);
    let hasChanged = false;

    nextKeys.forEach((key) => {
      const prevValue = previousContext[key] ?? 0;
      const nextValue = allValuesWithEffects[key] ?? 0;
      context[key] = nextValue;
      if (Math.abs(nextValue - prevValue) > 0.0001) {
        hasChanged = true;
      }
    });

    if (!hasChanged) break;
  }

  return context;
};

export const buildCharacterSheetSyncValues = (
  character: CharacterData | null | undefined,
  context: Record<string, number> = buildCharacterFormulaContext(character),
): Record<string, string | number> => {
  if (!character) return {};

  const values: Record<string, string | number> = {};
  const mainAttrs = character.mainAttributes || [];
  const secondaryAttrs = character.economy?[...character.secondaryAttributes||[],{id:'gold',name:'Gold',value:String(character.economy.gold)} as CustomAttribute]:character.secondaryAttributes||[];
  const skills = character.skills || [];
  const otherAttrs = character.otherAttributes || [];
  const resistances = character.resistances || [];
  const bars = character.bars || [];

  [...mainAttrs, ...secondaryAttrs, ...skills, ...otherAttrs, ...resistances].forEach((attr) => {
    if (!attr.id) return;
    const rawValue = context[attr.id];
    if (Number.isFinite(rawValue)) {
      values[attr.id] = rawValue;
      if ((attr.valueOptions || []).length > 0) {
        values[`${attr.id}_text`] = formatSyncAttributeOutput(attr, rawValue);
      }
    }
  });

  mainAttrs.forEach((attr) => {
    if (!attr.id) return;
    const rawModifier = context[`${attr.id}_mod`];
    if (Number.isFinite(rawModifier)) {
      values[`${attr.id}_mod`] = rawModifier;
    }
  });

  bars.forEach((bar) => {
    if (!bar.id) return;
    const currentValue = context[`${bar.id}_current`];
    const maxValue = context[`${bar.id}_max`];
    const resetValue = context[`${bar.id}_reset`];
    if (Number.isFinite(currentValue)) {
      values[`${bar.id}_current`] = currentValue;
    }
    if (getCharacterBarMode(bar) === 'resource' && Number.isFinite(resetValue)) {
      values[`${bar.id}_reset`] = resetValue;
    } else if (Number.isFinite(maxValue)) {
      values[`${bar.id}_max`] = maxValue;
    }
  });

  return values;
};
