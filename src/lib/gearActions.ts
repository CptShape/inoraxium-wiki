import {effectiveTags,policyFor,type StatusPolicy} from './statusCatalog';
import type {CharacterAction,CharacterData,CharacterInventoryItem,CharacterStatus,CharacterGeneralItem} from '../types/character';
import {gearDisabled,tagged,tagsOf,infer} from './combatRules';
import type {BattleMessage,Operation} from './battleEventSchema';

export function makeBlightGear(text:string):CharacterGeneralItem{
 const description=text.trim();
 if(!description||description.length>1000)throw Error('Eşyanın etkisini yaz (1–1000 karakter).');
 const id=crypto.randomUUID(),name='Blight Forged';
 return {id,name,description,quantity:1,status:'unequipped',macros:[],actions:[{
   id:crypto.randomUUID(),name:'Uygula',description,cost:'0 AP',usageRemaining:'',manualOutcome:true,mechanic:'blightUse',
   resultText:'Hedefe Blight Forged uygula.',automation:{conditions:[],costs:[{kind:'item',name,targetId:id,amount:1}],gains:[],statuses:[]},
   battleEvent:[{label:'Hedef',limit:1,effects:[{kind:'status',status:{name,description,tags:['Disease','Debuff']}}]}]
 }]};
}
export function carriedStatus(name:string,description:string,tag:string,level=4):CharacterStatus{
 return {id:crypto.randomUUID(),name,description,tags:[tag,'Magic'],spellLevel:level,active:true,folderId:null,
  duration:'1',durationType:'battle',durationEndBehavior:'delete',effects:[]};
}
export function spellTransitions(action:CharacterAction,existing:CharacterStatus[],applied:CharacterStatus[]){
 const key=action.mechanic,discard:string[]=[];
 if(key==='overlook'){
   discard.push('Overlook','Intercept');
   applied.push({...carriedStatus('Marshall’s Overlook','Reload için 1 MAP harca.','Overlook'),durationType:'round',duration:'3'},
     carriedStatus('Yeşil mühür','Sıradaki turuna kadar görüşündeki projectile büyüyü vur.','Intercept'));
   action.triggerToken=applied.at(-1)!.id;
 }
 if(key==='vesselHide')applied.push(carriedStatus('Corpse Vessel · İçeride','Çıkmak için Corpse Vessel → Dışarı çık kullan.','Corpse Vessel'));
 if(key==='vesselExit'||key==='vesselBurst'){
   discard.push('Corpse Vessel','Corpse Critical');
   applied.push(carriedStatus('Corpse Vessel · Kritik','İlk saldırın kritik olur.','Corpse Critical'));
 }
 if(action.forcedCritical)discard.push('Corpse Critical');
 return existing.filter(s=>!discard.some(t=>tagged(s,t)));
}
export const hasPlague=(c:CharacterData)=>c.spells?.some(s=>!s.locked&&s.passive==='schizophrenicPlague');
export const mentalThreat=(ops:Operation[],policies?:Record<string,StatusPolicy>)=>ops.some(op=>op.spell&&op.status&&
 effectiveTags([...tagsOf(op.status),...infer(op.status.name)],policyFor(op.status,policies).p).some(t=>['Scared','Fear','Charm','Charmed','Mad','Hypnosis','Mind Control'].includes(t)));
