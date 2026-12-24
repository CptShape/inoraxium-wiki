import { useState } from 'react';
import { combatSnapshot } from '../lib/battleEncounter';
import { dummy, type Practice } from '../lib/playTest';
export function PracticePanel({
  state,
  update,
  reset,
  turn,
}: {
  state: Practice;
  update: (s: Practice) => void;
  reset: () => void;
  turn: () => void;
}) {
  const [draft, edit] = useState(state.config);
  const [error, notice] = useState('');
  const { hp, armor, ac } = combatSnapshot(state.target).vitals;
  return (
    <div className="iv pp-lab">
      <div className="iv-head">
        <b>Test Mode · Tur {state.round}</b>
        <div className="iv-row">
          <button onClick={turn}>Next turn</button>
          <button onClick={reset}>Reset test</button>
        </div>
      </div>
      <div className="pp-line">
        <b>Hedef</b>
        <span>
          HP {hp.current} / {state.config.hp}
        </span>
        <span>Armor {armor.current}</span>
        <span>AC {ac}</span>
        <span>
          {state.config.damageType} %{state.config.resistance}
        </span>
      </div>
      <div className="pp-line">
        {state.target.statuses
          ?.filter((s) => s.active !== false)
          .map((s) => (
            <span key={s.id}>
              {s.name} · {s.duration} {s.durationType}
            </span>
          ))}
      </div>
      <details>
        <summary>Test hedefini ayarla</summary>
        <form
          className="pp-config"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              const config = {
                ...draft,
                hit: state.config.hit,
                save: state.config.save,
                group: state.config.group,
              };
              update({ ...state, config, target: dummy(config), note: 'Yeni test hedefi' });
              notice('');
            } catch (e) {
              notice(String(e));
            }
          }}
        >
          {(['hp', 'armor', 'ac', 'armorType', 'damageType', 'resistance'] as const).map((k) => (
            <label key={k}>
              {{hp:'HP',armor:'Armor',ac:'AC',armorType:'Armor type (0–4)',damageType:'Hasar türü',resistance:'Direnç (%)'}[k]}
              <input
                required
                min={k==='hp'?1:k==='armor'||k==='armorType'?0:undefined}
                max={k==='armorType'?4:undefined}
                value={draft[k]}
                type={k === 'damageType' ? 'text' : 'number'}
                onChange={(e) =>
                  edit({ ...draft, [k]: k === 'damageType' ? e.target.value : Number(e.target.value) })
                }
              />
            </label>
          ))}
          <button type="submit">Create target</button>
          {error && <p role="alert">{error}</p>}
        </form>
      </details>
      <div className="pp-line">
        {(['hit', 'save'] as const).map((k) => (
          <label key={k}>
            {k === 'hit' ? 'Attack' : 'Save'}{' '}
            <select
              value={state.config[k]}
              onChange={(e) => update({ ...state, config: { ...state.config, [k]: e.target.value } })}
            >
              {(k === 'hit' ? ['auto', 'hit', 'critical', 'miss'] : ['auto', 'success', 'failure']).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Hedef grubu{' '}
          <input
            type="number"
            min="1"
            value={state.config.group + 1}
            onChange={(e) =>
              update({ ...state, config: { ...state.config, group: Math.max(0, Math.floor(Number(e.target.value)) - 1) } })
            }
          />
        </label>
      </div>
      <p role="status">{state.note}</p>
    </div>
  );
}
