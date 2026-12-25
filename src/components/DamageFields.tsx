import { rarityNames, rarityDefaults, rarities, recommendedRarity, type Rarity } from '../lib/rarity';
import type { CharacterSpell } from '../types/character';
import { useState } from 'react';
import { damageDefaults, parseRule, ruleRefs, type CharacterSystem } from '../lib/characterSystems';
import type { CharacterDiceMacro } from '../types/character';
import { damageMacro, damagePlan, damageStats, type DamageContext, type DamageSpec } from '../lib/damage';
import './damageFields.css';

const labels = { damage_per_ap: '1 AP başına DMG', base_damage: 'Önerilen Base DMG', final_damage: 'Final DMG' };
const number = (n: number) => Math.round(n * 1000) / 1000;
export function SpellRarity({ spell, change }: {
  spell: CharacterSpell;
  change: (value?: Rarity) => void;
}) {
  return (
    <label className="ae-field">
      Spell rarity
      <select value={spell.rarity ?? ''} onChange={(e) => change((e.target.value || undefined) as Rarity | undefined)}>
        <option value="">Otomatik · {rarityNames[recommendedRarity(spell.level)]}</option>
        {rarities.map((r) => <option key={r} value={r}>{rarityNames[r]}</option>)}
      </select>
    </label>
  );
}

export function DamageRulesPanel({
  system,
  change,
}: {
  system: CharacterSystem;
  change: (rules: CharacterSystem['rules']) => void;
}) {
  const [level, setLevel] = useState(20),
    [mod, setMod] = useState(4),
    [effect, setEffect] = useState(0);
  const [rarity, setRarity] = useState<Rarity>('common');
  const rules = { ...damageDefaults, ...system.rules };
  const multipliers = { ...rarityDefaults, ...rules.rarityMultipliers };
  const rate = (tier: Rarity) => {
    try {
      return number(damagePlan({ stat: 'str' }, 1, { rules, rarity: tier }).per_ap) + ' DMG / AP';
    } catch {
      return 'Değeri kontrol et';
    }
  };
  const totals = () => {
    try {
      const results = [1, 2, 3, 4, 5, 6].map((ap) =>
        damagePlan({ stat: 'str', effect }, ap, {
          rules, rarity,
          values: {
            level,
            level_mod: parseRule('level_mod', system.rules.level_mod, { level }).value,
            str_mod: mod,
          },
        }),
      );
      return (
        <div className="dmg-grid">
          {results.map((x) => (
            <div key={x.ap}>
              <small>{x.ap} AP</small>
              <b>
                {number(x.base)} → {x.value}
              </b>
            </div>
          ))}
        </div>
      );
    } catch (e) {
      return <p role="alert">{(e as Error).message}</p>;
    }
  };
  return (
    <section className="cr-block dmg-panel">
      <h3>Hasar kuralları</h3>
      <p>
        Önerilen taban, aksiyonun normal AP maliyetini kullanır. Özel taban seçen aksiyonlar da aynı Final DMG
        kuralıyla hesaplanır.
      </p>
      {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
        <div key={k} className="dmg-rule">
          <div className="cs-between">
            <label htmlFor={'damage-' + k}>{labels[k]}</label>
            <button type="button" onClick={() => change({ ...system.rules, [k]: damageDefaults[k] })}>
              Varsayılan
            </button>
          </div>
          <input
            id={'damage-' + k}
            spellCheck={false}
            value={rules[k]}
            onChange={(e) => change({ ...system.rules, [k]: e.target.value })}
          />
          <small>
            {ruleRefs(k)
              .map((r) => '@' + r)
              .join(' · ') || 'Pozitif bir sayı gir.'}
          </small>
        </div>
      ))}
      <p>
        @effect ek etkilere ayrılan bütçedir. @base seçilen Base DMG değeridir. Sonuç en az 0 olur ve aşağı
        yuvarlanır.
      </p>
      <div className="cs-between">
        <h4>Rarity çarpanları</h4>
        <button type="button" onClick={() => change({ ...system.rules, rarityMultipliers: { ...rarityDefaults } })}>
          Çarpanları sıfırla
        </button>
      </div>
      <p>@per_ap, temel DMG / AP ile kaynak rarity çarpanının çarpımıdır. Efekt bedeli daha sonra düşülür.
        Silah ve mühimmat birlikte kullanılırsa yalnızca silahın rarity değeri geçerlidir.</p>
      <div className="dmg-grid dmg-rarities">
        {rarities.map((r) => (
          <div key={r}>
            <label>{rarityNames[r]}
              <input type="number" min="0" step="any" required aria-label={rarityNames[r] + ' çarpanı'}
                value={multipliers[r] || ''} onChange={(e) => change({
                  ...system.rules, rarityMultipliers: { ...multipliers, [r]: Number(e.target.value) },
                })} />
            </label>
            <small>{rate(r)}</small>
          </div>
        ))}
      </div>
      <h4>Hasar önizlemesi · Base → Final</h4>
      <div className="dmg-inputs">
        <label>
          Rarity
          <select value={rarity} onChange={(e) => setRarity(e.target.value as Rarity)}>
            {rarities.map((r) => <option key={r} value={r}>{rarityNames[r]}</option>)}
          </select>
        </label>
        <label>
          Level
          <input type="number" min="1" value={level} onChange={(e) => setLevel(+e.target.value)} />
        </label>
        <label>
          Stat MOD
          <input type="number" value={mod} onChange={(e) => setMod(+e.target.value)} />
        </label>
        <label>
          Efekt bütçesi
          <input type="number" min="0" value={effect} onChange={(e) => setEffect(+e.target.value)} />
        </label>
      </div>
      {totals()}
    </section>
  );
}

