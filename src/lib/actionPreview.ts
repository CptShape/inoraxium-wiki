import jsep from 'jsep';
import type { CharacterAction } from '../types/character';
import { bardDamageType, bardDamageText, isBardDamage, type Entry } from './actionBlueprint';

type Range = [number, number];
const fixed = (value: number): Range => [value, value];
const round = (value: number) => Math.round(value * 100) / 100;

// Each dice occurrence is independent. Evaluate interval endpoints without rolling or executing sheet code.
export function formulaRange(formula: string, values: Record<string, number>, local: Record<string, number>, modifier = 0, keepFraction = false): Range | null {
  if (!formula || formula.length > 4000) return null;
  const operands = new Map<string, Range>();
  let rolled = false;
  try {
    const source = formula.replace(/@@?([a-zA-Z0-9_-]+)|(\d*)d(\d+)(?:(?:kh|kl)(\d+))?/gi,
      (token, id, dice, faces, keep) => {
        const key = '$' + operands.size;
        if (id) {
          const value = (token.startsWith('@@') ? local : values)[id];
          if (!Number.isFinite(value)) throw Error();
          operands.set(key, fixed(value));
        } else {
          const count = Number(dice || 1);
          const kept = Math.min(count, Number(keep) || count);
          if (count < 1 || count > 100 || Number(faces) < 2 || Number(faces) > 1000) throw Error();
          operands.set(key, [kept, kept * Number(faces)]);
          rolled = true;
        }
        return key;
      });
    function visit(node: jsep.Expression, depth = 0): Range {
      if (depth > 80) throw Error();
      const next = (part: jsep.Expression) => visit(part, depth + 1);
      if (node.type === 'Literal' && typeof node.value === 'number') return fixed(node.value);
      if (node.type === 'Identifier') {
        const range = operands.get((node as jsep.Identifier).name);
        if (range) return range;
      }
      if (node.type === 'UnaryExpression') {
        const unary = node as jsep.UnaryExpression;
        const [lo, hi] = next(unary.argument);
        if (unary.operator === '-') return [-hi, -lo];
        if (unary.operator === '+') return [lo, hi];
      }
      if (node.type === 'BinaryExpression') {
        const expr = node as jsep.BinaryExpression;
        const [a,b] = next(expr.left);
        const [c,d] = next(expr.right);
        switch (expr.operator) {
          case '+': return [a+c, b+d];
          case '-': return [a-d, b-c];
          case '*': return [Math.min(a*c,a*d,b*c,b*d), Math.max(a*c,a*d,b*c,b*d)];
          case '/':
            if (c <= 0 && d >= 0) throw Error();
            return [Math.min(a/c,a/d,b/c,b/d), Math.max(a/c,a/d,b/c,b/d)];
        }
      }
      if (node.type === 'CallExpression') {
        const call = node as jsep.CallExpression;
        const name = (call.callee as jsep.Identifier).name.toLowerCase();
        const args = call.arguments.map(next);
        if (name === 'dc' && args.length === 2) return args[1];
        const fn = new Map([['min',Math.min],['max',Math.max],['round',Math.round],['roundup',Math.ceil],['rounddown',Math.floor]]).get(name);
        if (fn && args.length) return [fn(...args.map(a => round(a[0]))), fn(...args.map(a => round(a[1])))];
      }
      throw Error();
    }
    const [lo, hi] = visit(jsep(source));
    const offset = rolled ? modifier : 0;
    const range: Range = keepFraction ? [lo + offset, hi + offset] : [Math.floor(lo + offset), Math.floor(hi + offset)];
    return range.every(Number.isFinite) ? range : null;
  } catch {
    return null;
  }
}

function display([lo, hi]: Range) {
  return lo === hi ? String(lo) : lo + '–' + hi;
}

export function previewLocals(entry: Pick<Entry, "localVariables">, values: Record<string, number>) {
  const local: Record<string, number> = {};
  for (const variable of entry.localVariables || []) {
    if (variable.kind === 'input') continue;
    const range = formulaRange(variable.value, values, local, 0, true);
    if (range && range[0] === range[1]) local[variable.id] = range[0];
  }
  return local;
}

export function actionPreview(entry: Entry, action: CharacterAction, values: Record<string, number>, modifier: number, bonus = false, maximum?:CharacterAction) {
  const effects: string[] = [];
  const local = previewLocals(entry, values);
  const resolution = action.rollResolution;
  if (resolution) {
    const range = formulaRange('1d20 + @' + resolution.modifierId, values, local, modifier);
    if (range) effects.push('Zar ' + display(range));
  } else for (const [index,macro] of (action.macros || []).entries()) {
    let range = formulaRange(macro.formula, values, local, modifier);
    const high=maximum?.macros?.[index];
    if(range&&high&&high.formula!==macro.formula){
      const other=formulaRange(high.formula,values,local,modifier);
      if(other)range=[Math.min(range[0],other[0]),Math.max(range[1],other[1])];
    }
    if (!range) {
      if (bonus && isBardDamage(entry,macro)) effects.push('+%50 ses hasarı');
      else if (!action.previewText) effects.push(macro.name + (macro.formula.includes('@@') ? ' · Girdi gerekli' : ' · ' + macro.formula));
      continue;
    }
    if (bonus && isBardDamage(entry,macro)) {
      const label = /^Damage\+/i.test(macro.name) ? 'Kombo ' : 'Hasar ';
      effects.push(label + (range[0] === range[1] ? bardDamageText(range[0],macro.name) : display([Math.floor(range[0]*1.5),Math.floor(range[1]*1.5)])+' '+bardDamageType(macro.name)));
    } else if (macro.resultFormat === 'percent' && action.category === 'Heal') {
      effects.push('Hedef başına +%' + display(range) + ' HP');
    } else {
      const label = macro.name.replace(/^Damage\+/i,'Kombo').replace(/^Damage/i,'Hasar').replace(/^Attack$/i,'Saldırı');
      effects.push(label + ' ' + (macro.resultFormat === 'percent' ? '%' : '') + display(range));
    }
  }
  for(const [i,g] of (action.battleEvent??[]).entries()){
    for(const [j,op] of g.effects.entries()){
      if(op.amountRoll!==undefined)continue;
      const high=maximum?.battleEvent?.[i]?.effects[j];
      const tick=op.kind==='status';
      const n=tick?op.status?.turnDamage:['bleed','damage'].includes(op.kind)?op.amount:undefined;
      const end=(tick?high?.status?.turnDamage:high?.amount)??n;
      if(n!==undefined&&end!==undefined){
        const label=tick||op.kind==='bleed'?'Tur hasarı ':'Hasar ';
        effects.push(label+display([Math.min(n,end),Math.max(n,end)]));
      }
    }
  }
  if (action.previewText) effects.unshift(action.previewText);
  else if (!effects.length && !action.automation?.statuses?.length && !action.automation?.gains?.length) {
    const text = action.resultText || action.description || entry.description;
    if (text) effects.push(text.split('\n')[0].slice(0, 64) + (text.split('\n')[0].length > 64 ? '…' : ''));
  }
  return effects;
}
