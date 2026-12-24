import type {CharacterBar, CharacterStatus} from '../types/character';
import {tagged} from './combatRules';

export function bladeClone(base:number):CharacterStatus {
  if(!Number.isSafeInteger(base)||base<10||base>50||base%10)throw Error('Klon taban hasarı geçersiz.');
  return {
    id:crypto.randomUUID(),name:'Vordigor · Klon (%'+(base*2)+')',tags:['Blade Clone','Equipment'],
    description:'Savaş sonunda kaybolur. '+(base>10?'18+ isabetle %'+((base-10)*2)+' gücünde klon oluştur.':'Son nesil.'),
    effects:[],duration:'1',durationType:'battle',durationEndBehavior:'delete',active:true,
    actions:['str','dex'].map(key=>({
      id:crypto.randomUUID(),name:key.toUpperCase()+' Attack',mechanic:'vordigor'+base,
      category:'Attack',description:'Kesme hasarı · '+key.toUpperCase()+' · Nesil gücü %'+(base*2),
      usageRemaining:'',cost:'2 AP',manualOutcome:true,
      macros:[{id:crypto.randomUUID(),name:'Attack',formula:'1d20 + @'+key+'_mod'},
        {id:crypto.randomUUID(),name:'Damage (Slash)',formula:(base/5)+' * (1 + 2 * @level_mod + @'+key+'_mod)',damage:{stat:key as 'str'|'dex',base:'@recommended * '+base+' / 50'}}],
      automation:{conditions:[],costs:[{kind:'bar',targetId:'bar_cap',name:'Combat AP',amount:2}],gains:[],statuses:[]}
    }))
  };
}

export function nextBlade(key?:string){
  if(key==='vordigor')return 50;
  return /^vordigor[2-5]0$/.test(key||'')?Number(key!.slice(-2))-10:0;
}

// Drinking and injecting a recipe install the same rules, with fresh action ids.
export function potionRules(status:CharacterStatus){
  const timed=(unit:CharacterStatus['durationType'],duration=1)=>{
    status.durationType=unit;
    status.duration=String(duration);
    status.durationEndBehavior='delete';
  };
  if(tagged(status,'Heightened Focus')){
    timed('minute',15);
    status.actions=[{
      id:crypto.randomUUID(),name:'Odak bonusu',mechanic:'focusDie',
      description:'Sonucu gördükten sonra saldırı, yetenek veya kurtarma zarına ekle.',
      cost:'',usageRemaining:'1',maxUsage:'1',replenishTrigger:'round',replenishAmount:'1',
      macros:[{id:crypto.randomUUID(),name:'Ek bonus',formula:'1d4'}],
      manualOutcome:true,automation:{conditions:[],costs:[],gains:[],statuses:[]}
    }];
  }
  if(tagged(status,'Situational Advantage')||tagged(status,'Situational Disadvantage')){
    status.actions=[{id:crypto.randomUUID(),name:'Sonraki zara hazırla',description:status.description,mechanic:'situationalDie',
      usageRemaining:'',cost:'',manualOutcome:true,automation:{conditions:[],costs:[],gains:[],statuses:[]}}];
  }
  if(tagged(status,'Stamina')&&tagged(status,'Short Rest Potion')){
    status.actions=[{id:crypto.randomUUID(),name:'Dayanıklılık',description:'Yorgunluk denemesi · Zar yerine 19 + CON MOD',mechanic:'staminaCheck',
      usageRemaining:'1',maxUsage:'1',cost:'',manualOutcome:true,macros:[{id:crypto.randomUUID(),name:'CON',formula:'19 + @con_mod'}],
      automation:{conditions:[],costs:[],gains:[],statuses:[]}}];
  }
  if(tagged(status,'Hour Potion'))timed('minute',60);
  if(tagged(status,'Short Rest Potion'))timed('short-rest');
  if(tagged(status,'Day Potion'))timed('long-rest');
  return status;
}

export function focusExpires(bars:CharacterBar[],statuses:CharacterStatus[],minutes:number){
  const count=statuses.filter(s=>tagged(s,'Heightened Focus')&&Number(s.duration)<=minutes).length;
  if(!count)return bars;
  return bars.map(b=>b.id==='bar_exhaustion'&&Number.isFinite(Number(b.currentValue))?
    {...b,currentValue:String(Math.min(Number(b.maxValue)||4,Number(b.currentValue)+count)),recoveryRests:0}:b);
}

export type Hit={armor:number;hp:number;id:string};
export const lastHit=(c:{bars?:CharacterBar[]})=>c.bars?.find(b=>b.lastHit)?.lastHit;
export function writeHit(bars:CharacterBar[],hit?:Hit){
  const owner=bars.find(b=>b.id==='bar_hp'||b.id==='hp')||bars[0];
  return bars.map(b=>{
    if(b===owner&&hit)return {...b,lastHit:hit};
    if(!b.lastHit)return b;
    const clean={...b};delete clean.lastHit;return clean;
  });
}
export function rememberHit(c:import('../types/character').CharacterData,armor:number,hp:number,track=false){
  if(!(armor+hp>0)||!track&&!c.inventory?.some(i=>i.equipped&&i.quantity>0&&i.actions?.some(a=>a.mechanic==='absorbLast')))return c;
  return {...c,bars:writeHit(c.bars||[],{armor,hp,id:crypto.randomUUID()})};
}

export function ringValues(values:Record<string,number>,bars:CharacterBar[],statuses:CharacterStatus[]){
  if(statuses.some(s=>tagged(s,'Ring Exhausted'))){
    values.bar_rap_current=0;
    values.ap_reaction=0;
  }
  if(statuses.some(s=>tagged(s,'Berserker')))values.ac=10;
  if(statuses.some(s=>tagged(s,'Phasing'))&&bars.some(b=>b.id==='bar_map')){
    // Current MAP is credited on cast, never on refresh.
    values.bar_map_reset=values.ap_movement;
    values.bar_map_max=values.ap_movement;
  }
}
