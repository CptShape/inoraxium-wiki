import type {CharacterBar,CharacterData,CharacterStatus} from '../types/character';

export const bloodDefaults={enabled:true,weak:31,dizzy:22,extreme:15,critical:8,weakMod:1,strongMod:2,firstAP:1,secondAP:2,firstMove:25,secondMove:50,dc:11,carry:false};
export type BloodConfig=typeof bloodDefaults;
export type RingConfig={enabled:boolean;armor:number;charges:number;legacy?:boolean};
export type Personal={blood?:BloodConfig;ring?:RingConfig};
export function bloodState(p:Personal|undefined,bars:CharacterBar[]=[]){
 const config=p?.blood,bar=bars.find(b=>b.id==='bar_blood');
 if(!config?.enabled||!bar)return;
 const n=Math.max(0,Number(bar.currentValue)||0);
 const stage=!n?5:n<=config.critical?4:n<=config.extreme?3:n<=config.dizzy?2:n<=config.weak?1:0;
 const mod=stage===1||stage===2&&config.carry?config.weakMod:stage===3||stage===4?config.strongMod:0;
 const ap=stage===2?config.firstAP:stage===3||stage===4?config.secondAP:0;
 const movement=stage===2?config.firstMove:stage===3||stage===4?config.secondMove:0;
 const next=[config.weak,config.dizzy,config.extreme,config.critical,0][stage];
 const label=['Healthy','Slight Weakness','Dizzy','Extreme Weakness','Organ Failure','Unconscious'][stage];
 const dc=stage===4?Math.max(1,config.dc-n):0;
 const effects=[mod?'MOD −'+mod:'',ap?'C.AP −'+ap:'',movement?'M.AP −%'+movement:'',dc?'Tur sonu DC '+dc:'',stage===5?'Baygın':''].filter(Boolean).join(' · ')||'Ceza yok';
 return {stage,label,dc,mod,ap,movement,next,n,effects};
}
export function bloodCheck(p:Personal|undefined,bars:CharacterBar[]|undefined,statuses:CharacterStatus[],die:()=>number){
 const dc=bloodState(p,bars)?.dc;
 if(!dc||statuses.some(s=>s.active!==false&&s.tags?.includes('Unconscious')))return;
 const roll=die(),failed=roll<dc;
 const message='Organ Failure · d20 '+roll+' / DC '+dc+(failed?' · Baygın':' · Başarılı');
 const unconscious:CharacterStatus={id:crypto.randomUUID(),name:'Unconscious',tags:['Unconscious','Debuff','Blood Collapse'],duration:'-',durationType:'custom',description:message,effects:[],active:true};
 return {message,status:failed?unconscious:undefined};
}
export function collapsed(c:Pick<CharacterData,'bars'|'core'|'statuses'>){
 return bloodState(c.core,c.bars)?.stage===5||!!c.statuses?.some(s=>s.active!==false&&s.tags?.includes('Blood Collapse'));
}
export function validBlood(b:BloodConfig,max:number){
 return [b.weak,b.dizzy,b.extreme,b.critical,b.weakMod,b.strongMod,b.firstAP,b.secondAP,b.firstMove,b.secondMove,b.dc].every(n=>Number.isSafeInteger(n)&&n>=0)
   &&max>b.weak&&b.weak>b.dizzy&&b.dizzy>b.extreme&&b.extreme>b.critical&&b.critical>0&&b.firstMove<=100&&b.secondMove<=100&&b.dc>0;
}
export function thresholdsFor(b:BloodConfig):[number,string][]{
 return [b.weak,b.dizzy,b.extreme,b.critical,0].map(n=>[n,bloodState({blood:b},[{id:'bar_blood',name:'Blood',maxValue:'40',currentValue:String(n)}])?.effects||'']);
}
