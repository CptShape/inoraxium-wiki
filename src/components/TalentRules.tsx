import { useState } from 'react';
import type { CharacterSystem } from '../lib/characterSystems';
import type { CharacterData, CharacterFeature } from '../types/character';
import { blankTalent, copyTalent, importTalent, type TalentTemplate, type GameSession } from '../lib/talents';
import { TalentFields, tabs } from './TalentFields';
export function TalentRules({
  draft,
  assigned,
  update,
  sessions,
}: {
  draft: CharacterSystem;
  assigned: CharacterData[];
  update: (v: Partial<CharacterSystem>) => void;
  sessions: boolean;
}) {
  const [selected, pick] = useState(''),
    [tab, go] = useState('General'),
    [raw, input] = useState(''),
    [q, search] = useState('');
  const list = draft.talentLibrary || [],
    history = draft.sessions || [];
  const today = new Date().toISOString().slice(0, 10);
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
      {sessions ? (
        <>
          <div className="iv-head">
            <h3>Sessions</h3>
            <button
              disabled={history.some((x) => !x.end)}
              onClick={() =>
                update({
                  sessions: [
                    ...history,
                    {
                      id: crypto.randomUUID(),
                      number: 1 + Math.max(0, ...history.map((s) => s.number)),
                      start: today,
                      participants: [],
                    },
                  ],
                })
              }
            >
              + Start session
            </button>
          </div>
          <small>
            Yayımlandığında seçilen karakterler oturuma katılır. Karakter açıldığında başlangıç ve bitiş ödülleri
            birer kez işlenir. Gelir aktif oturumda Play üzerinden alınır.
          </small>
          {[...history].reverse().map((s) => {
            const change = (v: Partial<GameSession>) =>
              update({ sessions: history.map((x) => (x === s ? { ...x, ...v } : x)) });
            return (
              <details key={s.id} className="iv-box" open={!s.end}>
                <summary>
                  #{s.number} · {s.start} — {s.end || 'Active'} · {s.participants.length} katılımcı
                </summary>
                <div className="tf-grid">
                  <label>
                    Number
                    <input
                      type="number"
                      min={1}
                      value={s.number}
                      onChange={(e) => change({ number: +e.target.value })}
                    />
                  </label>
                  <label>
                    Start
                    <input type="date" value={s.start} onChange={(e) => change({ start: e.target.value })} />
                  </label>
                  {s.end ? (
                    <label>
                      End
                      <input
                        type="date"
                        value={s.end}
                        onChange={(e) => change({ end: e.target.value || s.end })}
                      />
                    </label>
                  ) : (
                    <button onClick={() => change({ end: today })}>End session</button>
                  )}
                </div>
                <div className="iv-tabs">
                  {assigned.map((c) => {
                    const active = s.participants.includes(c.id),
                      claimed = c.talentState?.claims?.includes(s.id);
                    return (
                      <button
                        key={c.id}
                        disabled={claimed}
                        aria-pressed={active}
                        onClick={() =>
                          change({
                            participants: active
                              ? s.participants.filter((id) => id !== c.id)
                              : [...s.participants, c.id],
                          })
                        }
                      >
                        {c.name}
                        {claimed ? ' · Gelir alındı' : active ? ' ✓' : ''}
                      </button>
                    );
                  })}
                </div>
                {assigned
                  .filter((c) => s.participants.includes(c.id))
                  .map((c) => (
                    <div className="iv-row" key={c.id}>
                      <small>{c.name}</small>
                      {s.adjustments
                        ?.filter((a) => a.character === c.id)
                        .map((a) => (
                          <small key={a.id}>
                            Gold {a.gold} · Stok {a.items} ·{' '}
                            {c.talentState?.events?.includes(a.id) ? 'İşlendi' : 'Bekliyor'}
                          </small>
                        ))}
                      <button
                        onClick={() => {
                          const raw = window.prompt('Gold düzeltmesi (+ veya −)', '0');
                          if (raw === null) return;
                          const stock = window.prompt('Oturum geliri eşyası için stok düzeltmesi (+ veya −)', '0');
                          if (stock === null) return;
                          const gold = Number(raw),
                            items = Number(stock);
                          if (!Number.isSafeInteger(gold) || !Number.isSafeInteger(items) || (!gold && !items))
                            return;
                          if (
                            window.confirm(
                              c.name + ' · Gold ' + gold + ' · Stok ' + items + ' düzeltmesi eklensin mi?',
                            )
                          )
                            change({
                              adjustments: [
                                ...(s.adjustments || []),
                                { id: crypto.randomUUID(), character: c.id, gold, items },
                              ],
                            });
                        }}
                      >
                        DM correction
                      </button>
                    </div>
                  ))}
              </details>
            );
          })}
        </>
      ) : (
        <>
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
        </>
      )}
    </section>
  );
}
