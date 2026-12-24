import {expect,it} from 'vitest';
import {type CharacterData,type CharacterInventoryItem} from '../types/character';
import {unifiedInventory,ensurePotionFolders,destination,slotFor,isPotionFolder,slots,pathOf} from './inventoryFolders';
import {actionHealth,itemDependencies,slotUsage} from './inventoryChecks';
import {executeAction,targets,type Sheet} from './actionBlueprint';
const base:CharacterInventoryItem={id:'p',name:'Elixir',description:'',status:'unequipped',quantity:3,macros:[],actions:[{
 id:'use',name:'Drink',description:'',cost:'',usageRemaining:'',automation:{costs:[],conditions:[],statuses:[],gains:[]}
}]};
it('keeps legacy IDs, category descendants, combos, links and favorites on repeat migration',()=>{
 const data=unifiedInventory({generalItems:[base],inventoryFolders:[{name:'Materials',id:'m',color:'red'},{id:'sub',name:'Crystal',parentId:'m',color:'blue'}],
 favoriteActions:['["generalItems","p","use"]'],combos:[{id:'1',name:'c',steps:[{source:'generalItems',entryId:'p',actionId:'use'}]}],
 statuses:[{id:'st',linkedStatusSourceType:'general-item',linkedStatusSourceId:'p'}]} as unknown as CharacterData);
 expect(unifiedInventory(data)).toEqual(data);
 expect(data.generalItems).toEqual([]);
 expect(data.inventory?.[0].id).toBe('p');
 expect(data.statuses?.[0].linkedStatusSourceType).toBe('inventory-item');
 expect(data.combos?.[0].steps[0].source).toBe('inventory');
 expect(data.favoriteActions).toEqual(['["inventory","p","use"]']);
 expect(pathOf(data.inventoryFolders!,'sub').map(x=>x.name)).toEqual(['Tools','Materials','Crystal']);
 const folders=ensurePotionFolders(data.inventoryFolders);
 expect(isPotionFolder(folders,destination(folders,'Potions'))).toBe(true);
 expect(itemDependencies(data,new Set(['p']))).toContain('c');
});
it('warns above ten rings and supports gloves, boots and custom limits',()=>{
 const rings=Array.from({length:11},(_,k)=>({...base,id:String(k),equipped:true,name:'Ring '+k}));
 expect(slotUsage(rings,[]).filter(x=>x.over)).toEqual([{name:'Ring',limit:10,used:11,over:true}]);
 expect(slotUsage(rings,[],[{name:'Ring',limit:null}])[0].over).toBe(false);
 for(const name of ['Gloves','Boots']){expect(slotFor({...base,name},[])).toBe(name);expect(slots.find(s=>s.name===name)?.limit).toBe(1)}
});
it('uses one dose on cast, keeps empty items, checks equipped and missing targets',()=>{
 const i={...structuredClone(base),consumable:true};
 const sheet:Sheet={bars:[],inventory:[i],generalItems:[],attributes:[],values:{},statuses:[],spells:[]};
 const run=()=>executeAction(sheet,'inventory','p','use').inventory[0];
 expect(run().quantity).toBe(2);
 i.actions![0].automation!.costs.push({kind:'item',name:'Elixir',targetId:'p',amount:1});
 expect(run().quantity).toBe(2);
 i.quantity=1;expect(run().quantity).toBe(0);
 expect(()=>executeAction({...sheet,inventory:[run()]},'inventory','p','use')).toThrow();
 i.requiresEquipped=true;expect(run).toThrow(/kuşan/);
 expect(actionHealth(i,i.actions![0],targets({...sheet,inventory:[]})).state).toBe('Broken');
});
