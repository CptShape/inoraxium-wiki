import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const blueprint = JSON.parse(readFileSync('docs/blueprints/character-blueprints.md', 'utf8').split('```json')[1].split('```')[0]);

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**',route=>route.fulfill({json:{success:true}}));
  await page.route('**/src/lib/auth.ts', route => route.fulfill({ contentType:'application/javascript', body:`
    export const authProvider = {
      getUid: () => localStorage.getItem('roster-test-uid') || 'guest',
      getDisplayName: () => 'QA', onAuthChange(cb) { cb({uid:this.getUid(),email:null,displayName:'QA'}); return () => {}; }
    };
  ` }));
  await page.route('**/src/lib/characterSystemStore.ts',route=>route.fulfill({contentType:'application/javascript',body:`
    export * from './characterSystemStore.ts?original';
    import {newSystem,setSystems} from './characterSystems.ts';
    export async function publishSystem(draft,previous){
      const saved={...draft,revision:(previous?.revision||0)+1};
      localStorage.setItem('roster-test-system',JSON.stringify(saved));setSystems([saved]);
      return saved;
    }
    export async function watchSystems(){
      const s=newSystem('test','Test Realm');
      s.dmIds=['player-test'];
      setSystems([JSON.parse(localStorage.getItem('roster-test-system'))||s,newSystem('second','Other realm')]);
    }
  `}));
  await page.route('**/src/lib/firestore.ts', route => route.fulfill({ contentType:'application/javascript', body:`
    export * from './firestore.ts?actualRoster';
    export const getFirestore = async()=>({db:{},doc:()=>({}),getDoc:async()=>({data:()=>({entries:{}})})});
    export const loadCharacters = async () => JSON.parse(localStorage.getItem('roster-test-characters'));
    export const subscribeCharacterById=()=>()=>{};
    export const commitSheetEdit=async(c,uid,edit)=>{
      const next={...c,...edit.after};
      await saveCharacter(next);
      return next;
    };
    export const loadFavorites = async () => [];
    export const loadAdminAccess = async () => ({ isAdmin:false });
    export const loadUserProfiles = async () => [];
    export const loadUserDiceSettings = async () => ({ macros:[], webhookUrl:'', autoSend:false });
    export const saveCharacter = async character => {
      const list = await loadCharacters();
      const next = list.filter(c => c.id !== character.id);
      localStorage.setItem('roster-test-characters', JSON.stringify([...next,character]));
      return { localSaved:true, remoteSaved:true, remoteSkipped:false };
    };
    export const subscribeCharacterRoster = (uid, cb) => { cb({folders:[],placements:{}}); return () => {}; };
  ` }));
  await page.addInitScript(() => {
    if (localStorage.getItem('roster-test-characters')) return;
    localStorage.setItem('roster-test-characters',JSON.stringify([
      {id:'base',name:'Base Character',race:'Human',className:'Vanguard', visibility:'public',userId:'player-test',
        mainAttributes:[{id:'strength',name:'Strength',value:'2',favorite:true},
          {id:'dexterity',name:'Dexterity',value:'3'}, {id:'derived',name:'Derived',value:'@strength'}],
        bars:[{id:'ap',name:'AP',currentValue:'2',maxValue:'4'}]},
      {id:'drake',name:'Forest Drake',race:'Drake',className:'Beast',category:'monster',visibility:'public',userId:'someone-else'},
      {id:'guard',name:'Iron Guard',race:'Human',className:'Guard',category:'npc',visibility:'public',userId:'someone-else'},
    ]));
  });
  await page.goto('#tools/characters');
});

