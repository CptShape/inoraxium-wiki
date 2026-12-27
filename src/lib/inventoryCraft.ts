import type {CharacterAction,CharacterInventoryItem as Item} from '../types/character';
import {emptyAutomation,isAutomation,isProduction,resolve,type Target} from './actionBlueprint';
import {inspectPlay} from './play';

export type Recipe={
  entry:Item; action:CharacterAction; index:number; key:string; product:Item;
};

// A recipe can live on the product itself or on a different piece of equipment.
// Resolve the output, never the option label or an item description.
export function inventoryRecipes(choices:Target[]){
  const result=new Map<string,Recipe[]>();
  for(const {gear:entry} of choices){
    if(!entry)continue;
    for(const action of entry.actions||[]){
      const plan=action.automation;
      if(!isProduction(action)||!isAutomation(plan)||action.spend&&action.mechanic!=='craftAmmo')continue;
      if(action.options&&!Array.isArray(action.options))continue;
      const options=action.options?.length?action.options:[undefined];
      options.forEach((option,index)=>{
        if(option?.gains&&!Array.isArray(option.gains))return;
        const seen=new Set<string>();
        for(const gain of [...plan.gains,...option?.gains||[]]){
          if(gain?.kind!=='item'||!(gain.amount>0)||typeof gain.name!=='string')continue;
          const product=resolve(gain,choices)?.gear;
          if(!product||product.accountKind||seen.has(product.id))continue;
          seen.add(product.id);
          const key=JSON.stringify([entry.id,action.id,index]);
          const recipe={entry,action,index,key,product};
          result.set(product.id,[...result.get(product.id)||[],recipe]);
        }
      });
    }
  }
  return result;
}

export function previewCraft(recipe:Recipe,choices:Target[],combat:boolean,quantity:number){
  const {entry,action,index,product}=recipe;
  const min=Math.max(1,action.spend?.min??1);
  const valid=Number.isSafeInteger(quantity)&&quantity>=min&&quantity<=1000000&&(!!action.spend||quantity===1);
  const costs=new Map<string,{name:string;amount:number;available:number}>();
  let play;
  try{
    play=inspectPlay(entry,action,choices,combat,{index,units:valid?quantity:min});
  }catch{
    // A broken imported option must not prevent other inventory cards from rendering.
    return {min,output:0,reason:'Geçersiz tarif. Üretim eylemini kontrol et.',costs:[],discount:false};
  }
  for(const cost of play.costs){
    const available=choices.find(t=>t.kind+':'+t.id===cost.key)?.base??0;
    costs.set(cost.key,{name:cost.name,available,amount:(costs.get(cost.key)?.amount||0)+cost.amount});
  }
  const output=play.plan?.gains.reduce((sum,r)=>sum+(r.kind==='item'&&resolve(r,choices)?.id===product.id?r.amount:0),0)??0;
  const reason=!valid?'Geçerli bir üretim adedi gir.':play.reason||
    (play.state!=='Ready'||!output||!Number.isSafeInteger(product.quantity+output)?'Tarifi ve stok miktarını kontrol et.':'');
  return {min,output,reason,costs:[...costs.values()],discount:!!play.action.materialCredit};
}

export function buildRecipe(product:Item,materials:{item:Item;amount:number}[],yieldCount:number):CharacterAction{
  const valid=(n:number)=>Number.isSafeInteger(n)&&n>=1&&n<=1000000;
  if(!materials.length||!valid(yieldCount)||materials.some(m=>!valid(m.amount)||m.item.id===product.id||m.item.accountKind)
    ||new Set(materials.map(m=>m.item.id)).size!==materials.length)throw Error('Malzemeleri ve miktarları kontrol et.');
  const stock=(item:Item,amount:number)=>({kind:'item' as const,targetId:item.id,name:item.name,amount});
  return {
    id:crypto.randomUUID(),name:'Craft',category:'Utility',mechanic:'craftAmmo',craftType:'basic',
    cost:'',description:'',usageRemaining:'',maxUsage:'',macros:[],effects:[],
    spend:{bar:'craft',min:1,label:'Üretim adedi'},
    automation:{...emptyAutomation(),costs:materials.map(m=>stock(m.item,m.amount)),gains:[stock(product,yieldCount)]},
  };
}
