import {describe,expect,it} from 'vitest';
import type {CharacterInventoryItem as Item} from '../types/character';
import {emptyAutomation,executeAction,targets,type Sheet} from './actionBlueprint';
import {buildRecipe,inventoryRecipes,previewCraft} from './inventoryCraft';

function item(id:string,quantity:number):Item{
  return {id,name:id,quantity,description:'',status:'unequipped',macros:[],actions:[]};
}
function workshop(){
  const frame=item('frame',1), tools=item('tools',9), one=item('one',0), two=item('two',0);
  const cost={kind:'item' as const,name:tools.name,targetId:tools.id,amount:2};
  const options=[one,two].map(i=>({
    label:i.name,costs:[cost],gains:[{...cost,targetId:i.id,name:i.name,amount:1}],
  }));
  frame.actions=[{id:'craft',name:'Workshop',cost:'',usageRemaining:'',description:'',options,
    mechanic:'craftAmmo',spend:{label:'Quantity',bar:'craft',min:1},automation:emptyAutomation()}];
  const sheet:Sheet={inventory:[frame,tools,one,two],statuses:[],spells:[],generalItems:[],bars:[],attributes:[],values:{},
    features:[{name:'Discipline',id:'d',description:'',group:'Engineer',rule:'toolDiscipline',effects:[],discount:10}]};
  return {sheet,frame,tools,one,two};
}

describe('Inventory crafting',()=>{
  it('resolves by product ID across equipment options and agrees with Play when batching',()=>{
    const {sheet,two}=workshop();
    two.name='one';
    const choices=targets(sheet),recipes=inventoryRecipes(choices);
    expect([...recipes.keys()]).toEqual(['one','two']);
    const [r]=recipes.get('two')!;
    expect(r.index).toBe(1);
    const plan=previewCraft(r,choices,false,5);
    expect(plan).toMatchObject({output:5,reason:'',costs:[{amount:9,available:9}],discount:true});
    const paid=executeAction(sheet,'inventory',r.entry.id,r.action.id,1,r.index,5);
    expect(paid.inventory.map(i=>i.quantity)).toEqual([1,0,0,5]);
    expect(sheet.inventory.map(i=>i.quantity)).toEqual([1,9,0,0]);
  });
  it('preserves the material credit across single crafts and rejects an unaffordable batch',()=>{
    const {sheet}=workshop();
    const choices=targets(sheet),[r]=inventoryRecipes(choices).get('one')!;
    for(const n of [0,-1,1.5,NaN,6])expect(previewCraft(r,choices,false,n).reason).toBeTruthy();
    expect(()=>executeAction(sheet,'inventory','frame','craft',1,0,6)).toThrow();
    for(let i=0;i<5;i++)Object.assign(sheet,executeAction(sheet,'inventory','frame','craft',1,0,1));
    expect(sheet.inventory.map(i=>i.quantity)).toEqual([1,0,5,0]);
    expect(sheet.talentState?.credit?.tools).toBe(0);
  });
  it('crafts a zero-stock consumable from multiple materials without spending the product',()=>{
    const {sheet,one,tools,two}=workshop();
    two.quantity=1;one.consumable=true;
    const action=buildRecipe(one,[{item:tools,amount:2},{item:two,amount:1}],3);
    one.actions=[action];
    const choices=targets(sheet),recipes=inventoryRecipes(choices).get('one')!;
    expect(recipes).toHaveLength(2);
    expect(previewCraft(recipes[1],choices,false,2).reason).toMatch(/two/);
    const paid=executeAction(sheet,'inventory','one',action.id,1,0,1);
    expect(paid.inventory.map(i=>i.quantity)).toEqual([1,7,3,0]);
    expect(paid.resolvedAction.resultText).toContain('one ×3');
    expect(()=>buildRecipe(one,[{item:one,amount:1}],1)).toThrow();
  });
  it('ignores ordinary rewards, repairs and description text, and respects equipment requirements',()=>{
    const {sheet,frame,one}=workshop();
    one.description='Craft with 2 tools';
    const action=buildRecipe(one,[{item:frame,amount:1}],1);
    frame.actions=[{...action,craftType:'repair'},{...action,mechanic:undefined,craftType:undefined}];
    expect(inventoryRecipes(targets(sheet)).size).toBe(0);
    frame.actions=[{...action,requiresEquipped:true}];
    const choices=targets(sheet);
    expect(previewCraft(inventoryRecipes(choices).get('one')![0],choices,false,1).reason).toMatch(/kuşan/);
  });
});
