import type {CharacterData,CharacterAction} from '../types/character';
import {bindCore,type CharacterSystem} from './characterSystems';
import {bloodDefaults} from './personalRules';
import {catalogOf} from './statusCatalog';

// Explicit, idempotent one-off import. Never infer a character's rules from its display name.
export function upgradeSheet(old:CharacterData,system:CharacterSystem){
 if(old.systemId!==system.id||!old.core)throw Error('Sistem eşleşmiyor');
 const next=bindCore(structuredClone(old),system);
 const profile=next.core!;
 const blood=next.scripts?.find(s=>s.id==='script_mtg5d6evoo9cz'&&s.name==='Blood');
 if(blood){
   if(blood.conditions.length!==5||blood.conditions.some((v,i)=>v.leftId!=='bar_blood_current'||Number(v.maxValue)!==[31,22,15,8,0][i]||Number(v.minValue)!==[23,16,9,1,0][i]))throw Error('Blood eşikleri değişti');
   profile.blood={...bloodDefaults,enabled:blood.active!==false};
   const conditions=new Set(blood.conditions.map(k=>k.id));
   if(next.statuses?.some(s=>s.scriptSourceConditionId&&conditions.has(s.scriptSourceConditionId)))throw Error('Aktif Blood etkisini önce kontrol et');
   next.scripts=next.scripts?.filter(s=>s!==blood);
 }
 const ring=next.inventory?.find(i=>i.id==='inv_mp7ao9caihkmj'&&i.name.includes('Ferferi'));
 if(ring&&!profile.ring){
   const legacy=ring.scripts?.find(s=>s.id==='script_mtnqseoy0o6mt');
   if(legacy){
     const linked=next.scripts?.filter(s=>s.linkedScriptSourceId===ring.id&&s.linkedScriptSourceScriptId===legacy.id)||[];
     if(!linked.length||linked.some(s=>s.conditions.length!==1||s.conditions[0].leftId!=='@@local_rap'||s.conditions[0].barUpdates?.[0]?.value!=='50 * @level'))throw Error('Yüzük kaynağı değişti');
     const pool=ring.localVariables?.find(l=>l.id==='local_rap');
     if(!pool||next.bars?.some(b=>b.id==='bar_ferferi'))throw Error('Yüzük hakları belirsiz');
     const charges=Number(pool.replenishAmount||3);
     if(!Number.isSafeInteger(charges)||charges<1||!Number.isSafeInteger(Number(pool.value)))throw Error('Yüzük sayacı geçersiz');
     profile.ring={enabled:legacy.active!==false,charges,armor:50,legacy:true};
     next.bars!.push({id:'bar_ferferi',name:'Ferferi Reaction',currentValue:pool.value,mode:'resource',maxValue:String(charges),resetValue:String(charges),resetTrigger:'long-rest',color:'#98b5ff'});
     next.scripts=next.scripts?.filter(s=>!linked.includes(s));
     ring.scripts=ring.scripts?.filter(s=>s!==legacy);
     ring.localVariables=ring.localVariables?.filter(l=>l!==pool);
     const spend:CharacterAction={id:'ferferi-charge',name:'Reaction harca',mechanic:'ringSpend',requiresEquipped:true,combatOnly:true,description:'Son hak kullanıldığında doğal zırh sınırına kadar zırh yeniler.',cost:'',usageRemaining:'',manualOutcome:true,macros:[],effects:[],automation:{conditions:[],costs:[{kind:'bar',name:'Ferferi Reaction',targetId:'bar_ferferi',amount:1}],gains:[],statuses:[]}};
     ring.actions=[...ring.actions||[],spend];
   }
 }
 if(!profile.ring&&next.bars?.some(b=>b.id==='bar_ferferi')&&next.inventory?.some(i=>i.actions?.some(a=>a.mechanic==='ringSpend')))profile.ring={enabled:true,charges:3,armor:50};
 const stab=next.spells?.find(s=>s.id==='spell_mor3407ud1gty'&&s.name==='Cunning Stab')?.actions?.find(a=>a.id==='act_mor376ns4w1pw');
 if(stab&&!stab.mechanic&&!stab.automation&&stab.macros?.length===1&&stab.macros[0].formula==='5 * (@dex_mod + 1)'){
    stab.mechanic='stab';stab.manualOutcome=true;
    stab.automation={conditions:[],costs:[{kind:'bar',targetId:'bar_cap',amount:2,name:'Combat AP'}],gains:[],statuses:[]};
 }
 catalogOf([next],true);
 return next;
}
