import { findChatSpell } from '../lib/chatSpellDetails';
import type { BattleCombatant } from '../lib/battleEncounter';
import type { BattleResult, EncounterStore } from '../lib/battleEncounterStore';
import type { CharacterAction, CharacterBar } from '../types/character';
import type { Rule } from '../lib/actionBlueprint';
import { useBattleSheet } from './useBattleSheet';

function costLabel(rule: Rule, bars: CharacterBar[]) {
  const name = (rule.kind === 'bar' && bars.find(b => b.id === rule.targetId)?.name) || rule.name;
  if (rule.scale === 'all') return name + ' · tamamı';
  if (rule.scale === 'halfCombat') return name + ' · mevcut AP’nin yarısı';
  if (rule.scale === 'percentMax' || rule.scale === 'upToPercentMax') return '%' + rule.amount + ' maksimum ' + name;
  return rule.amount + ' ' + name;
}

function ActionDetails({ action, optionIndex, bars }: {
  action: CharacterAction; optionIndex?: number; bars: CharacterBar[];
}) {
  const option = optionIndex === undefined ? undefined : action.options?.[optionIndex];
  const costs = [...action.automation?.costs || [], ...option?.costs || []];
  const macros = option?.macros || action.macros || [];
  const description = option?.description || action.description;
  const extra = action.automation?.extraTargetAP;
  return <section className="bt-spell-action">
    <h3>{action.name}{option ? ' · ' + option.label : ''}</h3>
    <div className="bt-spell-meta">
      {costs.length ? costs.map((cost, i) => <span key={i}>{costLabel(cost, bars)}</span>) :
        <span>{action.cost || (action.automation ? '0 AP' : 'Maliyet belirtilmemiş')}</span>}
      {extra ? <span>Ek hedef · {extra} {action.automation?.extraTargetAPType === 'reaction' ? 'Reaction' : 'Combat'} AP</span> : null}
      {action.maxUsage ? <span>Kullanım {action.usageRemaining || '0'}/{action.maxUsage}</span> : null}
      {action.category && <span>{action.category}</span>}
    </div>
    {description && <p>{description}</p>}
    {action.previewText && <small>{action.previewText}</small>}
    {action.resultText && action.resultText !== description && <p>{action.resultText}</p>}
    {macros.length > 0 && <dl>{macros.map(macro => <div key={macro.id}><dt>{macro.name}</dt><dd>{macro.formula.replace('$charges','seçilen yük')}</dd></div>)}</dl>}
  </section>;
}

export function ChatSpellDetails({ entry, row, store, id, uid, dm }: {
  entry: BattleResult; row?: BattleCombatant; store: EncounterStore; id: string; uid: string | null; dm: boolean;
}) {
  const {character, unavailable} = useBattleSheet(store, id, row, uid, dm);
  const match = character && findChatSpell(character.spells || [], entry.title,character.inventory);
  if (!row || unavailable || row.schemaVersion !== 3) return <div className="battle-dialog-body">
    <strong>{entry.name} · {entry.title}</strong><p>Kaynak karakterin büyü kartına şu anda erişilemiyor.</p><p>{entry.text}</p>
  </div>;
  if (!character) return <div className="battle-dialog-body" role="status">Büyü kartı yükleniyor…</div>;
  if (!match) return <div className="battle-dialog-body">
    <strong>{entry.name} · {entry.title}</strong><p>Bu mesajla eşleşen güncel bir büyü kartı bulunamadı.</p><p>{entry.text}</p>
  </div>;

  const {spell, action, optionIndex} = match;
  return <article className="battle-dialog-body bt-spell-card">
    <header className="bt-spell-title">
      <small>{entry.name} · {spell.magicSchool || 'Spell'}</small>
      <h2>{spell.name}</h2>
      <div className="bt-spell-meta">
        <span>{spell.level || 'Seviye belirtilmemiş'}</span>
        {spell.resourceCost && <span>{spell.resourceCost}</span>}
      </div>
    </header>
    <p className="bt-spell-description">{spell.description}</p>
    {(action ? [action] : spell.actions || []).map(mode =>
      <ActionDetails key={mode.id} action={mode} optionIndex={action ? optionIndex : undefined} bars={character.bars || []}/>)}
    <section className="bt-spell-chat"><small>Sohbet sonucu</small><p>{entry.text}</p></section>
  </article>;
}
