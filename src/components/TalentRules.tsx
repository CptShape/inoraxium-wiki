import { useState } from 'react';
import type { CharacterSystem } from '../lib/characterSystems';
import type { CharacterData, CharacterFeature } from '../types/character';
import { blankTalent, copyTalent, importTalent, type TalentTemplate } from '../lib/talents';
import { TalentFields, tabs } from './TalentFields';
export function TalentRules({
  draft,
  assigned,
  update,
}: {
  draft: CharacterSystem;
  assigned: CharacterData[];
  update: (v: Partial<CharacterSystem>) => void;
}) {
  const [selected, pick] = useState(''),
    [tab, go] = useState('General'),
    [raw, input] = useState(''),
    [q, search] = useState('');
  const list = draft.talentLibrary || [];
  const add = (talent: CharacterFeature) => {
    const id = crypto.randomUUID();
    update({ talentLibrary: [...list, { id, level: 1, talent }] });
    pick(id);
    go('General');
  };
  const t = list.find((x) => x.id === selected);
  const patch = (v: Partial<TalentTemplate>) =>
    update({ talentLibrary: list.map((x) => (x === t ? { ...x, ...v } : x)) });
  const sources = assigned.flatMap((c) => c.features?.map((f) => ({ c, f })) || []);
  return (
    <section className="iv iv-stack">
      <div className="iv-head">
        <h3>Talent Library</h3>
        <button onClick={() => add(blankTalent())}>+ Blank</button>
      </div>
      <p>
        Şablonlar sisteme erişen herkes tarafından görülebilir. Irk veya sınıf seçersen şartı karşılayan
        karakterlere otomatik verilir. Yerel değişiklikler korunur.
      </p>
      <details>
        <summary>Import · JSON / karakterden kopyala</summary>
        <select
          aria-label="Kaynak Talent"
          value={raw.startsWith('src:') ? raw : ''}
          onChange={(e) => input(e.target.value)}
        >
          <option value="">Karakterden seç…</option>
          {sources.map(({ c, f }, i) => (
            <option key={i} value={'src:' + i}>
              {c.name} · {f.name}
            </option>
          ))}
        </select>
        <textarea
          rows={4}
          placeholder="Talent JSON"
          value={raw.startsWith('src:') ? '' : raw}
          onChange={(e) => input(e.target.value)}
        />
        <button
          disabled={!raw}
          onClick={() => {
            try {
              const x = raw.startsWith('src:')
                ? copyTalent(sources[Number(raw.slice(4))].f)
                : importTalent(raw);
              if (window.confirm(x.name + ' ortak kütüphaneye kopyalansın mı?')) {
                add(x);
                input('');
              }
            } catch (e) {
              window.alert(String(e));
            }
          }}
        >
          Import to library
        </button>
      </details>
      <input type="search" value={q} placeholder="Search library…" onChange={(e) => search(e.target.value)} />
      <div className="iv-tabs">
        {list
          .filter((x) => x.talent.name.toLowerCase().includes(q.toLowerCase()))
          .map((x) => (
            <button key={x.id} aria-pressed={x === t} onClick={() => pick(x.id)}>
              {x.talent.name} {x.archived ? '· Archived' : ''}
            </button>
          ))}
      </div>
      {t && (
        <div className="iv-box" key={t.id}>
          <div className="tf-grid">
            <label>
              Race
              <select value={t.raceId || ''} onChange={(e) => patch({ raceId: e.target.value })}>
                <option value="">—</option>
                {draft.races.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Class
              <select value={t.classId || ''} onChange={(e) => patch({ classId: e.target.value })}>
                <option value="">—</option>
                {draft.classes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            {t.classId && (
              <label>
                Class level
                <input
                  type="number"
                  min={1}
                  value={t.level}
                  onChange={(e) => patch({ level: +e.target.value })}
                />
              </label>
            )}
            <button onClick={() => patch({ archived: !t.archived })}>
              {t.archived ? 'Restore' : 'Archive'}
            </button>
          </div>
          <div className="iv-tabs">
            {tabs
              .filter((v) => !['Advanced', 'Actions'].includes(v))
              .map((v) => (
                <button key={v} aria-pressed={v === tab} onClick={() => go(v)}>
                  {v}
                </button>
              ))}
          </div>
          <TalentFields t={t.talent} patch={(v) => patch({ talent: { ...t.talent, ...v } })} tab={tab} />
          <small>
            {t.talent.actions?.length || 0} aksiyon · Aksiyonlar karakterden veya JSON ile aktarılır.
          </small>
        </div>
      )}
    </section>
  );
}
