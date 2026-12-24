import type {CharacterEntryFolder as Folder, CharacterInventoryItem as Item,CharacterData} from '../types/character';
export const slots=['Head','Body','Arms','Legs','Gloves','Boots','Main Hand','Off Hand','Necklace','Ring','Misc'].map(name=>({name,limit:name==='Misc'?null:name==='Ring'?10:1}));
export const roots=[
 {name:'Equipment',color:'#edae62',sub:['Weapon','Armor','Misc']},
 {name:'Consumable',color:'#63d59b',sub:['Potions','Throwable','Ammunition']},
 {name:'Tools',color:'#7cbbf4',sub:['Materials','Utility']},
 {name:'Important',color:'#cd9ffa',sub:['Quest','Documents & Keys']},
 {name:'Unimportant',color:'#94a3b8',sub:[]}
];
const is=(f:Folder,n:string)=>f.name.trim().toLowerCase()===n.toLowerCase();
export function coreFolder(f:Folder,folders:Folder[]){
 return roots.some(r=>!f.parentId?is(f,r.name):r.sub.some(n=>is(f,n))&&folders.some(p=>p.id===f.parentId&&!p.parentId&&is(p,r.name)));
}
export function ensurePotionFolders(folders:Folder[]=[]){
 const list=folders.map(f=>({...f}));
 const add=(name:string,parentId:string|null,color:string)=>{
   const old=list.find(f=>is(f,name)&&(f.parentId??null)===parentId)||
     list.find(f=>name==='Materials'&&is(f,name)&&!f.parentId||name==='Ammunition'&&is(f,'Cephane')&&f.parentId===parentId);
   if(old){old.parentId=parentId;old.name=name;return old.id}
   const base='default_inventory_'+name.toLowerCase().replace(/[^a-z]+/g,'_');
   let id=base;
   for(let i=2;list.some(f=>f.id===id);i++)id=base+'_'+i;
   list.push({id,name,parentId,color,hidden:false});
   return id;
 };
 for(const r of roots){
   const id=add(r.name,null,r.color);
   for(const sub of r.sub)add(sub,id,r.color);
 }
 return list;
}
export function pathOf(folders:Folder[],id?:string|null){
 const result:Folder[]=[];
 while(id){
   const f=folders.find(x=>x.id===id);
   if(!f||result.includes(f))break;
   result.unshift(f);id=f.parentId;
 }
 return result;
}
export function isPotionFolder(folders:Folder[],id?:string|null){
 const [root,child]=pathOf(folders,id);
 return !!(root&&child&&is(root,'Consumable')&&is(child,'Potions'));
}
export function destination(folders:Folder[],name:string){
 for(const r of roots){
   const root=folders.find(f=>!f.parentId&&is(f,r.name));
   if(root&&name===r.name)return root.id;
   if(root&&r.sub.includes(name))return folders.find(f=>f.parentId===root.id&&is(f,name))?.id;
 }
}
export function slotFor(item:Item,folders:Folder[]){
 if(item.slot)return item.slot;
 const n=item.name||'';
 if(/gloves|eldiven/i.test(n))return 'Gloves';
 if(/boots|çizme/i.test(n))return 'Boots';
 if(/\bring\b|yüzüğ|yüzük/i.test(n))return 'Ring';
 if(/kolye|necklace/i.test(n))return 'Necklace';
 if(/crown|helm|\(head\)/i.test(n))return 'Head';
 if(/\(arms\)|s\.a\.r\.m/i.test(n))return 'Arms';
 if(/legs/i.test(n))return 'Legs';
 const path=pathOf(folders,item.folderId);
 if(/\(body\)|armor$|tuniği/i.test(n)||path[1]?.name==='Armor')return 'Body';
 return path[1]?.name==='Weapon'?'Main Hand':'Misc';
}
export function canEquip(i:Item,folders:Folder[]){
 return !!(i.equipped||i.loveHurts||(i.equippable??(pathOf(folders,i.folderId)[0]?.name==='Equipment'||i.requiresEquipped||i.actions?.some(a=>a.requiresEquipped)||i.effects?.length||i.grantedTraits?.length)));
}
// Compatibility boundary for older exports, party handoffs and version restores.
export function unifiedInventory(c:CharacterData):CharacterData {
 const folders=ensurePotionFolders(c.inventoryFolders);
 const old=c.generalItems||[];
 const migrated=new Set(old.map(i=>i.id));
 if(!old.length)return {...c,inventoryFolders:folders};
 const items=c.inventory||[];
 // A duplicate from a stale export must not prevent the whole sheet from opening.
 if(migrated.size!==old.length||old.some(i=>items.some(x=>x.id===i.id)))return {...c,inventoryFolders:folders};
 const remap=(s:string)=>{try{
   const k=JSON.parse(s);
   if(Array.isArray(k)&&k[0]==='generalItems'&&migrated.has(k[1]))return JSON.stringify(['inventory',...k.slice(1)]);
 }catch{/* legacy pin */}return s};
 return {...c,inventoryFolders:folders,inventory:[...items,...old.map(i=>({...i,folderId:destination(folders,i.equipped?'Misc':'Unimportant')}))],generalItems:[],
   favoriteActions:c.favoriteActions?.map(remap),
   ...(c.playLayouts?{playLayouts:Object.fromEntries(Object.entries(c.playLayouts).map(([k,v])=>[k,v.map(remap)]))}:{}),
   combos:c.combos?.map(combo=>({...combo,steps:combo.steps.map(s=>s.source==='generalItems'&&migrated.has(s.entryId)?{...s,source:'inventory' as const}:s)})),
   statuses:c.statuses?.map(s=>s.linkedStatusSourceType==='general-item'&&migrated.has(s.linkedStatusSourceId||'')?{...s,linkedStatusSourceType:'inventory-item' as const}:s),
   scripts:c.scripts?.map(s=>s.linkedScriptSourceType==='general-item'&&migrated.has(s.linkedScriptSourceId||'')?{...s,linkedScriptSourceType:'inventory-item' as const}:s)};
}
