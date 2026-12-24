import {test,expect} from '@playwright/test';

test('inventory unifies legacy items and supports editing, filters and economy on mobile',async({page})=>{
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 const sheet={id:'inv-test',userId:'inv-user',name:'Inventory Test',level:1,core:{raceId:'custom',customHP:50,classes:[],bonusPoints:0},economy:{gold:45},race:'Human',className:'Warrior',sendToSpreadsheet:false,
  generalItems:[{id:'k',name:'Gate Key',description:'A key',quantity:2,macros:[],status:'unequipped'}],
  inventory:[{id:'s',name:'Iron Sword',description:'Weapon',quantity:1,status:'equipped',equipped:true,macros:[],folderId:'w'}],
  inventoryFolders:[{name:'Equipment',id:'e'},{name:'Weapon',id:'w',parentId:'e'}]};
 await page.route('**/src/lib/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:`
  const u={uid:'inv-user',displayName:'Test'};
  export const authProvider={getUid:()=>u.uid,getDisplayName:()=>u.displayName,onAuthChange:f=>{f(u);return ()=>{}},signInWithGoogle:async()=>u};`}));
 await page.route('**/src/lib/firestore.ts',route=>route.fulfill({contentType:'application/javascript',body:`
  export * from './firestore.ts?inventoryOriginal';
  let sheet=${JSON.stringify(sheet)};
  export const getFirestore=async()=>null,loadCharacters=async()=>[sheet],loadFavorites=async()=>[],loadAdminAccess=async()=>({isAdmin:false}),loadUserProfiles=async()=>[],loadUserDiceSettings=async()=>({macros:[],webhookUrl:'',autoSend:false}),subscribeCharacterById=()=>()=>{},commitSheetEdit=async(c,id,edit)=>{sheet={...sheet,...edit.after};localStorage.setItem('testSaved',JSON.stringify(sheet));return sheet};
 `}));
 await page.route('**/src/lib/firestore.ts?inventoryOriginal',async route=>{
  const response=await route.fetch();
  const code=await response.text();
  await route.fulfill({response,body:code.replace('const app = getApps().length','return null;const app = getApps().length')});
 });
 await page.goto('./#tools/characters');
 const btn=(name:string)=>page.getByRole('button',{name,exact:true});
 await btn('Load Character Sheet').click({timeout:13000});
 await btn('Inventory').click();
 const desk=page.locator('.iv').first();
 await expect(desk.locator('article')).toHaveCount(2);
 await btn('Increase Gate Key').click();
 await expect(page.getByLabel('Quantity Gate Key')).toHaveValue('3');
 await desk.getByRole('button',{name:'Equipment',exact:true}).click();
 await expect(desk.locator('article')).toHaveCount(1);
 await btn('Add Item').click();
 await btn('Create Blank Item').click();
 const box=page.locator('.iv-window');
 await box.getByLabel('Item name').fill('Frost Gloves');
 await box.getByRole('button',{name:'Properties'}).click();
 await expect(box.getByLabel('Equipment slot')).toHaveValue('Gloves');
 await box.getByRole('button',{name:'Actions'}).click();
 await box.getByText('+ Add Action',{exact:true}).click();
 await expect(box.getByText('Edit action',{exact:true})).toBeVisible();
 await btn('Done').click();
 await page.setViewportSize({width:390,height:844});
 await expect(desk.getByText('Frost Gloves',{exact:true})).toBeVisible();
 expect(await desk.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
 await desk.getByRole('button',{name:'Economy',exact:true}).click();
 await btn('Add Account').click();
 await box.getByLabel('Name').fill('Bank');
 await btn('Confirm').click();
 await desk.getByRole('button',{name:'Transfer'}).first().click();
 await box.getByLabel('Amount').fill('10');await btn('Confirm').click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('testSaved')||'{}').economy?.gold)).toBe(35);
 expect(errors).toEqual([]);
});
