import {describe,it,expect} from 'vitest';
import {statusCategories,statusRoots,statusDestination,statusCategory,statusColor,unassignedStatus} from './statusCategories';

describe('status categories',()=>{
 const folders=statusCategories([
   {id:'old',name:'Nerf',color:'#aa2222'},
   {id:'leaf',name:'Poison',parentId:'old',color:'#5500aa'},
   {id:'legacy',name:'Sex',color:'#ff00dd'},
   {id:'custom',name:'Guild',color:'#918277'},
 ]);
 it('resolves legacy names without changing IDs and keeps custom roots',()=>{
   expect(statusCategories(folders)).toEqual(folders);
   expect(statusRoots(folders).map(f=>f.name)).toEqual(['Passive','Buff','Debuff','Special','Intimacy','Guild']);
   expect(statusDestination(folders,'nerf')).toBe('old');
   expect(statusDestination(folders,'Sex')).toBe('legacy');
   expect(statusCategory(folders,'leaf').name).toBe('Debuff');
   expect(statusCategory(folders,'missing')).toBe(unassignedStatus);
   expect(statusCategory([{id:'loop',name:'Test',color:'#ffffff',parentId:'loop'}],'loop')).toBe(unassignedStatus);
 });
 it('uses the specified RGB palette and recognizes old inherited colors',()=>{
   expect([...statusCategories(),unassignedStatus].map(f=>statusColor({},f))).toEqual(
     ['#ffff00','#00ff00','#ff0000','#0000ff','#ff00ff','#00ffff']);
   const folder=statusCategory(folders,'old');
   for(const color of ['#AA2222','#f59e0b','#22c55e'])expect(statusColor({color},folder)).toBe('#ff0000');
   expect(statusColor({color:'#0af526'},folder)).toBe('#0af526');
   expect(statusColor({color:'#22c55e',customColor:true},folder)).toBe('#22c55e');
   expect(statusColor({color:'#123456',customColor:false},folder)).toBe('#ff0000');
 });
});
