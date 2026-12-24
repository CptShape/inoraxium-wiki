import {CalendarDays,Sunset,UserRound,SlidersHorizontal,Backpack,WandSparkles,Medal,Orbit,ScrollText} from 'lucide-react';
import type {CharacterData,WorldDate} from '../types/character';

export const sectionIcons:Record<string,typeof UserRound>={bio:UserRound,attributes:SlidersHorizontal,inventory:Backpack,spells:WandSparkles,features:Medal,statuses:Orbit,scripts:ScrollText};
const emptyDate=():WorldDate=>({day:'',month:'',year:''});
export const emptyDates=()=>({birth:emptyDate(),death:emptyDate(),alive:true});
type Dates=NonNullable<CharacterData['lifeDates']>;
export function LifeDates({value,change,disabled}:{value:Dates;change:(next:Dates)=>void;disabled:boolean}){
 const renderDate=(key:'birth'|'death')=>{
   const dead=key==='death',title=dead?'Ölüm tarihi':'Doğum tarihi';
   const date=value[key];
   const Icon=dead?Sunset:CalendarDays;
   return <div className="folio-date">
     <div><h4><Icon size={17}/>{title}</h4>
     {dead&&<label><input type="checkbox" disabled={disabled} checked={value.alive} onChange={e=>change({...value,alive:e.target.checked})}/> Henüz ölmedi</label>}</div>
     <fieldset disabled={disabled||dead&&value.alive}>
       {(['day','month','year'] as const).map((field,i)=>{
        const label=['Gün','Ay','Yıl'][i];
        return <label key={field}>{label}
         <input aria-label={title+' '+label} placeholder={['GG','Ay','Yıl'][i]} maxLength={i===0?2:30}
          inputMode={i===0?'numeric':'text'} value={dead&&value.alive?'':date[field]}
          onChange={e=>{
           const text=e.target.value;
           if(i===0&&text&&(!/^\d{1,2}$/.test(text)||Number(text)<1||Number(text)>31))return;
           change({...value,[key]:{...date,[field]:text}});
          }}/></label>
       })}
     </fieldset>
   </div>
 };
 return <div className="folio-dates">{renderDate('birth')}{renderDate('death')}</div>
}