test('private nested folders accept drops, survive reload and stay separate from global categories', async ({ page }) => {
  const makeFolder = async (button: string, name: string) => {
    await page.getByRole('button',{name:button, exact:true}).click();
    await page.getByRole('textbox',{name:'Folder name'}).fill(name);
    await page.getByRole('button',{name:'Create folder',exact:true}).click();
    await expect(page.getByRole('button',{name:'Open folder ' + name})).toBeVisible();
  };
  await makeFolder('New folder','Creatures');
  await page.getByRole('button',{name:'Open folder Creatures'}).click();
  await makeFolder('New subfolder','Forest');
  await page.getByRole('button',{name:'All folders',exact:true}).click();
  const drake = page.locator('.roster-tiles article').filter({hasText:'Forest Drake'});
  await drake.dragTo(page.getByRole('button',{name:'Open folder Creatures'}));
  await page.getByRole('button',{name:'Open folder Creatures'}).click();
  await expect(drake).toBeVisible();
  await drake.dragTo(page.getByRole('button',{name:'Open folder Forest'}));
  await expect(drake).toHaveCount(0);
  await page.getByRole('button',{name:'Open folder Forest'}).click();
  await expect(drake).toBeVisible();
  await page.getByRole('button',{name:'Rename folder',exact:true}).click();
  await page.getByRole('textbox',{name:'Folder name'}).fill('Woodlands');
  await page.getByRole('button',{name:'Save folder name',exact:true}).click();
  await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText('Woodlands');
  await page.reload();
  await page.getByLabel('Jump to folder').selectOption({label:'Creatures / Woodlands'});
  await expect(drake).toBeVisible();
  await page.getByRole('button',{name:'NPC',exact:true}).click();
  await expect(drake).toHaveCount(0);
  await page.getByRole('button',{name:'Show all characters'}).click();
  await page.getByRole('button',{name:'Monster',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Move Forest Drake to folder').selectOption({label:'Unfiled'});
  await page.getByRole('button',{name:'Unfiled',exact:true}).click();
  await expect(drake).toBeVisible();
  expect(await page.locator('.character-desk').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
  await page.evaluate(() => localStorage.setItem('roster-test-uid','player-test'));
  await page.reload();
  await expect(page.getByRole('button',{name:'Open folder Creatures'})).toHaveCount(0);
  await expect(page.locator('.roster-tiles article').filter({hasText:'Forest Drake'})).toBeVisible();
});

test('Codex character importer validates template IDs, uses the level budget, and requires explicit override', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('roster-test-uid','player-test'));
  await page.reload();
  await page.getByRole('button',{name:'Import character JSON'}).click();
  await page.getByRole('button',{name:/Test Realm/}).click();
  const dialog = page.getByRole('dialog',{name:'Import character'});
  const review = async (value: unknown) => {
    await dialog.getByLabel('Character JSON').fill(JSON.stringify(value));
    await dialog.getByRole('button',{name:'Review character'}).click();
  };
  await review({...blueprint,level:10,points:[{attributeId:'derived',amount:36}]});
  await expect(dialog.getByRole('alert')).toContainText('numeric main attribute');
  await dialog.getByRole('button',{name:'Back to JSON'}).click();
  await review({...blueprint,level:10,points:[{attributeId:'strength',amount:37}],overspendReason:'Story reward'});
  await expect(dialog).toContainText('37 / 36');
  await expect(dialog).toContainText('Story reward');
  const create = dialog.getByRole('button',{name:'Create Character',exact:true});
  await expect(create).toBeDisabled();
  await dialog.getByRole('checkbox',{name:'Import with 1 extra points'}).check();
  await create.click();
  await expect(page.getByRole('heading',{name:blueprint.name}).first()).toBeVisible();
  const saved = await page.evaluate(name => JSON.parse(localStorage.getItem('roster-test-characters')!).find((c:{name:string}) => c.name === name),blueprint.name);
  expect(saved).toMatchObject({ level:10, category:'player', age:'27', visibility:'private', userId:'player-test' });
  expect(saved.mainAttributes[0].value).toBe('39');
  expect(saved.bars[0]).toMatchObject({id:'ap', currentValue:'2'});
  await page.getByRole('button',{name:'Back to List'}).click();
  await page.getByRole('button',{name:'Player Characters',exact:true}).click();
  await expect(page.locator('.roster-select')).toHaveCount(1);
  await page.getByText('Quick editor & access', {exact:true}).click();
  await page.getByLabel('Global category').selectOption('npc');
  await expect(page.getByRole('button',{name:'Save',exact:true})).toHaveCount(0);
  await expect(page.locator('.roster-select')).toHaveCount(0);
  await page.getByRole('button',{name:'NPC',exact:true}).click();
  await expect(page.locator('.roster-tiles')).toContainText(blueprint.name);
});

test('system DM preview, creation, attribute overspend, progression, multiclass and custom HP',async({page})=>{
  await page.evaluate(()=>localStorage.setItem('roster-test-uid','player-test'));
  await page.reload();
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Character Rules').click();
  await expect(page.getByLabel('Kural sistemi')).not.toContainText('Other realm');
  await button('Statüler').click();
  await page.getByLabel('Varsayılan tur').fill('3');
  await page.getByLabel('Tekrar uygulama').selectOption('refresh');
  await expect(button('Önizle')).toBeEnabled();
  await button('Formüller').click();
  await page.getByLabel('Max HP',{exact:true}).fill('@hp_max + 1');
  await expect(button('Önizle')).toBeDisabled();
  await button('Kapat').click();
  await button('Create Character').click();
  await page.getByRole('button',{name:/Test Realm/}).click();
  await button('Open New Hero').click();
  await page.getByLabel('Irk',{exact:true}).selectOption('custom');
  await page.getByLabel('Irk adı').fill('Test race');
  await page.getByLabel('Base HP').fill('150');
  await button('Attributes').click();
  const section=page.locator('.cs-summary');
  await expect(section).toContainText('0 / 9');
  await expect(section.getByLabel('Irk',{exact:true})).toHaveCount(0);
  await section.getByLabel('DEX puan',{exact:true}).fill('11');
  await expect(section).toContainText('Fazla puan dağıttın');
  await section.getByLabel('XP (%)').fill('120');
  await section.getByText('Seviye atla',{exact:false}).click();
  await expect(section.getByLabel('XP (%)')).toHaveValue('20');
  await expect(section).toContainText('11 / 12');

  await section.getByLabel('Sınıf ekle').selectOption('wizard');
  await section.getByLabel('Sınıf ekle').selectOption('fighter');
  await button('wizard seviye artır').click();
  await expect(page.locator('.sv-glance')).toContainText('HP 100/300');
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('roster-test-characters')!).find((c:{name:string})=>c.name==='New Hero'));
  await expect.poll(saved).toMatchObject({systemId:'test',level:2,race:'Test race',core:{classes:[{id:'wizard',level:2},{id:'fighter',level:1}]}});
  await expect(button('Secondary')).toHaveCount(0);
  await button('Other').click();
  await expect(page.getByLabel('Natural Armor',{exact:true})).toBeVisible();
  await button('Bars').click();
  await expect(page.locator('.sv-bar')).toHaveCount(9);
  await button('Inventory').click();
  await button('Economy').click();
  await page.getByLabel('Gold',{exact:true}).fill('456');
  await expect.poll(saved).toMatchObject({economy:{gold:456}});
  await button('Character').click();
  await button('Play').click();
  await page.locator('.sv-resources').getByRole('button',{name:/^AC /}).click();
  await expect(page.getByRole('dialog',{name:'Bonus dökümü'})).toContainText('dex_mod');
  await button('Kapat').click();
  await button('Character Overview').click();
  await expect(page.locator('.sv-overview')).toContainText('Defence');
  await button('Scripts').click();
  await expect(page.getByText(/özel otomasyon yok/)).toBeVisible();
  await button('Attributes').click();
  await page.setViewportSize({width:390,height:844});
  expect(await section.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
});
test('attribute cards wrap names and Play edits bar values without changing capacity',async({page})=>{
 await page.evaluate(()=>{
   localStorage.setItem('roster-test-uid','player-test');
   const cs=JSON.parse(localStorage.getItem('roster-test-characters')!);
   Object.assign(cs[0],{systemId:'test',core:{raceId:'human',classes:[],customName:'',customHP:100,bonusPoints:0},
     sendToSpreadsheet:false,skills:[{id:'tracking',name:'Animal Handling and Wilderness Tracking',value:'0',linkedMainAttributeId:'dex'}],
     otherAttributes:[{id:'grit',name:'Grit',value:'5'}],
     bars:[{id:'bar_mana',name:'Mana',currentValue:'14',maxValue:'28'}]});
   localStorage.setItem('roster-test-characters',JSON.stringify(cs));
 });
 await page.reload();
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 const field=(name:string)=>page.getByLabel(name,{exact:true});
 await button('Load Character Sheet').click();
 await button('Attributes').click();
 await button('Skills').click();
 const skill=page.locator('#sheet-attr-skill-tracking');
 await skill.locator('.at-name').click();
 await field('Attribute name').fill('Tracking');
 await field('Attribute name').press('Enter');
 await field('Tracking attribute').selectOption('wis');
 await field('Tracking proficiency').selectOption('expertise');
 await button('Settings Tracking').click();
 await expect(skill.getByRole('button',{name:'Delete'})).toBeVisible();
 await button('Other').click();
 await field('Value Grit').fill('14');
 await button('Character').click();await button('Play').click();
 const resources=page.locator('.sv-resources');
 const modal=page.getByRole('dialog',{name:'Bonus dökümü'});
 await resources.getByRole('button',{name:/^HP /}).click();
 await page.setViewportSize({width:390,height:844});
 expect(await modal.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
 await expect(modal.getByRole('button',{name:'Kapat'})).toBeInViewport({ratio:1});
 await modal.getByLabel('Current HP').fill('72');
 await modal.getByLabel('HP artır').click();
 await expect(modal).toContainText('73 / 100');
 await button('Kapat').click();
 await expect(resources).toContainText('73 / 100');
 await page.setViewportSize({width:1280,height:860});
 await resources.getByRole('button',{name:/^Exhaustion /}).click();
 await modal.getByLabel('Current Exhaustion').fill('6');
 await expect(modal.getByLabel('Current Exhaustion')).toHaveValue('4');
 await button('Kapat').click();
 await resources.getByRole('button',{name:/^Mana /}).click();
 await modal.getByLabel('Current Mana').fill('8');
 await button('Kapat').click();
 await resources.getByRole('button',{name:/^AC /}).click();
 await expect(modal.locator('input')).toHaveCount(0);
 await button('Kapat').click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('roster-test-characters')!).find((c:{id:string})=>c.id==='base'))).toMatchObject({
   bars:expect.arrayContaining([expect.objectContaining({id:'bar_mana',currentValue:'8',maxValue:'28'}),expect.objectContaining({id:'bar_hp',currentValue:'73'})]),
   skills:expect.arrayContaining([expect.objectContaining({id:'tracking',name:'Tracking',linkedMainAttributeId:'wis',proficiencyMode:'expertise'})]),
   otherAttributes:expect.arrayContaining([expect.objectContaining({id:'grit',value:'14'})])
 });
 await button('Attributes').click();
 await page.setViewportSize({width:390,height:844});
 for(const name of ['Main','Skills','Other','Resistances']){
   await button(name).click();
   expect(await page.locator('.sheet-workspace').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
 }
});

