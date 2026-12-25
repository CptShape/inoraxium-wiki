import { expect, test, type Page } from '@playwright/test';
import { newSystem } from '../../src/lib/characterSystems';
import { deleteApp, initializeApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocs, getFirestore, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';

test.skip(process.env.BATTLE_TEST_EMULATOR !== '1','Start the demo-tracked-battles Firestore emulator and set BATTLE_TEST_EMULATOR=1.');

const characters = [
  {id:'elara',statuses:[{name:'Tools of Banishment',tags:['Tools of Banishment'],duration:'3',durationType:'round',active:true,id:'tools',effects:[],description:''}],name:'Elara Vane',race:'Elf',className:'Arcanist',visibility:'public',sendToSpreadsheet:false,mainAttributes:[{id:'wis',name:'WIS',value:'14'}],
    spells:[{id:'bolt',name:'Ice bolt',description:'Long instructions',level:1,resourceCost:'',usageRemaining:'',totalUsage:'',
      actions:[{id:'cast',name:'Cast',description:'',cost:'',usageRemaining:'',category:'Attack',
        macros:[{id:'hit',name:'Attack',formula:'1d20'},{id:'damage',name:'Damage (Sound)',formula:'120'},{id:'strong',name:'Damage+ (Sound)',formula:'455'}],
        automation:{conditions:[],costs:[{kind:'bar',targetId:'bar_cap',name:'Combat AP',amount:1}],gains:[],statuses:[]}}]}],
    inventory:[{id:'coat',name:'Mithral İplikli Diplomat Tuniği',equipped:true,quantity:1,description:'',status:'',macros:[],
      battleStart:[{id:'mithral',kind:'choice',label:'Time',options:[
        {label:'Night',bonus:{reaction:2,advantage:true}},{label:'Day',bonus:{reaction:1,initiative:2}}]}]}],
    skills:[{id:'initiative',name:'Initiative',value:'3'}],bars:[
      {id:'bar_cap',name:'Combat AP',currentValue:'3',maxValue:'4',mode:'resource',resetValue:'4',resetTrigger:'turn-end'},
      {id:'bar_focus',name:'Focus',currentValue:'3',maxValue:'',mode:'resource',resetValue:'7',resetTrigger:'battle-end'},
      {id:'bar_map',name:'Movement AP',currentValue:'5',maxValue:'6'},
      {id:'bar_rap',name:'Reaction AP',currentValue:'2',maxValue:'2'},
    ]},
  {id:'goblin',tags:['Kanıbozuk','Zehir taşıyıcı'],name:'Mire Goblin',race:'Goblin',className:'Scout',visibility:'private',sendToSpreadsheet:false,mainAttributes:[{id:'wis',name:'WIS',value:'10'}],bars:[
    {id:'bar_cap',name:'Combat AP',currentValue:'2',maxValue:'3'},
    {id:'bar_map',name:'Movement AP',currentValue:'4',maxValue:'4'},
    {id:'bar_rap',name:'Reaction AP',currentValue:'1',maxValue:'1'},
  ]},
  {id:'kaldor',name:'Kaldor Flint',race:'Dwarf',className:'Vanguard',visibility:'public',bars:[{id:'bar_focus',name:'Focus',currentValue:'1',maxValue:'',mode:'resource',resetValue:'5',resetTrigger:'battle-end'}],mainAttributes:[{id:'wis',name:'WIS',value:'12'}]},
];

async function useEmulator(page: Page, uid: string, name: string, viewOwner = uid) {
  page.on('pageerror', error => { throw error; });
  const diagnostics: string[] = [];
  const app = initializeApp({projectId:'demo-tracked-battles'},'seed-'+uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub:uid}});
  const fixtures = characters.map(character => ({...character,id:uid+'-'+character.id,userId:uid}));
  try {
    await Promise.all(fixtures.map(character => setDoc(doc(db,'characters',character.id),character)));
  } finally { await deleteApp(app); }
  page.on('console', message => { if (message.type()==='error') diagnostics.push(message.text()); });
  page.on('requestfailed', request => diagnostics.push(request.url() + ' ' + request.failure()?.errorText));
  await page.route('**/src/lib/auth.ts',route=>route.fulfill({contentType:'application/javascript',body:`
    const user={uid:${JSON.stringify(uid)},displayName:${JSON.stringify(name)},email:null};
    export const authProvider={getUid:()=>user.uid,getDisplayName:()=>user.displayName,
      onAuthChange:cb=>{cb(user);return ()=>{};},signInWithGoogle:async()=>user};
  `}));
  await page.route('**/src/lib/firestore.ts',route=>route.fulfill({contentType:'application/javascript',body:`
    export * from './firestore.ts?battleOriginal';
    export const loadCharacters=async()=>${JSON.stringify(viewOwner===uid ? fixtures :
      [{...characters[0],id:viewOwner+'-elara',userId:viewOwner}])};
    export const loadFavorites=async()=>[];
    export const loadAdminAccess=async()=>({isAdmin:false});
    export const loadUserProfiles=async()=>[];
    export const loadUserDiceSettings=async()=>({macros:[],webhookUrl:'',autoSend:false});
  `}));
  await page.route('**/src/lib/firestore.ts?battleOriginal',async route => {
    const response = await route.fetch();
    const code = await response.text();
    const start = code.indexOf('const app = getApps().length');
    const end = code.indexOf('const db = fbGetFirestore(app);',start);
    const sdkUrl = code.match(/import\("([^"]*firebase_firestore\.js[^"]*)"\)/)?.[1];
    if (start < 0 || end < 0 || !sdkUrl) throw Error('Expected Vite-transformed Firebase initializer');
    const initialize = 'const app = initializeApp({projectId:"demo-tracked-battles"},' + JSON.stringify('battle-test-'+uid) + ');';
    const connect = 'const sdk = await import(' + JSON.stringify(sdkUrl) + '); const db = fbGetFirestore(app);' +
      'sdk.connectFirestoreEmulator(db,"127.0.0.1",8087,{mockUserToken:{sub:' + JSON.stringify(uid) + '}});';
    await route.fulfill({response,body:code.slice(0,start)+initialize+connect+code.slice(end+'const db = fbGetFirestore(app);'.length)});
  });
  await page.goto('http://127.0.0.1:5178/inoraxium-wiki/#tools/battle-tracker');
  await expect(page.getByRole('heading',{name:'Battle Tracker',exact:true}),diagnostics.join('\n')).toBeVisible({timeout:10000})
    .catch(error => { throw Error(error.message + '\n' + diagnostics.join('\n')); });
}

test('roster changes categories without granting the system DM a private sheet', async ({page,request})=>{
  const key=crypto.randomUUID(), uid='category-dm-'+key, owner='category-owner-'+key;
  const projectId='demo-tracked-battles';
  const seed=await request.patch('http://127.0.0.1:8087/v1/projects/'+projectId+'/databases/(default)/documents/adminUsers/'+owner,
    {headers:{Authorization:'Bearer owner'},data:{fields:{}}});
  expect(seed.ok()).toBe(true);
  const app=initializeApp({projectId},owner), db=getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub:owner}});
  try {
    const sheet=doc(db,'characters',key), summary=doc(db,'characterCategories',key);
    await setDoc(doc(db,'characterSystems',key),{...newSystem(key,'Realm'),dmIds:[uid]});
    await setDoc(sheet,{userId:owner,systemId:key,name:'Hidden archer',visibility:'private',notes:'Private sheet notes'});
    await setDoc(summary,{systemId:key,name:'Hidden archer',category:null});
    await useEmulator(page,uid,'DM');
    await page.goto('#tools/characters');
    await page.getByRole('combobox',{name:'Category for Hidden archer'}).selectOption('npc');
    await expect.poll(async()=>(await getDocFromServer(sheet)).data()?.category).toBe('npc');
    await expect(page.locator('.roster-select').filter({hasText:'Hidden archer'})).toHaveCount(0);
    expect((await getDocFromServer(summary)).data()).toEqual({name:'Hidden archer',category:'npc',systemId:key});
    await page.locator('.roster-select').filter({hasText:'Elara Vane'}).click();
    await page.getByRole('combobox',{name:'Global category'}).selectOption('player');
    await expect.poll(async()=>(await getDocFromServer(doc(db,'characters',uid+'-elara'))).data()?.category).toBe('player');
    await page.getByRole('button',{name:'NPC',exact:true}).click();
    await expect(page.getByRole('combobox',{name:'Category for Hidden archer'})).toHaveValue('npc');
    await expect(page.locator('.roster-select')).toHaveCount(0);
  } finally {await deleteApp(app)}
});

