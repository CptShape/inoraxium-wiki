import {useState} from 'react';
import { Moon, Sun, Swords, Dices } from 'lucide-react';
import type { CharacterBar } from '../types/character';
import { startPlan, battleRerolls, type StartPrompt, type BattleResources } from '../lib/battleStart';

export function BattleStartDialog({prompts,bars,wis,modifier,cancel,begin}:{
  prompts:StartPrompt[]; bars:CharacterBar[]; wis:number; modifier:number; cancel:()=>void;
  begin:(plan:NonNullable<ReturnType<typeof startPlan>>)=>void;
}) {
  const [answers,setAnswers] = useState<Record<string,string>>({});
  const plan = startPlan(prompts,answers,bars,wis);
  const offset = wis + modifier + (plan?.initiative ?? 0);
  return <dialog className="studio-dialog battle-start" aria-label="Savaş başlangıcı"
    ref={el=>{if (el && !el.open) el.showModal()}} onCancel={cancel}>
    <form onSubmit={e=>{e.preventDefault(); if(plan && !plan.error) begin(plan)}}>
      <h2><Swords size={22}/> Savaş başlangıcı</h2>
      {prompts.map((q,i)=>{
        const set = (value:string) => setAnswers(prev=>({...prev,[q.key]:value}));
        return <fieldset key={q.key}>
          <legend>{i+1}. {q.item}</legend>
          <p>{q.label}</p>
          {q.kind==='number' ? <input aria-label={q.label} type="number" min={0} max={q.max} step={1}
            value={answers[q.key] ?? ''} onChange={e=>set(e.target.value)}/> :
            q.options.map(({label,bonus},idx)=><label key={idx} className="battle-option">
              <input type="radio" name={q.key} checked={answers[q.key]===String(idx)} onChange={()=>set(String(idx))}/>
              {q.id==='mithral' && (idx===0 ? <Moon size={19}/> : <Sun size={19}/>)}
              <span><b>{label}</b><small>{[
                bonus.advantage && 'Initiative avantajlı', bonus.initiative && '+'+bonus.initiative+' Initiative',
                bonus.reaction && '+'+bonus.reaction+' Reaction AP', bonus.perKill && 'Kill başına '+bonus.perKill+' reroll',
                bonus.rerolls && '+'+bonus.rerolls+' reroll'
              ].filter(Boolean).join(' · ')}</small></span>
            </label>)}
        </fieldset>;
      })}
      <div className="battle-estimate" aria-live="polite">{!plan ? 'Başlamak için seçimlerini tamamla.' : plan.error ||
        <><b>Initiative {offset+1}–{offset+20}</b> · {plan.advantage ? '2d20’nin yükseği' : '1d20'} {offset<0?'−':'+'} {Math.abs(offset)}
        {plan.battle.initial > 0 && <div>Başlangıçta {plan.battle.initial} reroll</div>}
        {plan.battle.perKill > 0 && <div>Kill başına {plan.battle.perKill} reroll</div>}
        {plan.battle.reaction && <div>Reaction AP {plan.battle.reaction.before} → {plan.battle.reaction.before+plan.reaction}</div>}</>}</div>
      <footer><button type="button" onClick={cancel}>Vazgeç</button>
        <button type="submit" className="hero-btn" disabled={!plan || !!plan.error}><Dices size={17}/> Initiative at ve başla</button></footer>
    </form>
  </dialog>;
}

export function RollCounters({battle,bank,disabled,setBank,setBattle}:{
  battle?:BattleResources; bank:number; disabled:boolean; setBank:(n:number)=>void; setBattle:(b:BattleResources)=>void;
}) {
  const available=battleRerolls(battle);
  return <div className="roll-counters">
    {battle && <span title={battle.choices.join(' · ')}>Initiative <b>{battle.initiative}</b></span>}
    {battle && battle.perKill>0 && <span>
      <button aria-label="Kill azalt" disabled={disabled || battle.kills<1 || available<battle.perKill}
        onClick={()=>setBattle({...battle,kills:battle.kills-1})}>−</button>
      Kill <b>{battle.kills}</b>
      <button aria-label="Kill ekle" disabled={disabled} onClick={()=>setBattle({...battle,kills:battle.kills+1})}>+</button>
    </span>}
    <span>
      <button aria-label="Genel reroll azalt" disabled={disabled || bank<1} onClick={()=>setBank(bank-1)}>−</button>
      Reroll <b>{bank+available}</b>
      <button aria-label="Genel reroll ekle" disabled={disabled} onClick={()=>setBank(bank+1)}>+</button>
    </span>
    {battle && <small>{available} savaşa özel · {bank} genel</small>}
  </div>;
}