test('status tabs preserve legacy identities, colors, imports and manual edits across reload',async({page})=>{
 await page.evaluate(()=>{
   localStorage.setItem('roster-test-uid','player-test');
   const cs=JSON.parse(localStorage.getItem('roster-test-characters')!);
   Object.assign(cs[0],{systemId:'test',core:{raceId:'human',classes:[],customName:'',customHP:100,bonusPoints:0},sendToSpreadsheet:false,
     statusFolders:[{id:'old',name:'Nerf',color:'#fc0000'},{id:'other',name:'Sex',color:'#ff00dd'},
       {id:'child',name:'Burns',parentId:'old',color:'#cccccc'},{id:'guild',name:'Guild',color:'#607080'}],
     statuses:[{id:'a',name:'Scorch',duration:'2',description:'',effects:[],active:true,folderId:'child',color:'#fc0000'},
       {id:'b',name:'Bond',duration:'5',description:'',effects:[],active:false,folderId:'other',color:'#123456'},
       {id:'c',name:'Unknown',duration:'3',description:'',effects:[],active:true,hidden:true}]});
   localStorage.setItem('roster-test-characters',JSON.stringify(cs));
 });
 await page.reload();
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 const field=(name:string)=>page.getByLabel(name,{exact:true});
 await button('Load Character Sheet').click();
 await button('Statuses').click();
 const cards=page.locator('.st-card');
 const tabs=page.locator('.st-tabs');
 await expect(cards).toHaveCount(3);
 await expect(tabs).not.toContainText('Nerf');
 await expect(tabs).not.toContainText('Sex');
 for(const name of ['Passive','Buff','Debuff','Special','Intimacy','Guild','Uncategorised'])await expect(button(name)).toBeVisible();
 await button('Debuff').click();
 await expect(cards).toHaveCount(1);
 await expect(cards.first()).toHaveCSS('border-left-color','rgb(255, 0, 0)');
 await button('Main').click();
 await button('Edit Scorch').click();
 await field('Category').selectOption({label:'Buff'});
 await expect(field('Status color')).toHaveValue('#00ff00');
 await button('Edit Bond').click();
 await field('Category').selectOption({label:'Special'});
 await expect(field('Status color')).toHaveValue('#123456');
 await button('Default’a dön').click();
 await expect(field('Status color')).toHaveValue('#0000ff');
 await button('Passive').click();
 await button('Add Status').click();
 await button('Blank').click();
 await button('Add Blank Status').click();
 await page.getByPlaceholder('Status name',{exact:true}).fill('Ward');
 await expect(field('Status color')).toHaveValue('#ffff00');
 await button('Effects').click();
 await button('+ Add Effect').click();
 await button('Details').click();
 await button('Intimacy').click();
 await button('Add Status').click();
 await button('Clipboard').click();
 await field('Status JSON').fill('not JSON');
 await button('Import Status').click();
 await expect(page.getByRole('alert')).toBeVisible();
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>JSON.stringify({
   schema:'inoraxium-character-entry',kind:'status',version:1,folderName:'Nerf',
   entry:{id:'a',name:'Promise',duration:'1',durationType:'round',effects:[{effectType:'attribute',targetId:'',targetLabel:'Strength',useTargetPicker:true,value:'2'}],tags:['Magic']}
 })}}));
 await button('Paste from clipboard').click();
 await expect(field('Status JSON')).toHaveValue(/Promise/);
 await button('Import Status').click();
 await expect(page.getByRole('heading',{name:'Choose Attribute Target'})).toBeVisible();
 await button('Use This Attribute').click();
 await expect(cards).toHaveCount(1);
 await expect(cards).toHaveCSS('border-left-color','rgb(255, 0, 255)');
 await button('Main').click();
 await expect(cards).toHaveCount(5);
 await field('Search statuses').fill('Magic');
 await expect(cards).toHaveCount(1);
 await expect(cards).toContainText('Promise');
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('roster-test-characters')!).find((c:{id:string})=>c.id==='base'))).toMatchObject({
   statusFolders:expect.arrayContaining([expect.objectContaining({id:'old',name:'Debuff'}),expect.objectContaining({id:'other',name:'Intimacy'})]),
   statuses:expect.arrayContaining([expect.objectContaining({id:'b',customColor:false}),expect.objectContaining({name:'Promise',folderId:'other'}),expect.objectContaining({name:'Ward',effects:[expect.anything()]})])
 });
 await page.reload();
 await page.locator('.roster-select').filter({hasText:'Base Character'}).click();
 await button('Load Character Sheet').click();await button('Statuses').click();
 await expect(cards).toHaveCount(5);
 await page.setViewportSize({width:390,height:844});
 await button('Edit Bond').click();
 await expect(field('Status color')).toHaveValue('#0000ff');
 await button('Add Status').click();
 const modal=page.getByRole('dialog',{name:'Add Status'});
 expect(await modal.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(2);
 await page.keyboard.press('Escape');
 await expect(modal).toHaveCount(0);
 expect(await page.locator('.sheet-workspace').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
});