test('public lobby, private additions, initiative and live DM transfer', async ({browser},info)=>{
  const owner=await browser.newPage({viewport:{width:1440,height:960}});
  const observer=await browser.newPage({viewport:{width:1440,height:960}});
  const marker=Date.now().toString(36);
  const auditApp=initializeApp({projectId:'demo-tracked-battles'},'audit-'+marker);
  const auditDb=getFirestore(auditApp);
  connectFirestoreEmulator(auditDb,'127.0.0.1',8087,{mockUserToken:{sub:'jon-'+marker}});
  try {
    test.setTimeout(90000);
    const title='The Siege of Rimegate '+marker;
    await useEmulator(owner,'mara-'+marker,'Mara');
    await useEmulator(observer,'jon-'+marker,'Jon');
    owner.setDefaultTimeout(9000);
    const listed = observer.locator('.battle-tile').filter({has:observer.getByText(title,{exact:true})});
    await expect(observer.locator('.battle-list')).toBeAttached();
    await expect(observer.getByText('Loading battles…')).toHaveCount(0);
    const existingBattles = await listed.count();
    await owner.getByRole('button',{name:'New Battle'}).click();
    await owner.getByLabel('Battle name').fill(title);
    await owner.getByRole('button',{name:'Create Battle'}).click();
    await expect(listed).toHaveCount(existingBattles+1);
    await listed.first().click();
    await expect(owner.getByRole('button',{name:'Make Jon the DM'})).toBeVisible();
    await owner.getByRole('button',{name:'Add Character'}).click();
    await owner.getByRole('textbox',{name:'Search characters'}).fill('goblin');
    await owner.getByRole('button',{name:/Mire Goblin/}).click();
    await owner.getByRole('button',{name:'Add instances',exact:true}).first().click();
    await owner.getByLabel('Number of instances').fill('3');
    await owner.screenshot({path:info.outputPath('add-character.png')});
    await owner.getByRole('dialog').getByRole('button',{name:'Add instances',exact:true}).last().click();
    await expect(owner.getByRole('row').filter({hasText:'Mire Goblin 1'})).toBeVisible();
    await expect(observer.getByText('Mire Goblin 1')).toHaveCount(0);
    await owner.getByRole('button',{name:'Add Character'}).click();
    await owner.getByRole('textbox',{name:'Search characters'}).fill('Elara');
    await owner.getByRole('button',{name:/Elara Vane/}).click();
    await owner.getByRole('button',{name:'Add to battle'}).click();
    for (const character of ['Elara Vane','Mire Goblin 1','Mire Goblin 2']) {
      await owner.getByLabel('Status for '+character).selectOption(character.endsWith('2')?'stunned':'fighting');
      await expect(observer.getByText(character,{exact:true})).toBeVisible();
    }
    await owner.getByRole('button',{name:'Roll initiative for Elara Vane'}).click({button:'right'});
    await owner.getByRole('button',{name:'Advantage',exact:true}).click();
    await owner.getByText('Night',{exact:true}).click();
    await owner.getByRole('button',{name:'Initiative at ve başla'}).click();
    const result=owner.getByRole('button',{name:'Reroll initiative for Elara Vane'});
    await result.click();
    await expect(result).toHaveAttribute('title',/d20: \d+, \d+ · kept/);
    await expect(observer.locator('.bt-chat li')).toHaveCount(2);
    await expect(owner.getByRole('row').filter({hasText:'Elara Vane'}).getByRole('meter',{name:'Reaction AP'})).toHaveAttribute('value','2');
    await expect(owner.getByLabel('Elara Vane Reaction AP')).toHaveValue('4');
    await expect(result).toHaveAttribute('title',/WIS 2 · Initiative 3/);
    await expect(observer.getByRole('row').filter({hasText:'Elara Vane'}).locator('td').nth(4)).toHaveText(await result.innerText());
    await owner.getByRole('button',{name:'Start Turn'}).click();
    await expect(observer.getByRole('row').filter({hasText:'Elara Vane'})).toHaveAttribute('aria-current','true');
    await expect(observer.getByRole('row').filter({hasText:'Elara Vane'}).getByRole('meter',{name:'Combat AP'})).toHaveAttribute('value','3');
    const goblinObserver = observer.getByRole('row').filter({hasText:'Mire Goblin 1'});
    const goblinOwner = owner.getByRole('row').filter({hasText:'Mire Goblin 1'});
    await expect(goblinObserver.locator('.battle-ap-control')).toHaveAttribute('data-available','false');
    await expect(goblinObserver.getByRole('meter',{name:'Combat AP'})).toHaveAttribute('value','1');
    await expect(goblinObserver.locator('.battle-ap-bar').first()).toHaveText('??C');
    const auditBattles=await getDocs(query(collection(auditDb,'trackedBattles'),where('name','==',title)));
    const activeBattle=auditBattles.docs.sort((a,b)=>b.data().createdAt-a.data().createdAt)[0];
    const publicRows=await getDocs(query(collection(activeBattle.ref,'combatants'),where('publicRow','==',true),where('schemaVersion','==',3)));
    const instance=publicRows.docs.find(row=>row.data().name==='Mire Goblin 1')!;
    expect(instance.data()).not.toHaveProperty('ap');
    const restrictedAp=doc(instance.ref,'details','ap');
    await expect(getDocFromServer(restrictedAp)).rejects.toMatchObject({code:'permission-denied'});
    await expect(getDocFromServer(doc(instance.ref,'details','sheet'))).rejects.toMatchObject({code:'permission-denied'});
    const visibility=async(name:string,field:string,mode:string)=>{
      await owner.getByRole('button',{name:'Settings for '+name}).click();
      const dialog=owner.getByRole('dialog');
      await dialog.getByLabel(field,{exact:true}).selectOption(mode);
      await expect(dialog.getByLabel(field,{exact:true})).toHaveValue(mode);
      await dialog.getByRole('button',{name:'Done'}).click();
    };
    await visibility('Mire Goblin 1','Action Points','hidden');
    await expect(goblinOwner.locator('.battle-ap-control')).toHaveAttribute('data-available','true');
    await expect(getDocFromServer(restrictedAp)).rejects.toMatchObject({code:'permission-denied'});
    await visibility('Mire Goblin 1','Action Points','revealed');
    await expect(goblinObserver.getByRole('meter',{name:'Combat AP'})).toHaveAttribute('value','2');
    expect((await getDocFromServer(restrictedAp)).data()?.ap.combat.current).toBe(2);
    await owner.getByLabel('Mire Goblin 1 Combat AP').fill('1');
    await owner.getByLabel('Mire Goblin 1 Combat AP').press('Enter');
    await expect(goblinObserver.locator('.battle-ap-control')).toHaveAttribute('data-available','true');
    await expect(goblinObserver.getByRole('meter',{name:'Combat AP'})).toHaveAttribute('value','1');
    await expect(owner.getByLabel('Mire Goblin 2 Combat AP')).toHaveValue('2');
    await owner.getByText('Savaş geçmişi',{exact:true}).click();
    await owner.getByRole('dialog').getByRole('button',{name:'Geri al'}).first().click();
    await expect(owner.getByLabel('Mire Goblin 1 Combat AP')).toHaveValue('2');
    await owner.keyboard.press('Escape');
    await owner.getByLabel('Mire Goblin 1 Combat AP').fill('1');
    await owner.getByLabel('Mire Goblin 1 Combat AP').press('Enter');
    await visibility('Mire Goblin 1','Action Points','default');
    await expect(goblinObserver.locator('.battle-ap-control')).toHaveAttribute('data-available','false');
    await owner.getByRole('button',{name:'Mire Goblin 1',exact:true}).click();
    await expect(owner.getByRole('region',{name:'Mire Goblin 1 character sheet'}).getByRole('heading',{name:'Mire Goblin 1',exact:true})).toBeVisible();
    await owner.getByLabel('Elara Vane · neutral').click();
    await owner.getByText('🔴 Enemy',{exact:true}).click();
    await expect(owner.getByLabel('Elara Vane · enemy')).toBeVisible();
    await owner.getByRole('button',{name:'Roll an attribute'}).click();
    await owner.getByLabel('Roll mode').selectOption('adv');
    await owner.getByLabel('Extra modifier').fill('5');
    await owner.getByRole('button',{name:'Roll d20'}).click();
    await expect(owner.locator('.battle-roll-result')).toContainText(/d20 \[\d+, \d+\].*\+ 5/);
    await owner.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
    await expect(observer.locator('.bt-chat')).toContainText('WIS');
    const instanceSheet = owner.getByRole('region',{name:'Mire Goblin 1 character sheet'});
    await instanceSheet.getByRole('button',{name:'Attributes',exact:true}).click();
    await instanceSheet.getByRole('button',{name:'Bars',exact:true}).click();
    await instanceSheet.getByRole('textbox',{name:'Current Combat AP',exact:true}).fill('3');
    await expect(instanceSheet.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
    await expect(instanceSheet.getByText('Savaşta kayıtlı')).toBeVisible();
    await expect(owner.getByLabel('Mire Goblin 1 Combat AP')).toHaveValue('3');
    await expect(owner.getByLabel('Mire Goblin 2 Combat AP')).toHaveValue('2');
    await owner.getByRole('button',{name:'Close character sheet'}).click();
    await owner.getByRole('button',{name:'Elara Vane',exact:true}).click();
    const linkedSheet = owner.getByRole('region',{name:'Elara Vane character sheet'});
    await linkedSheet.getByRole('button',{name:'Cast',exact:true}).click();
    await expect(observer.locator('.bt-chat')).toContainText(/Attack \d+ · Hasar 120/);
    await expect(observer.locator('.bt-chat')).not.toContainText('Long instructions');
    await linkedSheet.getByRole('button',{name:'Attributes',exact:true}).click();
    await linkedSheet.getByRole('button',{name:'Bars',exact:true}).click();
    await linkedSheet.getByRole('textbox',{name:'Current Combat AP',exact:true}).fill('1');
    await expect(linkedSheet.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
    await expect(observer.getByRole('row').filter({hasText:'Elara Vane'}).getByRole('meter',{name:'Combat AP'})).toHaveAttribute('value','1');
    await owner.getByRole('button',{name:'Close character sheet'}).click();
    await owner.getByRole('button',{name:'Add Character'}).click();
    await owner.getByRole('button',{name:'Quick Character',exact:true}).click();
    await owner.getByLabel('Name',{exact:true}).fill('Quick Knight');
    await owner.getByLabel('Armor Class (AC)').fill('16');
    await owner.getByLabel('Armor Type').selectOption('4');
    await owner.getByRole('spinbutton',{name:'Armor',exact:true}).fill('6');
    await owner.getByRole('spinbutton',{name:'HP',exact:true}).fill('24');
    await owner.getByLabel('STR',{exact:true}).fill('18');
    await owner.getByRole('button',{name:'Add Quick Character'}).click();
    await owner.getByLabel('Status for Quick Knight').selectOption('stunned');
    const knight = observer.getByRole('row').filter({hasText:'Quick Knight'});
    await expect(knight.locator('.battle-armor-caption')).toContainText('AC ?');
    const quick=owner.getByRole('row').filter({hasText:'Quick Knight'});
    const change=async(field:string,input:string)=>{
      await quick.getByRole('button',{name:field+' for Quick Knight'}).click();
      await owner.getByLabel('New value or change').fill(input);
      await owner.getByRole('button',{name:'Apply',exact:true}).click();
      await expect(owner.getByRole('dialog')).toHaveCount(0);
    };
    await change('HP','-4');
    await expect(quick.getByRole('meter',{name:'HP'})).toHaveAttribute('value','20');
    await change('HP','+1');
    await expect(quick.getByRole('meter',{name:'HP'})).toHaveAttribute('value','21');
    await change('Armor','3');
    await change('AC','19');
    await expect(quick.locator('.battle-armor-caption')).toContainText('AC 19');
    await quick.getByRole('button',{name:'AC for Quick Knight'}).click();
    const acDialog=owner.getByRole('dialog');
    await expect(acDialog).toContainText('AC +3');
    await acDialog.getByText('Remove',{exact:true}).click();
    await acDialog.getByText('Delete entire status?').click();
    await expect(acDialog).toContainText('AC statuses · 0');
    await acDialog.getByText('Cancel').click();
    await visibility('Quick Knight','HP','hidden');
    await expect(quick.getByRole('meter',{name:'HP'})).toHaveAttribute('value','21');
    const quickRow=(await getDocs(query(collection(activeBattle.ref,'combatants'),where('publicRow','==',true),where('schemaVersion','==',3)))).docs.find(d=>d.data().name==='Quick Knight')!;
    expect(quickRow.data()).not.toHaveProperty('vitals');
    await expect(getDocFromServer(doc(quickRow.ref,'details','hp'))).rejects.toMatchObject({code:'permission-denied'});
    for (const field of ['AC','Armor Type','Armor','HP']) await visibility('Quick Knight',field,'revealed');
    await expect(knight.getByRole('meter',{name:'HP'})).toHaveAttribute('value','21');
    await expect(knight.getByRole('meter',{name:'Armor'})).toHaveAttribute('value','3');
    await quick.getByText('Quick Knight').click();
    await owner.getByRole('button',{name:'Roll an attribute'}).click();
    await expect(owner.getByRole('dialog').getByRole('combobox',{name:'Attribute',exact:true})).toContainText('STR (+4)');
    await owner.keyboard.press('Escape');
    await owner.getByRole('button',{name:'Close character sheet'}).click();
    await expect(knight.locator('.battle-armor-caption')).toContainText('AC 16');
    await expect(knight.locator('.battle-armor-type[data-encumbered=true] i[data-filled=true]')).toHaveCount(3);
    await expect(knight.getByRole('meter',{name:'Armor'})).toHaveAttribute('max','6');
    await expect(knight.getByRole('meter',{name:'HP'})).toHaveAttribute('max','24');
    const resolve=owner.getByRole('dialog');
    const attackLog=observer.locator('.bt-chat button').filter({hasText:'Ice bolt'});
    await owner.locator('.bt-chat button').filter({hasText:'Ice bolt'}).click({button:'right'});
    const spellDetails=owner.getByRole('dialog',{name:'Büyü detayları'});
    await expect(spellDetails).toContainText('Long instructions');
    await expect(spellDetails).toContainText('Combat AP');
    await expect(spellDetails).toContainText('Ice bolt');
    await spellDetails.getByRole('button',{name:'Close dialog'}).click();
    await attackLog.click();
    await observer.getByRole('dialog').getByRole('button',{name:'Quick Knight'}).click();
    await observer.getByRole('dialog').getByText('Devam').click();
    await observer.getByRole('button',{name:'Kombo · Hasar 455 Ses'}).click();
    await observer.getByText('DM onayına gönder').click();
    const pending=owner.locator('.bt-chat button').filter({hasText:'İncele'});
    await expect(pending).toContainText('Elara Vane · Ice bolt');
    const message=(await getDocs(collection(activeBattle.ref,'results'))).docs.find(d=>d.data().proposal)!;
    await expect(updateDoc(message.ref,{applied:'Quick Knight',revision:message.data().revision+1})).rejects.toMatchObject({code:'permission-denied'});
    await expect(updateDoc(message.ref,{groups:[],revision:message.data().revision+1})).rejects.toMatchObject({code:'permission-denied'});
    await expect(quick.locator('.battle-hp')).toContainText('21');
    await pending.click();
    await expect(resolve.getByRole('button',{name:'Kombo · Hasar 455 Ses'})).toHaveAttribute('aria-pressed','true');
    await resolve.getByText('Uygula',{exact:true}).click();
    await expect(observer.locator('.bt-chat')).toContainText('Quick Knight · Uygulandı');
    await expect(getDocFromServer(doc(activeBattle.ref,'receipts',message.id))).rejects.toMatchObject({code:'permission-denied'});
    await expect(quick.getByRole('combobox')).toHaveValue('stunned');
    await owner.locator('.bt-chat button').filter({hasText:'Geri al'}).click();
    await resolve.getByRole('button',{name:'Geri al'}).click();
    await expect(attackLog).toContainText('Hedef seç');
    const manual=owner.locator('.bt-chat button').filter({hasText:'WIS'});
    await manual.click();
    await resolve.getByLabel('Hedef grubu').fill('Dostlar');
    await resolve.getByLabel('Etki',{exact:true}).selectOption('heal');
    await resolve.getByLabel('Miktar',{exact:true}).fill('2');
    await resolve.getByText('Hedef grubu ekle').click();
    await resolve.getByLabel('Etki',{exact:true}).last().selectOption('status');
    await resolve.getByLabel('Statü adı').fill('Spell Shield');
    await resolve.getByRole('spinbutton',{name:'AC değişimi'}).fill('-2');
    await resolve.getByText('Kaydet ve hedef seç').click();
    await resolve.getByRole('button',{name:'Quick Knight'}).click();
    await resolve.getByRole('button',{name:'Elara Vane'}).click();
    await resolve.getByText('Seçimim bitti').click();
    await expect(resolve.getByRole('button',{name:'Quick Knight'})).toBeDisabled();
    await resolve.getByRole('button',{name:'Mire Goblin 1'}).click();
    await resolve.getByText('Seçimim bitti').click();
    await resolve.getByRole('button',{name:'Uygula'}).click();
    await expect(quick.getByRole('meter',{name:'HP'})).toHaveAttribute('value','23');
    await expect(manual).toContainText('Uygulandı');
    await owner.getByRole('button',{name:'Mire Goblin 1',exact:true}).click();
    const shieldSheet=owner.getByRole('region',{name:'Mire Goblin 1 character sheet'});
    await expect(owner.locator('.pending-effects')).toContainText('Üzerinde büyü kullanıldığında');
    await expect(shieldSheet.locator('.desk-condition').filter({hasText:'Spell Shield'})).toContainText('Long Rest');
    await shieldSheet.getByRole('button',{name:'Open statuses'}).click();
    await shieldSheet.getByRole('button',{name:'Edit Spell Shield',exact:true}).click();
    await expect(shieldSheet.getByPlaceholder('Status name',{exact:true})).toHaveValue('Spell Shield');
    await owner.getByRole('button',{name:'Close character sheet'}).click();
    await attackLog.click();
    await observer.getByRole('dialog').getByRole('button',{name:'Mire Goblin 1'}).click();
    await expect(observer.getByText('Spell Shield harca')).toBeVisible();
    await observer.getByRole('button',{name:'Yine de uygula',exact:true}).click();
    await observer.getByText('Devam').click();
    await observer.getByText('DM onayına gönder').click();
    await pending.click();
    await expect(resolve.getByText('Uygula',{exact:true})).toBeDisabled();
    await resolve.getByText('Spell Shield harca',{exact:true}).click();
    await resolve.getByText('Uygula',{exact:true}).click();
    const blocked=owner.locator('.bt-chat button').filter({hasText:'büyü engellendi'});
    await blocked.click();
    await resolve.getByRole('button',{name:'Geri al'}).click();
    await expect(attackLog).toContainText('Hedef seç');
    await manual.click();
    await resolve.getByRole('button',{name:'Geri al'}).click();
    await expect(manual).toContainText('Hedef seç');
    let firstDice='';
    const bolt=owner.locator('.bt-chat button').filter({hasText:'Ice bolt'});
    for(let turn=0;turn<2;turn++){
      await bolt.click();
      await resolve.getByRole('button',{name:'Mire Goblin 1'}).click();
      await expect(resolve).toContainText('Tools of Banishment · Kanıbozuk');
      await expect(resolve).toContainText('Uygula ile ikinci d20 atılır');
      await resolve.getByText('Devam').click();
      await resolve.getByText('Uygula',{exact:true}).click();
      const visibleResult=observer.locator('.bt-chat li').filter({hasText:'Ice bolt'});
      await expect(visibleResult).toContainText(/Avantaj · \[\d+, \d+\]/);
      const dice=(await visibleResult.innerText()).match(/\[\d+, \d+\]/)![0];
      if(turn===0)firstDice=dice;
      else expect(dice).toBe(firstDice);
      await bolt.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(attackLog).toContainText('Hedef seç');
    }
    const dmApp=initializeApp({projectId:'demo-tracked-battles'},'scorch-'+marker);
    const dmDb=getFirestore(dmApp);
    connectFirestoreEmulator(dmDb,'127.0.0.1',8087,{mockUserToken:{sub:'mara-'+marker}});
    try{
      const source=publicRows.docs.find(row=>row.data().name==='Elara Vane')!;
      await setDoc(doc(dmDb,'trackedBattles',activeBattle.id,'results','scorch-test'),{
        row:source.id,name:'Elara Vane',author:'mara-'+marker,time:serverTimestamp(),revision:0,title:'Purifying Scorch',text:'Hasar 10 Holy',
        groups:[{label:'Koni',effects:[{kind:'damage',amount:10,type:'Holy',spell:true,mechanic:'scorch'}]}]
      });
    }finally{await deleteApp(dmApp);}
    const scorch=owner.locator('.bt-chat button').filter({hasText:'Purifying Scorch'});
    await scorch.click();
    await resolve.getByRole('button',{name:'Mire Goblin 1',exact:true}).click();
    await resolve.getByRole('button',{name:'Quick Knight',exact:true}).click();
    const poisoned=resolve.locator('fieldset').filter({hasText:'Mire Goblin 1 · Purifying Scorch'});
    const ordinary=resolve.locator('fieldset').filter({hasText:'Quick Knight · Purifying Scorch'});
    await expect(poisoned.getByRole('button',{name:/×3/})).toHaveAttribute('aria-pressed','true');
    await expect(ordinary.getByRole('button',{name:/×1/})).toHaveAttribute('aria-pressed','true');
    await poisoned.getByRole('button',{name:/×1/}).click();
    await ordinary.getByRole('button',{name:/×3/}).click();
    await resolve.getByText('Seçimim bitti').click();
    await expect(poisoned.getByRole('button',{name:/×1/})).toHaveAttribute('aria-pressed','true');
    await expect(ordinary.getByRole('button',{name:/×3/})).toHaveAttribute('aria-pressed','true');
    await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
    await expect(scorch).toContainText('Mire Goblin 1 · ×1');
    await expect(scorch).toContainText('Quick Knight · ×3');
    await scorch.click();
    await resolve.getByRole('button',{name:'Geri al'}).click();
    const cleanseApp=initializeApp({projectId:'demo-tracked-battles'},'cleanse-'+marker);
    const cleanseDb=getFirestore(cleanseApp);
    connectFirestoreEmulator(cleanseDb,'127.0.0.1',8087,{mockUserToken:{sub:'mara-'+marker}});
    try{
      const targetRef=doc(cleanseDb,'trackedBattles',activeBattle.id,'combatants',instance.id,'details','sheet');
      const current=(await getDocFromServer(targetRef)).data()!.character;
      const conditions=[
        {id:'low-spell',name:'Low spell',spellLevel:3},
        {id:'high-spell',name:'High spell',spellLevel:4},
        {id:'poison-effect',name:'Poison effect',tags:['Poison']},
        {id:'manual-effect',name:'Manual effect'}
      ].map(s=>({...s,active:true,duration:'1',durationType:'battle',description:'Test',effects:[]}));
      await updateDoc(targetRef,{'character.statuses':[...(current.statuses||[]),...conditions]});
      const source=publicRows.docs.find(row=>row.data().name==='Elara Vane')!;
      await setDoc(doc(cleanseDb,'trackedBattles',activeBattle.id,'results','cleanse-test'),{
        row:source.id,name:'Elara Vane',author:'mara-'+marker,time:serverTimestamp(),revision:0,title:'Poxigor Bioknight’s Bless',text:'Heal 10',
        groups:[{label:'Hedef',limit:1,effects:[{kind:'heal',amount:10,spell:true,mechanic:'cleanse'}]}]
      });
      const cleanse=owner.locator('.bt-chat button').filter({hasText:'Poxigor Bioknight'});
      await cleanse.click();
      await resolve.getByRole('button',{name:'Mire Goblin 1',exact:true}).click();
      const low=resolve.getByRole('checkbox',{name:/Low spell/});
      const high=resolve.getByRole('checkbox',{name:/High spell/});
      const poison=resolve.getByRole('checkbox',{name:/Poison effect/});
      const manualEffect=resolve.getByRole('checkbox',{name:/Manual effect/});
      await expect(low).toBeChecked();
      await expect(high).not.toBeChecked();
      await expect(poison).toBeChecked();
      await expect(manualEffect).not.toBeChecked();
      await low.uncheck();
      await high.check();
      await resolve.getByText('Devam').click();
      await expect(low).not.toBeChecked();
      await expect(high).toBeChecked();
      await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
      await expect(cleanse).toContainText('2 statü kaldırıldı');
      const remaining=(await getDocFromServer(targetRef)).data()!.character.statuses.map((s:any)=>s.id);
      expect(remaining).toContain('low-spell');
      expect(remaining).not.toContain('high-spell');
      expect(remaining).not.toContain('poison-effect');
      expect(remaining).toContain('manual-effect');
      await cleanse.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(cleanse).toContainText('Hedef seç');
      const restored=(await getDocFromServer(targetRef)).data()!.character.statuses.map((s:any)=>s.id);
      expect(restored).toEqual(expect.arrayContaining(conditions.map(s=>s.id)));
      await updateDoc(targetRef,{'character.statuses':current.statuses||[]});
    }finally{await deleteApp(cleanseApp);}
    const commandApp=initializeApp({projectId:'demo-tracked-battles'},'command-'+marker);
    const commandDb=getFirestore(commandApp);
    connectFirestoreEmulator(commandDb,'127.0.0.1',8087,{mockUserToken:{sub:'mara-'+marker}});
    try{
      const source=publicRows.docs.find(row=>row.data().name==='Elara Vane')!;
      await setDoc(doc(commandDb,'trackedBattles',activeBattle.id,'results','command-test'),{
        row:source.id,name:'Elara Vane',author:'mara-'+marker,time:serverTimestamp(),revision:0,title:'Command Bad-blood',text:'WIS DC 100',
        groups:[{label:'Hedefler',effects:[{kind:'status',spell:true,mechanic:'command',save:{stat:'wis',dc:100},status:{name:'Command Bad-blood'}}]}]
      });
      const command=owner.locator('.bt-chat button').filter({hasText:'Command Bad-blood'});
      await command.click();
      await resolve.getByRole('button',{name:'Mire Goblin 1',exact:true}).click();
      await resolve.getByRole('button',{name:'Quick Knight',exact:true}).click();
      await expect(resolve).toContainText('Kanıbozuk · Doğrudan diz çöker');
      const manual=resolve.getByRole('checkbox',{name:'Ölümcül hasta olarak uygula'});
      await expect(manual).not.toBeChecked();
      await manual.check();
      await resolve.getByText('Seçimim bitti').click();
      await expect(manual).toBeChecked();
      await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
      await expect(command).toContainText('Mire Goblin 1 · Diz çöktü');
      await expect(command).toContainText('Quick Knight · Diz çöktü');
      const quickDoc=doc(commandDb,'trackedBattles',activeBattle.id,'combatants',quickRow.id,'details','sheet');
      const result=(await getDocFromServer(quickDoc)).data()!.character;
      expect(result.tags||[]).not.toContain('Ölümcül hasta');
      expect(result.statuses.some((s:any)=>s.name==='Command Bad-blood')).toBe(true);
      await command.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(command).toContainText('Hedef seç');
      await setDoc(doc(commandDb,'trackedBattles',activeBattle.id,'results','silver-test'),{
        row:source.id,name:'Elara Vane',author:'mara-'+marker,time:serverTimestamp(),revision:0,title:'Silver Test',text:'Hasar 10 Slash / Kanıbozuk ×2 20 Slash',
        groups:[{label:'Hedef',limit:1,alternative:'Kanıbozuk ×2',alternativeTargetTag:'Kanıbozuk',effects:[{kind:'damage',amount:10,type:'Slash'}],combo:[{kind:'damage',amount:20,type:'Slash'}]}]
      });
      const silver=owner.locator('.bt-chat button').filter({hasText:'Silver Test'});
      await silver.click();
      const doubled=resolve.getByRole('button',{name:/Kanıbozuk ×2 · Hasar/});
      const normal=resolve.getByRole('button',{name:/Normal · Hasar/});
      await resolve.getByRole('button',{name:'Mire Goblin 1',exact:true}).click();
      await expect(doubled).toHaveAttribute('aria-pressed','true');
      await normal.click();
      await resolve.getByRole('button',{name:'Devam'}).click();
      await expect(normal).toHaveAttribute('aria-pressed','true');
      await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
      await expect(silver).toContainText('Mire Goblin 1 · Normal');
      await silver.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(silver).toContainText('Hedef seç');
      await silver.click();
      await resolve.getByRole('button',{name:'Quick Knight',exact:true}).click();
      await expect(normal).toHaveAttribute('aria-pressed','true');
      await doubled.click();
      await resolve.getByRole('button',{name:'Devam'}).click();
      await expect(doubled).toHaveAttribute('aria-pressed','true');
      await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
      await expect(silver).toContainText('Quick Knight · Kanıbozuk ×2');
      await silver.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(silver).toContainText('Hedef seç');
      await setDoc(doc(commandDb,'trackedBattles',activeBattle.id,'results','fighter-test'),{
        row:source.id,name:'Elara Vane',author:'mara-'+marker,time:serverTimestamp(),revision:0,title:'Blade test',text:'Attack 50',
        groups:[{label:'Hedef',limit:1,effects:[{kind:'damage',attack:50,amount:1,mechanic:'performative'}]}]
      });
      const blade=owner.locator('.bt-chat button').filter({hasText:'Blade test'});
      await blade.click();
      await resolve.getByRole('button',{name:'Quick Knight',exact:true}).click();
      await resolve.getByRole('button',{name:'Devam'}).click();
      await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
      const linkedSilence=owner.locator('.bt-chat button').filter({hasText:'Performative Fighter · Silence'});
      await linkedSilence.click();
      await expect(resolve.getByRole('button',{name:'Uygula',exact:true})).toBeDisabled();
      await resolve.getByRole('button',{name:'Başarısız · 1 tur Silence'}).click();
      await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
      await expect(linkedSilence).toContainText('Uygulandı');
      expect((await getDocFromServer(quickDoc)).data()!.character.statuses.at(-1).tags).toContain('Silence');
      await linkedSilence.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(linkedSilence).toContainText('Karar ver');
      await blade.click();
      await resolve.getByRole('button',{name:'Geri al'}).click();
      await expect(linkedSilence).toHaveCount(0);
      await updateDoc(quickDoc,{'character.resistances':[{id:'resistance_poison',name:'Poison',value:'immune'}]});
      await setDoc(doc(commandDb,'trackedBattles',activeBattle.id,'results','immune-test'),{
        row:source.id,name:'Elara Vane',author:'mara-'+marker,time:serverTimestamp(),revision:0,title:'Immunity test',text:'Mixed effects',
        groups:[{label:'Hedef',limit:1,effects:[
          {kind:'status',status:{name:'Green cloud',tags:['Poison']}},
          {kind:'status',status:{name:'Slow',tags:['Debuff']}}
        ]}]
      });
      const immunity=owner.locator('.bt-chat button').filter({hasText:'Immunity test'});
      const warning=owner.getByRole('dialog',{name:'Statü bağışıklığı'});
      for(const block of [true,false]){
        await immunity.click();
        await resolve.getByRole('button',{name:'Quick Knight',exact:true}).click();
        await resolve.getByRole('button',{name:'Devam'}).click();
        await resolve.getByRole('button',{name:'Uygula',exact:true}).click();
        await expect(warning).toContainText('Poison bağışıklığı');
        await warning.getByRole('button',{name:block?'Statüyü engelle':'Yine de uygula'}).click();
        await expect(immunity).toContainText('Quick Knight');
        if(block)await expect(immunity).toContainText('Green cloud engellendi (Poison bağışıklığı)');
        const names=(await getDocFromServer(quickDoc)).data()!.character.statuses.map((s:any)=>s.name);
        expect(names.includes('Green cloud')).toBe(!block);
        expect(names).toContain('Slow');
        await immunity.click();
        await resolve.getByRole('button',{name:'Geri al'}).click();
        await expect(immunity).toContainText('Hedef seç');
      }
      await updateDoc(quickDoc,{'character.resistances':result.resistances||[]});
    }finally{await deleteApp(commandApp);}


    await expect(quick.getByRole('meter',{name:'HP'})).toHaveAttribute('value','21');
    await expect(quick.getByRole('meter',{name:'Armor'})).toHaveAttribute('value','3');
    await owner.getByRole('button',{name:'Elara Vane',exact:true}).click();
    await owner.getByRole('region',{name:'Elara Vane character sheet'}).getByRole('button',{name:'Attributes',exact:true}).click();
    await owner.getByRole('region',{name:'Elara Vane character sheet'}).getByRole('button',{name:'Bars',exact:true}).click();
    await owner.getByRole('button',{name:'Next Turn'}).click();
    await expect(owner.getByRole('row').filter({hasText:'Mire Goblin 1'})).toHaveAttribute('aria-current','true');
    await expect(owner.getByRole('region',{name:'Elara Vane character sheet'}).getByRole('textbox',{name:'Current Combat AP',exact:true})).toHaveValue('4');
    const linkedAfterTurn = await getDocFromServer(doc(auditDb,'characters','mara-'+marker+'-elara'));
    expect(linkedAfterTurn.data()?.bars.find((bar:{id:string})=>bar.id==='bar_cap').currentValue).toBe('4');
    expect(linkedAfterTurn.data()?.bars.find((bar:{id:string})=>bar.id==='bar_focus').currentValue).toBe('3');
    await owner.getByRole('button',{name:'Close character sheet'}).click();
    await owner.getByLabel('Mire Goblin 1 Combat AP').fill('1');
    await owner.getByLabel('Mire Goblin 1 Combat AP').press('Enter');
    await expect(owner.getByLabel('Mire Goblin 1 Combat AP')).toHaveValue('1');
    await owner.getByRole('button',{name:'Elara Vane',exact:true}).click();
    await owner.getByRole('button',{name:'Next Turn'}).click();
    await expect(owner.getByLabel('Mire Goblin 1 Combat AP')).toHaveValue('3');
    await expect(owner.getByLabel('Mire Goblin 2 Combat AP')).toHaveValue('2');
    await owner.getByText('Savaş geçmişi',{exact:true}).click();
    await owner.getByRole('dialog').getByRole('button',{name:'Geri al'}).first().click();
    await expect(owner.getByLabel('Mire Goblin 1 Combat AP')).toHaveValue('1');
    await expect(goblinOwner).toHaveAttribute('aria-current','true');
    await owner.keyboard.press('Escape');
    await owner.getByRole('button',{name:'Next Turn'}).click();
    await expect(owner.getByLabel('Mire Goblin 1 Combat AP')).toHaveValue('3');
    await owner.getByRole('button',{name:'Close character sheet'}).click();
    await owner.getByRole('button',{name:'Add Character'}).click();
    await owner.getByRole('textbox',{name:'Search characters'}).fill('Kaldor');
    await owner.getByRole('button',{name:/Kaldor Flint/}).click();
    await owner.getByRole('button',{name:'Add to battle'}).click();
    await owner.getByRole('button',{name:'Remove Kaldor Flint'}).click();
    await expect(owner.getByRole('button',{name:'Remove Kaldor Flint'})).toHaveCount(0);
    expect((await getDocFromServer(doc(auditDb,'characters','mara-'+marker+'-kaldor'))).data()?.bars[0].currentValue).toBe('5');
    await expect(goblinOwner.getByRole('button',{name:'Settings for Mire Goblin 1'})).toBeVisible();
    await expect(owner.getByText(/A linked sheet is unavailable/)).toHaveCount(0);
    await owner.getByRole('button',{name:'Roll initiative for Mire Goblin 3'}).click();
    await expect(owner.locator('.bt-chat')).toContainText('Mire Goblin 3');
    await expect(observer.locator('.bt-chat')).not.toContainText('Mire Goblin 3');
    await expect(getDocs(collection(activeBattle.ref,'dmResults'))).rejects.toMatchObject({code:'permission-denied'});
    await owner.screenshot({path:info.outputPath('encounter.png')});
    await owner.setViewportSize({width:390,height:844});
    expect(await owner.locator('.battle-table-wrap').evaluate(el=>el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
    await expect(goblinOwner.getByRole('button',{name:'Settings for Mire Goblin 1'})).toBeVisible();
    await owner.screenshot({path:info.outputPath('mobile.png')});
    await owner.getByRole('button',{name:'Make Jon the DM'}).click();
    await owner.getByRole('button',{name:'Make Jon DM',exact:true}).click();
    await expect(observer.getByRole('button',{name:'Add Character'})).toBeVisible();
    await expect(observer.getByRole('button',{name:'Mire Goblin 3',exact:true})).toBeVisible();
    await expect(owner.getByText('Mire Goblin 3',{exact:true})).toHaveCount(0);
    await expect(owner.getByRole('button',{name:'Add Character'})).toHaveCount(0);
    await observer.getByRole('button',{name:'Battles',exact:true}).click();
    await observer.screenshot({path:info.outputPath('lobby.png')});
    await listed.first().click();
    await expect(observer.getByRole('button',{name:'Make Mara the DM'})).toBeVisible();
    await observer.getByRole('button',{name:'Make Mara the DM'}).click();
    await observer.getByRole('button',{name:'Make Mara DM',exact:true}).click();
    await owner.getByLabel('Status for Quick Knight').selectOption('downed');
    await resolve.getByRole('spinbutton',{name:'Başarı',exact:true}).fill('2');
    await resolve.getByRole('combobox').selectOption('success');
    await resolve.getByText('Downed durumuna geçir').click();
    await expect(quick.getByRole('combobox')).toHaveValue('downed');
    for(let step=0;step<4;step++){
      if(await quick.getAttribute('aria-current')==='true') break;
      await owner.getByRole('button',{name:'Next Turn'}).click();
    }
    await expect(quick).toHaveAttribute('aria-current','true');
    await expect(quick).toContainText('✓ 3/3');
    await expect(quick.getByRole('combobox')).toHaveValue('downed');
    await expect(observer.locator('.bt-chat')).toContainText('Quick Knight · Death Save');
    await owner.getByRole('button',{name:'Delete battle'}).click();
    await owner.getByRole('button',{name:'Confirm deletion'}).click();
    await expect(owner.getByText('Battle deleted.',{exact:true})).toBeVisible();
    expect((await getDocFromServer(activeBattle.ref)).exists()).toBe(false);
    const linkedAfterBattle = await getDocFromServer(doc(auditDb,'characters','mara-'+marker+'-elara'));
    expect(linkedAfterBattle.data()?.bars.find((bar:{id:string})=>bar.id==='bar_focus').currentValue).toBe('7');
  } finally {
    await Promise.all([owner.close(),observer.close(),deleteApp(auditApp)]);
  }
});

test('two open sheets preserve independent bar edits and reflect remote changes',async({browser})=>{
  const a=await browser.newPage(), b=await browser.newPage(), viewer=await browser.newPage();
  const uid='sync-'+Date.now();
  try {
    for (const tab of [a,b]) {
      await useEmulator(tab,uid,'Player');
      await tab.goto('http://127.0.0.1:5178/inoraxium-wiki/#tools/characters');
      await tab.getByRole('button',{name:'Load Character Sheet'}).click();
      await tab.getByRole('button',{name:'Attributes',exact:true}).click();
      await tab.getByRole('button',{name:'Bars',exact:true}).click();
      await expect(tab.getByRole('button',{name:/^(Save|Load)$/})).toHaveCount(0);
    }
    const cap=(p:Page)=>p.getByLabel('Current Combat AP',{exact:true});
    const rap=(p:Page)=>p.getByLabel('Current Reaction AP',{exact:true});
    await Promise.all([cap(a).fill('1'),rap(b).fill('4')]);
    for (const tab of [a,b]) {
      await expect(cap(tab)).toHaveValue('1');
      await expect(rap(tab)).toHaveValue('4');
    }
    await useEmulator(viewer,uid+'-viewer','Viewer',uid);
    await viewer.goto('http://127.0.0.1:5178/inoraxium-wiki/#tools/characters');
    await viewer.getByRole('button',{name:'Load Character Sheet'}).click();
    await viewer.getByRole('button',{name:'Play',exact:true}).click();
    const meter = viewer.locator('.desk-meter').filter({hasText:'Reaction AP'});
    await expect(meter).toContainText('4');
    await expect(viewer.locator('.combat-mode')).toBeDisabled();
    await rap(a).fill('3');
    await expect(meter).toContainText('3');
    await expect(rap(b)).toHaveValue('3');
    await a.getByRole('button',{name:'Character',exact:true}).click();
    await a.getByRole('button',{name:'Play',exact:true}).click();
    await a.getByText('Modifier Breakdown',{exact:true}).click();
    await expect(a.locator('.play-utilities')).toContainText('WIS MOD');
    await a.getByText('Version History',{exact:true}).click();
    await a.locator('.play-utilities').getByRole('button',{name:/· bars/}).first().click();
    await a.getByRole('button',{name:'Bu sürümü geri yükle'}).click();
    await expect(rap(b)).toHaveValue('4');
    await expect(viewer.getByText('Version History')).toHaveCount(0);
    for (const tab of [a,viewer]) await tab.getByRole('button',{name:'Combo',exact:true}).click();
    await a.getByRole('button',{name:'Yeni combo'}).click();
    await a.getByLabel('Combo adı').fill('Opening');
    await a.getByRole('button',{name:'Oluştur',exact:true}).click();
    await a.getByRole('dialog').getByText('Bitti').click();
    await expect(viewer.getByRole('article',{name:'Opening'})).toBeVisible();
    await expect(viewer.getByRole('button',{name:'Yeni combo'})).toHaveCount(0);
    await expect(viewer.getByTitle('Adım ekle')).toHaveCount(0);
  } finally { await a.close(); await b.close(); await viewer.close(); }
});

test('DM migrates old public vitals and keeps hidden AP private',async({page,request})=>{
  const uid='old-'+Date.now();
  const app=initializeApp({projectId:'demo-tracked-battles'},uid);
  const db=getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub:uid}});
  const battle=doc(db,'trackedBattles',uid);
  const row=doc(battle,'combatants','legacy');
  try {
    await setDoc(battle,{name:uid,dmId:uid,dmName:'DM',dmPresenceId:'',turnId:null,round:0,createdAt:Date.now(),openedAt:serverTimestamp()});
    const meter={mapValue:{fields:{current:{integerValue:'34'},max:{integerValue:'50'}}}};
    const seed=await request.patch('http://127.0.0.1:8087/v1/projects/demo-tracked-battles/databases/(default)/documents/'+row.path,{
      headers:{Authorization:'Bearer owner'},data:{fields:{
        schemaVersion:{integerValue:'2'},publicRow:{booleanValue:true},apVisibility:{stringValue:'hidden'},
        name:{stringValue:'Veteran'},characterId:{stringValue:''},instance:{nullValue:null},status:{stringValue:'fighting'},
        initiative:{nullValue:null},createdAt:{integerValue:'1'},wis:{integerValue:'2'},initiativeBonus:{integerValue:'0'},
        vitals:{mapValue:{fields:{hp:meter,armor:meter,ac:{integerValue:'17'},armorType:{integerValue:'3'}}}}
      }}});
    expect(seed.ok()).toBeTruthy();
    await setDoc(doc(row,'details','ap'),{ap:{combat:{current:2,max:4}}});
    await useEmulator(page,uid,'DM');
    await page.locator('.battle-tile').filter({hasText:uid}).click();
    await expect(page.getByLabel('Veteran Combat AP')).toHaveValue('2');
    await expect(page.getByRole('meter',{name:'HP'})).toHaveAttribute('value','34');
    const data=(await getDocFromServer(row)).data();
    expect(data).toMatchObject({schemaVersion:3,apVisibility:'hidden',visibility:{hp:'default'}});
    expect(data).not.toHaveProperty('vitals');
  } finally {await deleteApp(app);}
});

test('only an editor can enroll a sheet and the current DM edits the original until removal', async ({browser})=>{
  const dm = await browser.newPage();
  const player = await browser.newPage();
  const title = 'grant-'+Date.now();
  const uid = title+'-dm';
  const owner = title+'-player';
  const app = initializeApp({projectId:'demo-tracked-battles'},title);
  const db = getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub:uid}});
  const source = doc(db,'characters',owner+'-goblin');
  const denied = {code:'permission-denied'};
  try {
    await useEmulator(player,owner,'Player');
    await useEmulator(dm,uid,'Master',owner);
    await dm.getByRole('button',{name:'New Battle'}).click();
    await dm.getByLabel('Battle name').fill(title);
    await dm.getByRole('button',{name:'Create Battle'}).click();
    await player.locator('.battle-tile').filter({hasText:title}).click();
    await dm.getByRole('button',{name:'Add Character'}).click();
    await expect(dm.getByText('No characters match this search.')).toBeVisible();
    await dm.keyboard.press('Escape');
    await expect(getDocFromServer(source)).rejects.toMatchObject(denied);
    const battle = (await getDocs(query(collection(db,'trackedBattles'),where('name','==',title)))).docs[0];
    const add = async ()=>{
      await player.getByRole('button',{name:'Add my character'}).click();
      await expect(player.getByRole('button',{name:'Quick Character'})).toHaveCount(0);
      await player.getByRole('dialog').getByRole('button',{name:/Mire Goblin/}).click();
      await player.getByRole('button',{name:'Add to battle'}).click();
      await expect(player.getByRole('dialog')).toHaveCount(0);
    };
    await add();
    const cap = dm.getByLabel('Mire Goblin Combat AP',{exact:true});
    await expect(cap).toHaveValue('2',{timeout:12000});
    const row = doc(battle.ref,'combatants','character-'+source.id);
    const data = (await getDocFromServer(row)).data()!;
    await expect(setDoc(doc(battle.ref,'combatants','character-'+owner+'-elara'),
      {...data,characterId:owner+'-elara',addedBy:uid,authorizedAt:serverTimestamp()})).rejects.toMatchObject(denied);
    await expect(updateDoc(source,{controlUserIds:[uid]})).rejects.toMatchObject(denied);
    await expect(updateDoc(source,{visibility:'public'})).rejects.toMatchObject(denied);
    await cap.fill('1');
    await cap.press('Enter');
    const saved = async ()=>(await getDocFromServer(source)).data()?.bars[0].currentValue;
    await expect.poll(saved).toBe('1');
    await dm.getByText('Savaş geçmişi',{exact:true}).click();
    await dm.getByRole('dialog').getByRole('button',{name:'Geri al'}).first().click();
    await expect.poll(saved).toBe('2');
    await dm.keyboard.press('Escape');
    await expect(getDocs(collection(battle.ref,'history'))).resolves.toBeTruthy();
    await expect(getDocs(collection(source,'versions'))).rejects.toMatchObject(denied);
    await dm.getByRole('button',{name:'Mire Goblin',exact:true}).click();
    const panel = dm.getByRole('region',{name:'Mire Goblin character sheet'});
    await panel.locator('.sheet-tabs').getByRole('button',{name:'Talent',exact:true}).click();
    const talents=panel.getByRole('region',{name:'Talent',exact:true});
    await talents.getByText('Talent ekle').click();
    await talents.getByLabel('Talent adı').fill('Night watch');
    await talents.getByRole('button',{name:'Oluştur'}).click();
    await expect.poll(async()=>(await getDocFromServer(source)).data()?.features?.[0]?.name).toBe('Night watch');
    await panel.getByRole('button',{name:'Attributes',exact:true}).click();
    await panel.getByRole('button',{name:'Bars',exact:true}).click();
    await panel.getByRole('textbox',{name:'Current Combat AP',exact:true}).fill('3');
    await expect.poll(saved).toBe('3');
    await dm.getByRole('button',{name:'Close character sheet'}).click();
    await dm.getByLabel('Status for Mire Goblin').selectOption('fighting');
    await dm.getByRole('button',{name:'Mire Goblin',exact:true}).click();
    await dm.getByRole('button',{name:'Roll an attribute'}).click();
    await dm.getByRole('button',{name:'Roll d20'}).click();
    await dm.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
    await dm.getByRole('button',{name:'Close character sheet'}).click();
    const log = dm.locator('.bt-chat button').filter({hasText:'WIS'});
    await log.click();
    const resolve = dm.getByRole('dialog');
    await resolve.getByLabel('Hedef grubu').fill('Hedef');
    await resolve.getByLabel('Etki',{exact:true}).selectOption('status');
    await resolve.getByLabel('Statü adı').fill('Frozen');
    await resolve.getByRole('spinbutton',{name:'AC değişimi'}).fill('-2');
    await resolve.getByText('Kaydet ve hedef seç').click();
    await resolve.getByRole('button',{name:'Mire Goblin'}).click();
    await resolve.getByText('Seçimim bitti').click();
    await resolve.getByRole('button',{name:'Uygula'}).click();
    await expect(log).toContainText('Uygulandı');
    expect((await getDocFromServer(source)).data()?.statuses).toHaveLength(1);
    await log.click();
    await resolve.getByRole('button',{name:'Geri al'}).click();
    await expect(log).toContainText('Hedef seç');
    expect((await getDocFromServer(source)).data()?.statuses).toHaveLength(0);
    await dm.getByRole('button',{name:'Make Player the DM'}).click();
    await dm.getByRole('button',{name:'Make Player DM',exact:true}).click();
    await expect(player.getByRole('button',{name:'Add Character'})).toBeVisible();
    await expect(getDocFromServer(source)).rejects.toMatchObject(denied);
    await player.getByRole('button',{name:'Make Master the DM'}).click();
    await player.getByRole('button',{name:'Make Master DM',exact:true}).click();
    await expect(cap).toHaveValue('3');
    await player.getByRole('button',{name:'Add my character'}).click();
    await player.getByRole('dialog').getByRole('button',{name:/Mire Goblin/}).click();
    await player.getByRole('button',{name:'DM iznini geri al'}).click();
    await expect(player.getByRole('dialog')).toHaveCount(0);
    await expect(getDocFromServer(source)).rejects.toMatchObject(denied);
    await player.getByRole('button',{name:'Add my character'}).click();
    await player.getByRole('dialog').getByRole('button',{name:/Mire Goblin/}).click();
    await player.getByRole('button',{name:'Bağlantıyı onayla'}).click();
    await expect(player.getByRole('dialog')).toHaveCount(0);
    await expect.poll(saved).toBe('3');
    expect((await getDocFromServer(row)).data()?.createdAt).toBe(data.createdAt);
    await dm.getByRole('button',{name:'Remove Mire Goblin'}).click();
    await expect(cap).toHaveCount(0);
    await expect(getDocFromServer(source)).rejects.toMatchObject(denied);
    await expect(updateDoc(source,{name:'unauthorized'})).rejects.toMatchObject(denied);
  } finally {
    await Promise.all([dm.close(),player.close(),deleteApp(app)]);
  }
});

