import React, { useState } from 'react';
import type { CharacterStatus, CharacterEntryFolder } from '../types/character';
import { fold } from '../lib/actionCombos';
import { assignedCategory, statusColor } from '../lib/statusCategories';
import { type Sheet, type Entry, type Source } from '../lib/actionBlueprint';
import { policyFor } from '../lib/statusCatalog';
import { systemFor } from '../lib/characterSystems';
import { gearDisabled } from '../lib/combatRules';
import { Modal } from './InventoryDesk';
import { thresholds } from '../lib/combatRules';
import { thresholdsFor } from '../lib/personalRules';
import type { CastReport } from './CharacterDesk';

type Change = (id: string, value: string) => void;
export function MeterAdjust({
  bar,
  change,
  floor,
}: {
  bar: Sheet['bars'][number];
  change: Change;
  floor: number;
}) {
  const [text, input] = useState('');
  const value = Number(bar.currentValue);
  const set = (n: number) => {
    if (!Number.isFinite(n)) return;
    change(
      bar.id,
      String(
        Math.max(
          floor,
          Math.min(bar.id === 'bar_exhaustion' ? 4 : bar.id.startsWith('bar_death') ? 3 : Infinity, n),
        ),
      ),
    );
  };
  return (
    <form
      className="play-adjust"
      onSubmit={(e) => {
        e.preventDefault();
        if (/^[+-]?\d+$/.test(text)) {
          set(/^[+-]/.test(text) ? value + Number(text) : Number(text));
          input('');
        }
      }}
    >
      <button type="button" disabled={value <= floor} aria-label={bar.name + ' −1'} onClick={() => set(value - 1)}>
        −
      </button>
      <input
        type="text"
        aria-label={bar.name + ' düzeltme'}
        value={text}
        placeholder="±"
        title="Örneğin −250 düşürür, +150 ekler, 100 değeri doğrudan ayarlar. Enter ile uygula."
        onChange={(e) => input(e.target.value.replace('−', '-'))}
      />
      {text ? (
        <button type="submit" disabled={!/^[+-]?\d+$/.test(text)}>
          ↵
        </button>
      ) : (
        <button type="button" aria-label={bar.name + ' +1'} onClick={() => set(value + 1)}>
          +
        </button>
      )}
    </form>
  );
}
export function ThresholdHint({ sheet, id }: { sheet: Pick<Sheet, 'core' | 'bars'>; id: string }) {
  const b = sheet.bars.find((b) => b.id === id);
  const hit = (id === 'bar_blood' && sheet.core?.blood ? thresholdsFor(sheet.core.blood) : thresholds[id])?.find(
    ([n]) => n < Number(b?.currentValue),
  );
  return hit ? (
    <small>
      ≤ {hit[0]} · {hit[1]}
    </small>
  ) : null;
}
export type StatusControl = {
  folders: CharacterEntryFolder[];
  add?: () => void;
  update?: (s: CharacterStatus | null, id: string) => void;
};
export function PlayConditions({
  sheet,
  control,
  visible,
  open,
}: {
  sheet: Sheet;
  control: StatusControl;
  visible: (s: CharacterStatus) => boolean;
  open: () => void;
}) {
  const [id, select] = useState('');
  const rules = systemFor(sheet)?.statusRules;
  const active = sheet.statuses.filter((s) => s.active !== false && visible(s));
  const s = sheet.statuses.find((x) => x.id === id && visible(x));
  const meta = (x: CharacterStatus) => assignedCategory(control.folders, x, rules);
  const time = (s: CharacterStatus) => [s.duration, s.durationType].filter(Boolean).join(' ') || 'Süresiz';
  const stack = (x: CharacterStatus) =>
    active.filter((y) => policyFor(y, rules).id === policyFor(x, rules).id).length;
  const desc = (s: CharacterStatus) =>
    [
      s.turnDamage ? '-' + s.turnDamage + ' HP / tur' : '',
      s.rollModifier ? 'Zar ' + s.rollModifier : '',
      ...s.effects
        .filter((x) => x.active !== false && x.targetId)
        .map((x) => x.targetId + ' ' + (x.operation || '+') + ' ' + x.value),
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <section className="pp-section">
      <div className="pp-between">
        <button onClick={open}>Active statuses · {active.length} ↗</button>
        {control.add && <button onClick={control.add}>+ Add Status</button>}
      </div>
      {active.map((x) => (
        <button
          className="pp-status"
          onClick={() => select(x.id)}
          key={x.id}
          style={{ borderLeftColor: statusColor(x, meta(x)) }}
        >
          <span>
            <b>{x.name}</b>
            <small>
              {meta(x).name} {stack(x) > 1 ? ' · ×' + stack(x) : ''} · {time(x)}
            </small>
          </span>
          {desc(x) && <small>{desc(x)}</small>}
          {x.appliedBy && <small>{[x.appliedBy.actor, x.appliedBy.action].filter(Boolean).join(' · ')}</small>}
        </button>
      ))}
      {s && (
        <Modal name={s.name} close={() => select('')}>
          <div className="iv-stack">
            <b>
              {meta(s).name} · {time(s)}
            </b>
            <p>{s.description}</p>
            <small>{desc(s)}</small>
            <p>
              {s.appliedBy?.actor} {s.appliedBy?.action}
            </p>
            <p>Trigger · {policyFor(s, rules).p.trigger || (s.turnDamage ? 'turn-start' : '—')}</p>
            {control.update && (
              <>
                <label>
                  Duration
                  <input
                    value={s.duration}
                    onChange={(e) => control.update?.({ ...s, duration: e.target.value }, id)}
                  />
                </label>
                <div className="iv-row">
                  <button
                    onClick={() => {
                      control.update?.({ ...s, active: false }, id);
                      select('');
                    }}
                  >
                    Deactivate
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm(s.name + ' kaldırılsın mı?')) {
                        control.update?.(null, id);
                        select('');
                      }
                    }}
                  >
                    Remove
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
export function PassiveList({ sheet, visible }: { sheet: Sheet; visible: (e: Entry, s: Source) => boolean }) {
  const rows = [
    ...(sheet.features || [])
      .filter(
        (f) =>
          visible(f, 'features') &&
          (!f.actions?.length || f.effects.length || f.triggers?.length || f.grantedTraits?.length),
      )
      .map((f) => ({
        name: f.name,
        why: f.active === false ? f.unavailable || 'Kapalı' : '',
        effect: [f.description, ...(f.grantedTraits || [])].join(' · '),
        type: 'Talent',
      })),
    ...sheet.inventory
      .filter(
        (i) =>
          visible(i, 'inventory') &&
          (i.effects?.length ||
            i.grantedTraits?.length ||
            i.actions?.some((a) => ['inspiration', 'mist', 'sibbir', 'rearArmor'].includes(a.mechanic || ''))),
      )
      .map((i) => ({
        name: i.name,
        type: 'Equipment',
        why: !i.equipped
          ? 'Kuşanılmadı'
          : !i.quantity
            ? 'Stok yok'
            : gearDisabled(i, sheet.statuses)
              ? 'Ekipman engellendi'
              : '',
        effect:
          [
            ...(i.grantedTraits || []),
            ...(i.effects?.filter((e) => e.active !== false).map((e) => [e.targetId, e.value].join(' ')) || []),
            ...(i.actions
              ?.filter((a) => ['inspiration', 'mist', 'sibbir', 'rearArmor'].includes(a.mechanic || ''))
              .map((a) => a.name) || []),
          ].join(' · ') || i.description,
      })),
    ...sheet.spells
      .filter((i) => visible(i, 'spells') && (i.trigger || i.passive))
      .map((i) => ({
        name: i.name,
        type: 'Spell',
        why: i.locked
          ? i.lockReason || 'Kilitli'
          : i.totalUsage && !(Number(i.usageRemaining) > 0)
            ? 'Hak kalmadı'
            : i.trigger?.requireStatus &&
                !sheet.statuses.some(
                  (s) =>
                    s.active !== false &&
                    [s.name, ...(s.tags || [])].some((tag) => fold(tag) === fold(i.trigger!.requireStatus!)),
                )
              ? 'Gerekli statü · ' + i.trigger.requireStatus
              : i.trigger && !sheet.bars.some((b) => b.id === i.trigger?.bar)
                ? 'Kaynak eksik'
                : '',
        effect: [i.trigger?.event, i.description].filter(Boolean).join(' · '),
      })),
    ...sheet.statuses
      .filter((i) => visible(i, 'statuses') && i.effects?.length)
      .map((i) => ({
        name: i.name,
        type: 'Status',
        why: i.active === false ? 'Kapalı' : '',
        effect: i.description,
      })),
  ];
  return (
    <details className="pp-section">
      <summary>Active Passives · {rows.filter((x) => !x.why).length}</summary>
      {rows.map((r, i) => (
        <details key={i} className="pp-passive">
          <summary>
            {r.name} <small>{r.why || r.type}</small>
          </summary>
          <p>{r.effect}</p>
        </details>
      ))}
    </details>
  );
}
export type PlayReceipt = { label: string; open?: () => void; retry?: () => void };
export function LastAction({
  report,
  receipt,
  reroll,
}: {
  report?: CastReport | null;
  receipt?: PlayReceipt;
  reroll?: React.ReactNode;
}) {
  if (!report) return null;
  return (
    <div className="pp-report" role="status">
      <div>
        <small>Last Action · {receipt?.label || report.phase || 'Tamamlandı'}</small>
        <b>{report.title}</b>
        <span>{report.summary}</span>
      </div>
      <div className="pp-line">
        {reroll}
        {receipt?.open && <button onClick={receipt.open}>Battle Chat ↗</button>}
        {receipt?.retry && <button onClick={receipt.retry}>Yeniden gönder</button>}
      </div>
      <details>
        <summary>Details</summary>
        <p>{report.instructions}</p>
        {report.details.map((d, i) => (
          <div key={i}>{d}</div>
        ))}
        <small>{report.discord}</small>
      </details>
    </div>
  );
}