test('life dates survive reload, overview narrows results and core bars can be adjusted',async({page})=>{
 await page.evaluate(()=>{
   localStorage.setItem('roster-test-uid','player-test');
   const cs=JSON.parse(localStorage.getItem('roster-test-characters')!);
   Object.assign(cs[0],{systemId:'test',core:{raceId:'human',classes:[],customName:'',customHP:100,bonusPoints:0},sendToSpreadsheet:false});
   Object.assign(cs[1],{systemId:'test',statuses:[{id:'wind',name:'Frost Wind',tags:['Buff']},{id:'secret',name:'Hidden Wind',hidden:true}]});
   Object.assign(cs[2],{systemId:'test',visibility:'private',statuses:[{id:'cold',name:'Private Wind'}]});
   localStorage.setItem('roster-test-characters',JSON.stringify(cs));
 });
 await page.reload();
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 const field=(name:string)=>page.getByLabel(name,{exact:true});
 await button('Load Character Sheet').click();
 await expect(field('Ölüm tarihi Gün')).toBeDisabled();
 await field('Doğum tarihi Gün').fill('23');
 await field('Doğum tarihi Ay').fill('Ayaz');
 await field('Doğum tarihi Yıl').fill('118');
 await field('Henüz ölmedi').uncheck();
 await field('Ölüm tarihi Yıl').fill('230');
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('roster-test-characters')!).find((c:{id:string})=>c.id==='base').lifeDates))
  .toMatchObject({birth:{day:'23',month:'Ayaz',year:'118'},alive:false,death:{year:'230'}});
 await page.reload();
 await page.locator('.roster-select').filter({hasText:'Base Character'}).click();
 await button('Load Character Sheet').click();
 await expect(field('Ölüm tarihi Yıl')).toHaveValue('230');
 await field('Henüz ölmedi').check();
 await expect(field('Ölüm tarihi Yıl')).toBeDisabled();
 await button('Character Overview').click();
 await field('Search overview').fill('main dex_mod');
 await expect(page.locator('.folio-overview section button')).toHaveCount(1);
 await expect(page.locator('.folio-overview section')).toContainText('DEX MOD');
 await button('Clear search').click();
 await expect(page.locator('.folio-overview')).toContainText('Progression');
 await page.getByText('Customize · Homebrew Overview').click();
 await field('Search homebrew settings').fill('DEX');
 await expect(page.locator('.sv-rolls section').first()).toContainText(/dex/i);
 await expect(page.locator('.sv-rolls section').first()).not.toContainText(/str(ength)?\b/i);
 await button('Attributes').click();
 await button('Bars').click();
 const hp=page.locator('#v-bar_hp');
 const before=Number(await hp.inputValue());
 await button('HP artır').click();
 await expect(hp).toHaveValue(String(before+1));
 await button('HP azalt').click();
 await expect(hp).toHaveValue(String(before));
 await button('Statuses').click();
 await button('Add Status').click();
 const search=field('Statü kütüphanesi').first();
 await search.fill('Wind');
 await expect(button('Frost Wind')).toBeVisible();
 await expect(button('Hidden Wind')).toHaveCount(0);
 await expect(button('Private Wind')).toHaveCount(0);
 await field('Uygulama türü').selectOption('auto');
 await search.fill('Atrophy');
 await button('Atrophy').click();
 await expect(page.getByText(/özel tetikleyici/)).toBeVisible();
 await expect(button('Uygula')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 await button('Close').click();
 await expect(field('Sheet section')).toBeVisible();
 expect(await field('Sheet section').evaluate(e=>e.clientWidth)).toBeGreaterThan(140);
});