export function plagueMessage(original?:{row:string;stamp:number;effects:Operation[]}):BattleMessage{
 return {title:'Schizophrenic Plague',text:'Fear, Charm, Mad, Hypnosis veya Mind Control denemesi · Büyü sahibini ve sınıfını seç.',
   groups:[{label:'Büyü sahibi',limit:1,attempt:original,effects:[{kind:'status',mechanic:'plague',status:{name:'Büyüyü kontrol et'}}]}]};
}
export function interceptMessage(token:string):BattleMessage{
 return {title:'Marshall’s Overlook · Havada vur',text:'Görüşündeki projectile büyüyü ve bir mermi seç. Yeni turunda mühür sona erer.',
 groups:[{label:'Mühürlü silah',limit:1,token,effects:[{kind:'status',mechanic:'intercept',status:{name:'Projectile durdur'}}]}]};
}
export function smallChamber(c:CharacterData){
 const gun=c.inventory?.find(i=>i.equipped&&i.quantity>0&&!gearDisabled(i,c.statuses)&&i.actions?.some(a=>a.mechanic==='smallChamber'));
 const action=gun?.actions?.find(a=>a.mechanic==='smallChamber');
 const ammo=(action?.options||[]).flatMap(o=>{
  const item=c.inventory?.find(i=>i.id===o.costs?.find(r=>r.kind==='item')?.targetId);
  return item&&item.quantity>0?[item]:[];
 });
 return {gun,action,ammo};
}
export function interceptShot(c:CharacterData,token:string|undefined,itemId:string|undefined){
 if(!token||!c.statuses?.some(s=>s.id===token&&tagged(s,'Intercept')))throw Error('Yeşil mühür sona erdi.');
 const {gun,action,ammo}=smallChamber(c);
 const bullet=ammo.find(i=>i.id===itemId);
 if(!gun||!action||!(Number(action.usageRemaining)>0))throw Error('Küçük hazne boş veya tüfek kullanılamıyor.');
 if(!bullet)throw Error('Geçerli bir mermi seç.');
 const inventory=c.inventory!.map(i=>i===bullet?{...i,quantity:i.quantity-1}:i===gun?
  {...i,actions:i.actions!.map(a=>a===action?{...a,usageRemaining:String(Number(a.usageRemaining)-1)}:a)}:i);
 const bars=c.bars?.map(b=>b.id==='bar_smoke'?{...b,currentValue:String(Math.min(5,Number(b.currentValue)+1))}:b);
 return {sheet:{...c,inventory,bars},name:bullet.name};
}
export function boundSword(i:CharacterInventoryItem,immune=false){
 return !immune&&!!(i.equipped&&i.loveHurts?.bound);
}
export function equipUpdate(item:CharacterInventoryItem,next:CharacterInventoryItem,immune=false){
 if(item.bound&&item.equipped&&(!next.equipped||next.quantity<1))return item;
 if(!item.loveHurts)return next;
 if(boundSword(item,immune)&&(!next.equipped||next.quantity<1))return item;
 if(!item.equipped&&next.equipped)return {...next,loveHurts:{...item.loveHurts,bound:true,whip:false}};
 return next;
}
export function swordUpdate(item:CharacterInventoryItem,a:CharacterAction):CharacterInventoryItem{
 const blade=item.loveHurts;
 if(!blade)return item;
 switch(a.mechanic){
  case 'temptingRay':return {...item,loveHurts:{...blade,charges:blade.charges-(a.chargeSpend||0)}};
  case 'lustCharge':return {...item,loveHurts:{...blade,charges:Math.min(10,blade.charges+1)}};
  case 'loveMode':return {...item,loveHurts:{...blade,whip:!blade.whip}};
  case 'freeBlade':return {...item,loveHurts:{...blade,bound:false}};
  default:return item;
 }
}
export function checkCurse(items:CharacterInventoryItem[],id:string,score:number){
 return items.map(i=>i.id===id&&i.loveHurts?{...i,loveHurts:{...i.loveHurts,bound:score<31}}:i);
}
export const isDaria=(c:CharacterData)=>c.tags?.includes('Daria')||/^daria(?:\s|$)/i.test(c.name||'');
export function whipTarget(source:CharacterData,target:CharacterData){
 return isDaria(target)||isDaria(source)&&(target.tags?.includes('Gideon')||/^gideon(?:\s|$)/i.test(target.name||''));
}
export const sigilClasses=['Cleric','Paladin','Cüce','Hexenkommissar'];
export const sigilAdvantage=(c:CharacterData)=>sigilClasses.some(t=>c.tags?.includes(t));