export function DamageFields({
  spec,
  change,
  ap,
  ctx,
  title,
  allowMovement = true,
}: {
  allowMovement?: boolean;
  spec: DamageSpec;
  change: (d: DamageSpec) => void;
  ap: number;
  ctx: DamageContext;
  title?: string;
}) {
  const result = () => {
    try {
      const p = damagePlan(spec, ap, ctx);
      return (
        <>
          <div className="dmg-grid">
            <div>
              <small>Önerilen Base DMG</small>
              <b>{number(p.recommended)}</b>
            </div>
            <div>
              <small>Base DMG</small>
              <b>{number(p.base)}</b>
            </div>
            <div>
              <small>Final DMG</small>
              <b>
                {p.value}
                {spec.stat === 'movement_ap' &&
                  !!ctx.values?.bar_map_current &&
                  '–' + damagePlan(spec, ap, { ...ctx, movementAP: Math.floor(ctx.values.bar_map_current) }).value}
              </b>
            </div>
          </div>
          <small>
            {ctx.rarity && rarityNames[ctx.rarity] + ' ×' + p.multiplier + ' · '}
            {p.ap} AP · {p.per_ap} DMG/AP · {p.formula}
          </small>
        </>
      );
    } catch (e) {
      return <small role="alert">{(e as Error).message}</small>;
    }
  };
  const { base, ap: customAP, ...rest } = spec;
  const update = (v: Partial<DamageSpec>) => change({ ...spec, ...v });
  return (
    <div className="dmg-panel">
      {title && <b>{title}</b>}
      <div className="dmg-inputs">
        <label>
          Hasar statı
          <select value={spec.stat} onChange={(e) => update({ stat: e.target.value as DamageSpec['stat'] })}>
            {damageStats
              .filter((k) => k !== 'movement_ap' || allowMovement)
              .map((k) => (
                <option value={k} key={k}>
                  {k === 'movement_ap' ? 'Movement AP' : k.toUpperCase()}
                </option>
              ))}
          </select>
        </label>
        <label>
          Efekt bütçesi
          <input
            min="0"
            type="number"
            step="any"
            value={spec.effect ?? 0}
            onChange={(e) => update({ effect: +e.target.value })}
          />
        </label>
        <label>
          Base DMG
          <select
            value={base === undefined ? 'auto' : 'custom'}
            onChange={(e) =>
              e.target.value === 'auto'
                ? change({ ...rest, ...(customAP === undefined ? {} : { ap: customAP }) })
                : update({ base: '@recommended' })
            }
          >
            <option value="auto">Önerilen</option>
            <option value="custom">Özel formül</option>
          </select>
        </label>
      </div>
      {base !== undefined && (
        <label>
          Base DMG formülü
          <input spellCheck={false} value={base} onChange={(e) => update({ base: e.target.value })} />
          <small>Sayı veya ifade · @recommended, @ap, @per_ap, @effect, @units, @pressure</small>
        </label>
      )}
      {spec.stat === 'movement_ap' && (
        <small>Her kullanımda harcanacak Movement AP sorulur. Her puan, hasar çarpanına 1 ekler.</small>
      )}
      {result()}
      <details open={customAP !== undefined || undefined}>
        <summary>AP karşılığı{customAP !== undefined ? ' · Özel' : ''}</summary>
        <label>
          Bütçe AP
          <input
            type="number"
            min="0"
            step="any"
            placeholder={String(ap)}
            value={customAP ?? ''}
            onChange={(e) =>
              e.target.value === ''
                ? change({ ...rest, ...(base === undefined ? {} : { base }) })
                : update({ ap: Number(e.target.value) })
            }
          />
        </label>
        <small>
          Boşsa temel AP maliyeti kullanılır. AP harcamayan tetiklerde varsayılan 1. Gerçek harcamayı değiştirmez.
        </small>
      </details>
    </div>
  );
}
// Auto-saving editors should not persist half-typed formulas.
export function AutoDamageFields(props: Parameters<typeof DamageFields>[0]) {
  const [pending, setPending] = useState<DamageSpec>();
  const update = (next: DamageSpec) => {
    try {
      damagePlan(next, props.ap, props.ctx);
    } catch {
      setPending(next);
      return;
    }
    setPending(undefined);
    props.change(next);
  };
  return <DamageFields allowMovement={false} {...props} spec={pending ?? props.spec} change={update} />;
}
export function LooseDamage({
  macro,
  ctx,
  change,
}: {
  macro: CharacterDiceMacro;
  ctx: DamageContext;
  change: (v: CharacterDiceMacro) => void;
}) {
  const [draft, edit] = useState(macro.damage ?? { stat: 'str' as const });
  let updated: CharacterDiceMacro | undefined;
  try {
    updated = damageMacro({ ...macro, damage: draft }, 2, ctx);
  } catch {
    /* the field displays validation errors */
  }
  return (
    <div className="col-span-full">
      <DamageFields spec={draft} ctx={ctx} change={edit} ap={2} />
      <button type="button" disabled={!updated} onClick={() => updated && change(updated)}>
        Base DMG kaydet
      </button>
    </div>
  );
}
