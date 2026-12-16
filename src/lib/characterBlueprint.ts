import { CHARACTER_CATEGORIES, type CharacterCategory, type CharacterData } from '../types/character.ts';

export const ALIGNMENTS = [
  'Lawful Good', 'Neutral Good', 'Chaotic Good', 'Lawful Neutral', 'True Neutral',
  'Chaotic Neutral', 'Lawful Evil', 'Neutral Evil', 'Chaotic Evil',
] as const;

export const pointBudget = (level: number) => 9 + (level - 1) * 3;

export function numericMainStats(template: CharacterData) {
  return (template.mainAttributes || []).filter(attribute => attribute.id
    && /^[+-]?\d+$/.test(attribute.value?.trim()) && Number.isSafeInteger(Number(attribute.value)));
}

function strictObject(input: unknown, keys: string[], field: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(field + ' must be an object.');
  const value = input as Record<string, unknown>;
  const unknown = Object.keys(value).find(key => !keys.includes(key));
  if (unknown) throw Error(field + ' contains an unsupported field: ' + unknown);
  return value;
}

function readText(raw: unknown, field: string, max = 160, required = true) {
  if (!required && raw === undefined) return '';
  if (typeof raw !== 'string' || raw.length > max || (required && !raw.trim()))
    throw Error('Enter valid text for ' + field + '.');
  return raw.trim();
}

function wholeNumber(raw: unknown, min: number, max: number, field: string) {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < min || raw > max)
    throw Error(field + ' must be a whole number between ' + min + ' and ' + max + '.');
  return raw;
}

export function readCharacterBlueprint(json: string) {
  if (json.length > 64000) throw Error('Character blueprint exceeds 64,000 characters.');
  const input = strictObject(JSON.parse(json), [
    'schema','version','template','name','race','className','age','alignment','category','level',
    'points','overspendReason','backstory',
  ], 'Character blueprint');
  if (input.schema !== 'inoraxium-character-blueprint' || input.version !== 1) throw Error('Expected character blueprint version 1.');
  const level = wholeNumber(input.level, 1, 10000, 'Level');
  const category = readText(input.category, 'category') as CharacterCategory;
  if (!Object.prototype.hasOwnProperty.call(CHARACTER_CATEGORIES, category)) throw Error('Choose player, npc or monster.');
  const alignment = readText(input.alignment, 'alignment');
  if (!(ALIGNMENTS as readonly string[]).includes(alignment) && alignment !== 'Unaligned')
    throw Error('Choose one of the nine alignments or Unaligned.');
  if (!Array.isArray(input.points) || input.points.length > 100) throw Error('Points must be an array of up to 100 allocations.');
  const ids = new Set<string>();
  const points = input.points.map(raw => {
    const allocation = strictObject(raw, ['attributeId','amount'], 'Point allocation');
    const attributeId = readText(allocation.attributeId, 'attribute ID');
    if (ids.has(attributeId)) throw Error('Duplicate point allocation: ' + attributeId);
    ids.add(attributeId);
    return { attributeId, amount: wholeNumber(allocation.amount, 1, 100000, 'Points') };
  });
  const total = points.reduce((sum, allocation) => sum + allocation.amount, 0);
  return {
    template: readText(input.template, 'template'),
    name: readText(input.name, 'name'), race: readText(input.race, 'race'),
    className: readText(input.className, 'class'), age: readText(input.age, 'age'),
    alignment, category, level, points, total, budget: pointBudget(level),
    overspendReason: readText(input.overspendReason, 'overspend reason', 1000, false),
    backstory: readText(input.backstory, 'backstory', 6000, false),
  };
}

export type CharacterBlueprint = ReturnType<typeof readCharacterBlueprint>;

export function applyCharacterPoints(template: CharacterData, blueprint: CharacterBlueprint) {
  const available = new Map(numericMainStats(template).map(attr => [attr.id, attr]));
  const allocations = new Map<string, number>();
  for (const { attributeId, amount } of blueprint.points) {
    const attribute = available.get(attributeId);
    if (!attribute || (template.mainAttributes || []).filter(a => a.id === attributeId).length !== 1)
      throw Error('The template needs a unique numeric main attribute with ID “' + attributeId + '”.');
    const value = Number(attribute.value) + amount;
    if (!Number.isSafeInteger(value)) throw Error('Adjusted value is too large: ' + attribute.name);
    allocations.set(attributeId, value);
  }
  return (template.mainAttributes || []).map(attr => allocations.has(attr.id)
    ? { ...attr, value: String(allocations.get(attr.id)) } : { ...attr });
}
