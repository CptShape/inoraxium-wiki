import { useState } from 'react';
import { Shield } from 'lucide-react';
import { afterResistance, resistanceLabel } from '../lib/resistance';

export function ResistanceList({ rows }: {rows: {id:string; name:string; value:number; immunity:boolean}[]}) {
  const [all,show]=useState(false);
  const [selected, select] = useState('');
  const [amount, change] = useState('');
  const damage = Number(amount);
  if (!rows.length) return null;
  return <section className="resistance-list">
    <button aria-expanded={all} onClick={()=>show(!all)}><Shield/> Resistances <span>{all?'Hide zero':'Show all'}</span></button>
    {rows.filter(r=>all||r.immunity||r.value!==0).sort((a,b)=>Number(b.immunity)-Number(a.immunity) || b.value-a.value || a.name.localeCompare(b.name)).map(row=>{
      const open = !!selected && selected === row.id;
      return <div key={row.id}>
        <button type="button" aria-expanded={open} onClick={()=>select(open ? '' : row.id)}>
          <span>{row.name || row.id}</span>
          <b className={row.value < 0 ? 'text-rose-300' : row.value > 0 || row.immunity ? 'text-emerald-300' : ''}>{resistanceLabel(row.value,row.immunity)}</b>
        </button>
        {open && <label>Gelen hasar
          <input autoFocus type="number" min="0" step="any" placeholder="100" value={amount}
            onChange={e=>change(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')select('')}}/>
          <output aria-live="polite">{!amount ? 'Hasar gir' : damage < 0 || !Number.isFinite(damage) ? 'Geçersiz hasar' :
            'Alınan hasar · ' + afterResistance(damage,row.immunity ? 100 : row.value)}</output>
        </label>}
      </div>
    })}
  </section>;
}