test('enrolled player resolves, rerolls and undoes against a private DM sheet through chat alone',async({browser})=>{
  const dm=await browser.newPage(),player=await browser.newPage();
  const id='relay-'+Date.now(),master=id+'-dm',owner=id+'-player';
  const app=initializeApp({projectId:'demo-tracked-battles'},id);
  const db=getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub:master}});
  const other=initializeApp({projectId:'demo-tracked-battles'},owner),client=getFirestore(other);
  connectFirestoreEmulator(client,'127.0.0.1',8087,{mockUserToken:{sub:owner}});
  try{
    await useEmulator(dm,master,'Master');
    await useEmulator(player,owner,'Player');
    const battle=doc(db,'trackedBattles',id);
    await setDoc(battle,{name:id,openedAt:serverTimestamp(),dmId:master,dmName:'Master',dmPresenceId:'',turnId:null,round:0,createdAt:Date.now()});
    const target=doc(db,'characters',master+'-goblin');
    await updateDoc(target,{bars:[{id:'bar_hp',name:'HP',currentValue:'100',maxValue:'100'}]});
    const caster=doc(client,'characters',owner+'-elara');
    await updateDoc(caster,{rerolls:2});
    const add=async(user:string,key:string,name:string)=>{
      const ref=doc(user===master?db:client,battle.path,'combatants','character-'+user+'-'+key);
      await setDoc(ref,{schemaVersion:3,publicRow:false,apVisibility:'default',visibility:{armor:'default',hp:'default',armorType:'default',ac:'default'},
        name,characterId:user+'-'+key,addedBy:user,addedOwner:user,authorizedAt:serverTimestamp(),instance:null,status:'unknown',initiative:null,createdAt:1,wis:0,initiativeBonus:0});
      await updateDoc(doc(db,ref.path),{status:'fighting',publicRow:true});
      return ref;
    };
    const hero=await add(owner,'elara','Elara Vane');
    await add(master,'goblin','Mire Goblin');
    for(const page of [dm,player])await page.locator('.battle-tile').filter({hasText:id}).click();
    const entry=doc(client,battle.path,'results','spell');
    const group={label:'Hedef',limit:1,effects:[{kind:'damage',amount:5},{kind:'status',status:{name:'Frozen'}}]};
    await setDoc(entry,{name:'Elara Vane',author:owner,row:hero.id,sourceStamp:1,time:serverTimestamp(),revision:0,title:'Chill',text:'Hasar 5',groups:[group],
      replay:{rolls:[{name:'Damage',value:5,expression:'1d6+10'}],cast:{entry:{name:'Chill'},action:{name:'Cast',battleEvent:[{...group,effects:[{kind:'damage',amountRoll:0},group.effects[1]]}]},count:1,resonant:false}}});
    const privateSheet=doc(client,target.path);
    const denied={code:'permission-denied'};
    await expect(getDocFromServer(privateSheet)).rejects.toMatchObject(denied);
    await expect(updateDoc(privateSheet,{statuses:[]})).rejects.toMatchObject(denied);
    const chat=player.locator('.bt-chat li').filter({hasText:'Chill'});
    const button=chat.locator('button').first();
    await button.click();
    const dialog=player.getByRole('dialog');
    await dialog.getByRole('button',{name:'Mire Goblin'}).click();
    await dialog.getByText('Devam').click();
    await dialog.getByText('Uygula',{exact:true}).click();
    const hp=async()=>Number((await getDocFromServer(target)).data()?.bars[0].currentValue);
    await expect.poll(hp).toEqual(95);
    await expect(button).toContainText('Uygulandı');
    await chat.getByText(/Reroll/).click();
    await dialog.getByRole('button',{name:/Karakter · 2/}).click();
    await expect.poll(hp).toBeLessThan(90);
    expect(await hp()).toBeGreaterThanOrEqual(84);
    expect((await getDocFromServer(target)).data()?.statuses).toHaveLength(1);
    expect((await getDocFromServer(caster)).data()?.rerolls).toBe(1);
    await expect(button).toContainText('↻');
    await button.click();
    await dialog.getByRole('button',{name:'Geri al'}).click();
    await expect.poll(hp).toEqual(100);
    expect((await getDocFromServer(target)).data()?.statuses).toHaveLength(0);
    await expect(getDocFromServer(privateSheet)).rejects.toMatchObject(denied);
    expect((await getDocFromServer(caster)).data()?.rerolls).toBe(1);
  }finally{await dm.close();await player.close();await deleteApp(app);await deleteApp(other)}
});