test('system sheet shows compact resources, personal rules, status inputs and no script creation',async({page})=>{
 await page.evaluate(()=>{
   localStorage.setItem('roster-test-uid','player-test');
   const cs=JSON.parse(localStorage.getItem('roster-test-characters')!);
   Object.assign(cs[0],{systemId:'test',core:{raceId:'human',classes:[],customName:'',customHP:100,bonusPoints:0,
     blood:{enabled:true,weak:31,dizzy:22,extreme:15,critical:8,weakMod:1,strongMod:2,firstAP:1,secondAP:2,firstMove:25,secondMove:50,dc:11,carry:false}},
     sendToSpreadsheet:false,bars:[{id:'bar_blood',name:'Blood',currentValue:'18',maxValue:'40'}]});
   localStorage.setItem('roster-test-characters',JSON.stringify(cs));
 });
 await page.reload();
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 await button('Load Character Sheet').click();
 await expect(page.getByText('Display Attributes')).toHaveCount(0);
 await expect(button('Macros')).toHaveCount(0);
 await button('Scripts').click();
 await expect(page.getByText(/Dizzy · C.AP/)).toBeVisible();
 await expect(page.getByText('Add Script')).toHaveCount(0);
 await page.getByText('Etki önizlemesi ve parametreler').click();
 await page.getByLabel('Dizzy aşamasında',{exact:false}).check();
 await page.getByLabel('Hafif MOD kaybı',{exact:true}).fill('2');
 await button('Kaydet').click();
 await button('Character').click();await button('Play').click();
 const resources=page.locator('.sv-resources');
 await expect(resources).toContainText('MOD −2');
 await expect(resources.locator('button').first()).toContainText('HP');
 await button('Edit resources').click();
 await expect(page.locator('.sv-bar')).toHaveCount(9);
 await button('Statuses').click();
 await button('Add Status').click();
 await page.getByLabel('Statü kütüphanesi',{exact:true}).first().fill('kanama');
 await button('Kanama').click();
 await page.getByLabel('Tur başına hasar',{exact:true}).first().fill('17');
 await button('Uygula').click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('roster-test-characters')!).find((s:{id:string})=>s.id==='base').statuses)).toMatchObject([{name:'Kanama',ruleId:'bleed',turnDamage:17,duration:'2'}]);
 await button('Scripts').click();
 await button('Açık').click();
 await expect(button('Kapalı')).toBeVisible();
});

test('rules library filters and edits status classification on desktop and mobile',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>localStorage.setItem('roster-test-uid','player-test'));
  await page.reload();
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const shot=async(name:string)=>{if(process.env.RULE_SCREEN)await page.screenshot({path:process.env.RULE_SCREEN+'/'+name+'.png'})};
  await button('Character Rules').click();
  await shot('general');
  await button('Statüler').click();
  await expect(page.getByLabel('Varsayılan tur')).toBeVisible();
  await shot('library');
  await page.getByLabel('Statü ara').fill('kanama');
  await button('Kanama').click();
  await button('Büyü').click();
  await page.getByLabel('Büyü seviyesi',{exact:true}).fill('3');
  await button('Fiziksel').click();
  await button('Etiket ekle').click();
  await page.getByLabel('Etiket ara veya oluştur').fill('poison');
  await page.getByLabel('Etiket ara veya oluştur').press('Enter');
  await expect(button('Poison etiketini kaldır')).toBeVisible();
  await button('Debuff etiketini kaldır').click();
  await button('Önizle').click();
  await expect(page.locator('.cr main')).toContainText('Büyü Sv. 3');
  await expect(page.locator('.cr main')).toContainText('− Debuff');
  await button('Statüler').click();
  await expect(page.getByLabel('Büyü seviyesi',{exact:true})).toHaveValue('3');
  await page.getByLabel('Statü ara').fill('enfeksiyon zehir');
  await expect(button('Enfeksiyon · Zehir')).toBeVisible();
  await page.getByLabel('Statü ara').fill('not-a-result');
  await expect(page.getByText('Sonuç bulunamadı.',{exact:true})).toBeVisible();
  await button('Filtreleri temizle').click();
  await page.getByLabel('Seviye filtresi').selectOption('3');
  await expect(button('Kanama')).toBeVisible();
  await button('Filtreleri temizle').click();
  await page.setViewportSize({width:390,height:844});
  await button('Statü listesi').click();
  await page.getByLabel('Statü filtresi').selectOption('Physical');
  await shot('mobile-index');
  await button('Kanama').click();
  await shot('mobile-detail');
  await page.getByLabel('Tekrar uygulama').selectOption('extend');
  await page.getByLabel('Hasar tetikleyicisi').selectOption('turn-end');
  await page.getByLabel('Tur sayacı').selectOption('round-end');
  await page.getByRole('combobox',{name:'Kategori',exact:true}).selectOption('Special');
  await page.getByText('Kaldırma ve koruma',{exact:true}).click();
  await page.getByRole('combobox',{name:'Cleanse',exact:true}).selectOption('false');
  await shot('mobile-automation');
  expect(await page.locator('.cr-detail').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
  await button('Fiziksel').click();
  await expect(page.getByText(/artık etkin filtrelerle eşleşmiyor/)).toBeVisible();
  await button('Fiziksel').click();
  await button('Büyü değil').click();
  await expect(button('Magic etiketini kaldır')).toHaveCount(0);
  await button('Statü listesi').click();
  await expect(page.getByLabel('Statü filtresi')).toHaveValue('Physical');
  for(const name of ['Genel','Irklar','Sınıflar','Formüller','Geçiş ve önizleme','Geçmiş']){
    await button(name).click();
    expect(await page.locator('.cr main').evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThan(3);
  }
  await button('Önizle').click();await button('Sisteme yayımla').click();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('roster-test-system')||'null'))).toMatchObject({
    revision:2,statusRules:{bleed:{category:'Special',stack:'extend',trigger:'turn-end',countdown:'round-end',removal:{cleanse:false},spellLevel:null,addTags:['Poison','Physical'],removeTags:['Debuff']}}
  });
  await page.reload();await button('Character Rules').click();await button('Statüler').click();await button('Kanama').click();
  await expect(button('Büyü değil')).toHaveAttribute('aria-pressed','true');
  await expect(button('Poison etiketini kaldır')).toBeVisible();
});
