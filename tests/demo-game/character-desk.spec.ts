import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const example = JSON.parse(readFileSync('docs/blueprints/action-blueprints.md', 'utf8').split('```json')[1].split('```')[0]);

async function goPlay(page:import('@playwright/test').Page){
  const picker=page.getByLabel('Sheet section',{exact:true});
  if(await picker.isVisible())await picker.selectOption('play');
  else await page.getByRole('button',{name:'Play',exact:true}).click();
}

test.beforeEach(async ({page}) => {
  await page.route('**/src/lib/auth.ts', route => route.fulfill({ contentType: 'application/javascript',
    body: "export const authProvider = { getUid: () => 'guest', getDisplayName: () => 'QA', onAuthChange: cb => { cb({uid:'guest',displayName:'QA',email:null}); return () => {}; } };" }));
  await page.route('**/src/lib/firestore.ts', route => route.fulfill({ contentType: 'application/javascript', body: `
    export * from './firestore.ts?actualDesk';
    export const loadCharacters = async () => JSON.parse(localStorage.getItem('battleTrackerLocalCharacters'));
    export const loadFavorites = async () => ['1'];
    export const loadAdminAccess = async () => ({isAdmin: false, source: 'none'});
    export const loadUserDiceSettings = async () => ({macros: [], webhookUrl: '', autoSend: false});
  ` }));
  await page.addInitScript(() => {
    if (localStorage.getItem('battleTrackerLocalCharacters')) return;
    const people = ['Elara Vane','Thorin Flint','İris Ashen','Ayrton Octappen','Kraig','Daria Moon','Nerith','Julius Vane'];
    const races = ['wood-elf.png','dark-dwarf.png','high-elf.png','goliath.jpg','kobold.jpg','dark-elf.png','gnome.jpg','iron-dwarf.png'];
    localStorage.setItem('battleTrackerLocalCharacters', JSON.stringify(people.map((name,i) => ({
      id:String(i), name, race: races[i].split('.')[0].replace('-', ' '), className:i%2 ? 'Vanguard' : 'Arcanist',
      userId:'guest', inCombat:true, sendToSpreadsheet:false, portraitUrl:'/inoraxium-wiki/resources/character-portraits/' + races[i],
      bars:[{id:'ap',name:'AP',currentValue:'3',maxValue:'4'}, {id:'tox',name:'Toxicity',currentValue:'0',maxValue:'4'}],
      mainAttributes:[{id:'per',name:'Perception',value:'10',favorite:true}],
      generalItems:[{id:'vial',name:'Vial',quantity:2,macros:[]}],
      spells:[{id:'s',name:'Mist walk',folderId:null,macros:[],actions:[{id:'a',name:'Step into shadow',description:'Move through the mist to a nearby ally.',cost:'1 AP',usageRemaining:''}]}],
    }))));
  });
  await page.goto('#tools/characters');
  await expect(page.locator('.roster-select')).toHaveCount(8);
});

test('live roster, binding, atomic cast, persistence and status expiry', async ({ page }, info) => {
  const capture = async (name: string) => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll<HTMLImageElement>('.desk-portrait img')].map(img => {
        img.loading = 'eager';
        return img.decode().catch(() => {});
      }));
    });
    await page.screenshot({ path: info.outputPath(name + '.png') });
    const scope = page.locator('.character-desk:visible,.sheet-workspace:visible').first();
    expect(await scope.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
  };
  await page.setViewportSize({width:1440,height:960});
  await capture('roster');
  await page.setViewportSize({width:390,height:844});
  await capture('mobile');
  const search = page.getByLabel('Search by Name');
  await search.fill('vane');
  await expect(page.locator('.roster-select')).toHaveCount(2);
  await page.getByLabel('Filter by Tag').fill('arca');
  await expect(page.locator('.roster-select')).toHaveCount(1);
  await page.getByLabel('Filter by Tag').press('Enter');
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await capture('mobile-play');
  const back = page.getByRole('button',{name:'Back to List'});
  await expect(back).toBeInViewport();
  await back.click({trial:true});
  await expect(page.getByLabel('Edit action Step into shadow')).toBeInViewport();
  await page.getByLabel('Search actions').fill('hidden-by-search');
  await page.getByLabel('Filter actions').selectOption('Item');
  await page.getByRole('button',{name:'Import JSON',exact:true}).click();
  await page.getByLabel('Blueprint JSON').fill(JSON.stringify(example));
  await page.getByText('Review bindings').click();
  await expect(page.getByText('Import spell',{exact:true})).toBeDisabled();
  await capture('binding');
  await page.getByLabel('Bind Mutagen').selectOption('tox');
  await expect(page.getByLabel('Restore 1 target')).toHaveValue('tox');
  await expect(page.getByLabel('Spend 1 target').last()).toHaveValue('tox');
  await page.getByText('Import spell',{exact:true}).click();
  await expect(page.getByLabel('Search actions')).toHaveValue('');
  await expect(page.locator('.play-action').first()).toContainText('Mutagen Surge');
  const spell = page.locator('.play-action').filter({hasText:'Mutagen Surge'});
  await expect(spell).toHaveCount(1);
  const prime = spell.getByRole('group',{name:'Mutagen Surge · Prime'});
  const use = spell.getByRole('group',{name:'Mutagen Surge · Metabolize'});
  await expect(use.getByText('Cast')).toBeDisabled();
  await prime.getByText('Cast').click();
  await expect(prime.getByText('Cast')).toBeDisabled();
  await expect(page.locator('.desk-meter').first()).toContainText('1 / 4');
  await use.getByText('Cast').click();
  await expect(page.locator('.desk-attributes')).toContainText('12');
  await page.setViewportSize({width:1440,height:960});
  await page.locator('.characters-page').evaluate(el => { el.scrollTop = 0; });
  await capture('play');
  await expect(page.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0].inventory[0].quantity)).toBe(1);
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(use.getByText('Cast')).toBeDisabled();
  await page.getByLabel('Edit action Metabolize').click();
  await page.getByRole('button',{name:'Otomasyon',exact:true}).click();
  await expect(page.getByLabel('Spend 1 target')).toHaveValue('tox');
  await page.getByLabel('Spend 1 target').selectOption('ap');
  await page.getByRole('dialog').getByText('Kaydet').click();
  await expect(use.getByText('Cast')).toBeEnabled();
  await page.getByText('Time & rests').click();
  for (let i=0;i<3;i++) await page.getByRole('button',{name:'End Turn',exact:true}).click();
  await expect(page.locator('.desk-attributes')).toContainText('10');
});

test('self-consuming item survives reload, combined costs and bad input never partially apply', async ({ page }) => {
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const item = JSON.parse(readFileSync('docs/blueprints/action-blueprints.md','utf8').split('```json')[2].split('```')[0]);
  const open = async (payload: unknown) => {
    await page.getByRole('button',{name:'Import JSON',exact:true}).click();
    await page.getByLabel('Blueprint JSON').fill(JSON.stringify(payload));
    await page.getByText('Review bindings').click();
  };
  await open({...item, surprise:true});
  await expect(page.getByRole('alert')).toContainText('surprise');
  await page.getByLabel('Close studio').click();
  await open(item);
  await page.getByText('Import item',{exact:true}).click();
  await page.locator('.play-action').filter({hasText:'Drink'}).getByText('Use',{exact:true}).click();
  await expect(page.locator('.desk-meter').first()).toContainText('4 / 4');
  await expect(page.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(page.locator('.play-action').filter({hasText:'Drink'})).toContainText('would exceed');
  const stock = () => page.evaluate(() => JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0].inventory[1].quantity);
  expect(await stock()).toBe(1);
  const spend = {kind:'bar',name:'AP',amount:3};
  await open({version:1,type:'spell',name:'Double charge',actions:[{name:'Double',costs:[spend,spend],gains:[spend]}]});
  await page.getByText('Import spell',{exact:true}).click();
  const double = page.locator('.play-action').filter({hasText:'Double charge'});
  await expect(double).toContainText('Needs 6 AP');
  await expect(double.getByText('Cast',{exact:true})).toBeDisabled();
  await expect(page.locator('.desk-meter').first()).toContainText('4 / 4');
  expect(await stock()).toBe(1);
});

test('native transfer remaps self to the new stack and never charges the original', async ({page}) => {
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const item = JSON.parse(readFileSync('docs/blueprints/action-blueprints.md','utf8').split('```json')[2].split('```')[0]);
  await page.getByRole('button',{name:'Import JSON',exact:true}).click();
  await page.locator('.studio-dialog input[type=file]').setInputFiles({
    name:'tonic.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(item)),
  });
  await page.getByText('Import item',{exact:true}).click();
  await page.getByRole('button',{name:'Inventory',exact:true}).click();
  await page.getByRole('button',{name:'More '+item.name,exact:true}).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button',{name:'Export',exact:true}).last().click();
  await page.getByRole('button',{name:'Create JSON',exact:true}).click();
  const file = await (await downloading).path();
  await page.getByRole('button',{name:'Add Item',exact:true}).click();
  await page.getByRole('button',{name:/Import Item/}).click();
  await page.getByLabel('Open JSON file').setInputFiles(file);
  await page.getByRole('button',{name:'Import Item',exact:true}).click();
  await expect(page.locator('.iv-item').filter({hasText:item.name})).toHaveCount(2);
  await page.getByRole('button',{name:'Character',exact:true}).click();
  await goPlay(page);
  const tonics = page.locator('.play-action').filter({hasText:'Drink'});
  await tonics.last().getByText('Use',{exact:true}).click();
  await expect(page.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0]
    .inventory.slice(1).map((item: {quantity:number}) => item.quantity))).toEqual([2,1]);
});

test('ambiguous resources, broken legacy data and empty plans require repair', async ({page}) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    data[0].bars.push({id:'ap2',name:'AP',currentValue:'5',maxValue:'6'});
    data[0].spells[0].actions[0].automation = {costs:42};
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(page.getByText(/Invalid automation/)).toBeVisible();
  await page.getByLabel('Edit action Step into shadow').click();
  await expect(page.getByRole('dialog').getByText('Kaydet')).toBeDisabled();
  await page.getByLabel('Close studio').click();
  await page.getByRole('button',{name:'Import JSON',exact:true}).click();
  await page.getByLabel('Blueprint JSON').fill(JSON.stringify(example));
  await page.getByText('Review bindings').click();
  await expect(page.getByLabel('Bind AP')).toBeVisible();
  await page.getByLabel('Bind AP').selectOption('ap2');
  await expect(page.getByLabel('Spend 1 target').first()).toHaveValue('ap2');
  await expect(page.getByLabel('Requirements 1 target')).toHaveValue('ap2');
  await expect(page.getByText('Import spell',{exact:true})).toBeDisabled();
});

test('a roll resolves one branch and repeated curses accumulate on one persistent status', async ({page}) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const c = data[0];
    c.bars[0].currentValue = '4';
    c.mainAttributes.push({id:'cha',name:'CHA',value:'0'});
    const action = c.spells[0].actions[0];
    action.name = 'Branching cast';
    action.automation = { conditions:[], costs:[{ kind:'bar', name:'AP', targetId:'ap', amount:1 }], gains:[], statuses:[] };
    action.rollResolution = { modifierId:'cha_mod',outcomes:[
      {max:5,label:'Failure branch',description:'Permanent curse',curse:{key:'qa-curse',name:'QA curse',amount:-1}},
      {label:'Success branch',description:'Success only'},
    ]};
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const cast = page.locator('.play-action').getByRole('button',{name:'Cast',exact:true});
  await cast.click();
  await expect(page.locator('.cast-result')).toContainText('Failure branch');
  await expect(page.locator('.desk-condition')).toContainText('-1 to dice rolls');
  await cast.click();
  await expect(page.locator('.desk-condition')).toHaveCount(1);
  await expect(page.locator('.desk-condition')).toContainText('-2 to dice rolls');
  await expect(page.locator('.desk-meter').first()).toContainText('2 / 4');
  await expect(page.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(page.locator('.desk-condition')).toContainText('-2 to dice rolls');
});

test('cast results name the spell and send the same calculations and DM instruction to Discord', async ({page}) => {
  const messages: Array<{message:string}> = [];
  await page.route('**/api/send-message', async route => {
    messages.push(route.request().postDataJSON());
    await route.fulfill({ json: { success:true } });
  });
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const spell = data[0].spells[0];
    spell.name = 'Frost Mend';
    const action = spell.actions[0];
    action.name = 'Cast';
    action.category = 'Heal';
    action.description = 'DM: Target makes a CON save, DC 15.';
    action.automation = { conditions:[], costs:[{ kind:'bar', name:'AP', targetId:'ap', amount:1 }], gains:[], statuses:[] };
    action.macros = [{ id:'heal', name:'Healing', formula:'30 + 5 * 2', resultFormat:'percent' }];
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await page.getByLabel('Action type',{exact:true}).selectOption('Attack');
  await expect(page.locator('.play-action')).toHaveCount(0);
  await page.getByLabel('Action type',{exact:true}).selectOption('Heal');
  const action = page.locator('.play-action');
  await expect(action.getByRole('heading',{name:'Frost Mend'})).toBeVisible();
  await action.getByRole('button',{name:'Cast',exact:true}).click();
  const report = action.locator('.cast-result');
  await expect(report).toContainText('Healing: %40');
  await expect(report).toContainText('CON save, DC 15');
  await report.getByRole('button',{name:'Send to Discord'}).click();
  await expect(report).toContainText('Sent to Discord');
  expect(messages).toHaveLength(1);
  expect(messages[0].message).toContain('Healing: %40');
  expect(messages[0].message).toContain('CON save, DC 15');
  await expect(page.locator('.desk-meter').first()).toContainText('2 / 4');
});

test('a combat natural 20 restores a depleted Countermelody without counting a noncombat roll', async ({page}) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const character = data[0], action = character.spells[0].actions[0];
    action.automation = { conditions:[], costs:[{kind:'bar',name:'AP',targetId:'ap',amount:1}], gains:[], statuses:[] };
    action.macros = [{id:'test-roll',name:'Attack',formula:'1d20'}];
    character.inCombat = false;
    character.statuses = [{ id:'violin-status', name:'Violin', active:true, effects:[], duration:'-', description:'',
      actions:[{ id:'counter', name:'Countermelody', description:'', cost:'', usageRemaining:'0', maxUsage:'1',
        replenishOnNatural20:true, automation:{conditions:[],costs:[],gains:[],statuses:[]} }] }];
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const cast = page.getByRole('button',{name:'Cast',exact:true});
  const counter = page.locator('.play-action').filter({hasText:'Countermelody'});
  await cast.click();
  await expect(counter).toContainText('0 / 1 uses');
  await page.getByRole('button',{name:'Savaş dışı · AP yok'}).click();
  await cast.click();
  await expect(counter).toContainText('1 / 1 uses');
  await expect(page.locator('.cast-result')).toContainText('Natural 20');
});

test('Heal chooses targets once, cancels safely, and ignores AP only out of combat', async ({ page }) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const spell = data[0].spells[0];
    spell.name = 'Heal';
    spell.description = 'Her hedef maksimum HP üzerinden iyileşir.';
    Object.assign(spell.actions[0], {
      name:'Cast', category:'Heal', description:'Hedef sayısını seç.',
      automation:{ extraTargetAP:1, conditions:[], costs:[{kind:'bar', name:'AP', targetId:'ap', amount:2}], gains:[], statuses:[] },
      macros:[{id:'heal',name:'Healing',formula:'30 + 2 * 12',resultFormat:'percent'}],
    });
    localStorage.setItem('battleTrackerLocalCharacters', JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const card = page.locator('.play-action');
  const cast = card.getByRole('button',{name:'Cast', exact:true});
  const ap = page.locator('.desk-meter').first();
  const dialog = page.getByRole('dialog',{name:'Heal'});
  const confirm = dialog.getByText('Onayla');
  await page.getByLabel('Favorite · Heal',{exact:true}).click();
  await page.getByRole('button',{name:'Favorites',exact:true}).click();
  await expect(cast).toBeVisible();
  await page.getByText('Sheet Health Check',{exact:true}).click();
  await expect(page.locator('.play-utilities')).toContainText('sorun bulunmadı');
  await page.getByText('Sheet Health Check',{exact:true}).click();
  const before=await ap.textContent();
  await page.getByRole('button',{name:/Test Mode/}).click();
  await cast.click();
  await confirm.click();
  await expect(card).toContainText('Test · Hedef');
  await expect(ap).toHaveText(before!);
  await expect(card.getByText('Send to Discord')).toHaveCount(0);
  await page.getByRole('button',{name:/Test Mode/}).click();
  await expect(card).toContainText('Ek hedef başına 1 AP');
  await expect(card.locator('.action-summary')).toContainText('Hedef başına +%54 HP');
  await cast.click();
  await dialog.getByLabel('Hedef ekle').click();
  await expect(dialog).toContainText('Toplam 3 AP');
  await expect(dialog).toContainText('2 hedef');
  await expect(dialog).toContainText('Hedef başına +%54 HP');
  await expect(dialog).toContainText('3 → 0');
  await dialog.getByLabel('Hedef ekle').click();
  await expect(confirm).toBeDisabled();
  await expect(dialog).toContainText('1 AP eksik');
  await dialog.getByText('Vazgeç').click();
  await expect(ap).toContainText('3 / 4');
  await cast.click();
  await dialog.getByLabel('Hedef ekle').click();
  await confirm.click();
  await expect(ap).toContainText('0 / 4');
  await expect(card.locator('.cast-result strong')).toHaveText('2 hedefin her biri maksimum HP’sinin %54 kadarını geri kazanır.');
  await expect(cast).toBeDisabled();
  await page.locator('.combat-mode').click();
  await page.setViewportSize({width:390,height:844});
  await cast.click();
  await dialog.getByRole('spinbutton').fill('4');
  await expect(dialog).toContainText('Savaş dışında AP harcanmaz');
  await expect(dialog).toContainText('Toplam 0 AP');
  await confirm.click();
  await expect(card.locator('.cast-result strong')).toContainText('4 hedef');
  await expect(ap).toContainText('0 / 4');
  await expect(page.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(page.locator('.combat-mode')).toHaveAttribute('aria-pressed','false');
  await expect(cast).toBeEnabled();
});

test('Reaction AP adds targets without increasing the Combat AP cost and reports both outcomes first', async ({page}) => {
  const sent:string[] = [];
  await page.route('**/api/send-message', async route => {
    sent.push(route.request().postDataJSON().message);
    await route.fulfill({json:{success:true}});
  });
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    data[0].bars = [{id:'bar_cap',name:'Combat AP', currentValue:'4',maxValue:'4'},
      {id:'bar_rap',name:'Reaction AP',currentValue:'2',maxValue:'2'}];
    Object.assign(data[0].spells[0].actions[0], {
      name:'Cast', resultText:'Hasar kadar iyileşir. Tam HP ile 2 AP indirim.',
      automation:{extraTargetAP:1,extraTargetAPType:'reaction',conditions:[],gains:[],statuses:[],
        costs:[{kind:'bar',name:'Combat AP',amount:2,targetId:'bar_cap'}]},
    });
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const cast = page.getByRole('button',{name:'Cast',exact:true});
  const confirm = page.getByText('Onayla');
  const dialog = page.locator('.target-dialog');
  const plus = page.getByLabel('Reaction AP ekle');
  await cast.click();
  await expect(dialog.getByRole('spinbutton')).toHaveValue('0');
  await expect(dialog).toContainText('1 hedef');
  await plus.click();
  await expect(dialog).toContainText('2 hedef');
  await plus.click();
  await expect(plus).toBeDisabled();
  await expect(dialog).toContainText('Toplam 2 Combat AP + 2 Reaction AP');
  await confirm.click();
  const headline = '3 hedef · Hasar kadar iyileşir. Tam HP ile 2 AP indirim.';
  await expect(page.locator('.cast-result strong')).toHaveText(headline);
  await page.getByRole('button',{name:'Send to Discord'}).click();
  await expect.poll(()=>sent[0]?.split('\n')[0]).toBe(headline);
  const meters = page.locator('.desk-meter');
  await expect(meters.first()).toContainText('2 / 4');
  await expect(meters.last()).toContainText('0 / 2');
  await cast.click();
  await expect(plus).toBeDisabled();
  await confirm.click();
  await expect(page.locator('.cast-result strong')).toContainText('1 hedef');
  await expect(meters.first()).toContainText('0 / 4');
  await expect(meters.last()).toContainText('0 / 2');
});

test('start choices, kill credits, and rerolls replace curses without repaying', async ({page}) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const c=data[0];
    c.inCombat=false;
    c.rerolls=1;
    c.bars.push({id:'bar_rap',name:'Reaction AP',currentValue:'2',maxValue:'2',mode:'resource'});
    c.mainAttributes.push({id:'wis',name:'Wisdom',value:'0'});
    c.inventory=[{id:'coat',name:'Coat',equipped:true,quantity:1,actions:[],macros:[],effects:[],
      battleStart:[{id:'light',kind:'choice',label:'Lighting',options:[
        {label:'Moonlight',bonus:{advantage:true,reaction:2,perKill:1}},
        {label:'Sunlight',bonus:{initiative:2,reaction:1}},
      ]}]}];
    Object.assign(c.spells[0].actions[0],{
      name:'Cast',usageRemaining:'2',maxUsage:'2',
      automation:{conditions:[],costs:[{kind:'bar',name:'AP',amount:1}],gains:[],statuses:[]},
      rollResolution:{modifierId:'wis_mod',outcomes:[
        {max:5,label:'Failure',description:'Cursed',curse:{key:'bad',name:'Bad luck',amount:-1}},
        {label:'Success',description:'Safe'},
      ]},
    });
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await page.locator('.combat-mode').click();
  const begin=page.getByText('Initiative at ve başla');
  await expect(begin).toBeDisabled();
  await page.getByText('Moonlight').click();
  await begin.click();
  await expect(page.locator('.desk-meter').last()).toContainText('4');
  await page.getByLabel('Kill ekle').click();
  await page.evaluate(()=>{ Math.random=()=>0; });
  await page.locator('.play-action').getByText('Cast',{exact:true}).click();
  await expect(page.locator('.desk-condition')).toContainText('Bad luck');
  await page.evaluate(()=>{ Math.random=()=>0.95; });
  await page.locator('.cast-result .reroll-btn').click();
  await page.locator('.cast-result').getByRole('button',{name:'Savaş · 1',exact:true}).click();
  await expect(page.locator('.desk-condition')).toHaveCount(0);
  await expect(page.locator('.cast-result strong')).toContainText('Safe');
  await expect(page.locator('.desk-meter').first()).toContainText('2 / 4');
  await expect(page.locator('.action-summary')).toContainText('1 / 2 uses');
  await expect(page.locator('.roll-counters')).toContainText('0 savaşa özel · 1 genel');
  await expect(page.locator('.sheet-live')).toHaveText(/Yerel kayıt|Güncel|Savaşta kayıtlı/);
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(page.locator('.roll-counters')).toContainText('Kill 1');
  await page.getByText('Time & rests').click();
  await page.getByRole('button',{name:'End Battle',exact:true}).click();
  await expect(page.getByLabel('Kill ekle')).toHaveCount(0);
  await expect(page.locator('.desk-meter').last()).toContainText('2');
  await expect(page.locator('.roll-counters')).toContainText('Reroll 1');
});

test('equipment traits are searchable without adding statuses or permanent character tags',async({page})=>{
  await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    data[0].inventory=[true,false].map((equipped,i)=>({
      id:'gear'+i,name:i?'Seal':'Crown',equipped,quantity:1,effects:[],actions:[],macros:[],
      grantedTraits:i?['Social']:['Understand All Languages']
    }));
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await page.getByRole('button',{name:'Tags',exact:true}).first().click();
  await expect(page.getByLabel('Understand All Languages etkin')).toBeVisible();
  await expect(page.getByLabel('Social devre dışı')).toBeVisible();
  await page.getByPlaceholder('Etiket, statü veya ekipman ara…').fill('Languages');
  await expect(page.getByLabel('Understand All Languages etkin')).toBeVisible();
  await expect(page.getByLabel('Social devre dışı')).toHaveCount(0);
});

test('quick roll can be repeated using a general reroll',async ({page})=>{
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await page.getByLabel('Genel reroll ekle').click();
  await page.getByRole('button',{name:'Quick Roll',exact:true}).first().click();
  await page.getByRole('button',{name:'d20',exact:true}).first().click();
  await page.evaluate(()=>{ Math.random=()=>0; });
  await page.getByRole('button',{name:'Roll',exact:true}).first().click();
  const popup=page.locator('.sheet-roll-popup');
  await expect(popup.locator('strong')).toContainText('Quick Roll · 1');
  await page.evaluate(()=>{ Math.random=()=>0.99; });
  await popup.locator('.reroll-btn').click();
  await popup.getByRole('button',{name:'Karakter · 1',exact:true}).click();
  await expect(popup.locator('strong')).toContainText('Quick Roll · 20');
  await expect(popup.locator('.reroll-btn')).toBeDisabled();
});

test('resistance list handles immunity, damage, weakness and preserves ten on reload',async({page})=>{
  await page.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    data[0].resistances=[
      {id:'cold',name:'Cold',value:'-25'},{id:'acid',name:'Acid',value:'10'},
      {id:'heat',name:'Heat',value:'50'},{id:'mind',name:'Mind',value:' IMMuNiTy '},
      {id:'toxin',name:'Toxin',value:'-40'}
    ];
    data[0].inventory=[{id:'ring',name:'Ring',quantity:1,equipped:true,actions:[],macros:[],
      effects:[{targetId:'toxin',effectType:'attribute',value:'immune'}]}];
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const list=page.locator('.resistance-list');
  await expect(list.locator('b')).toHaveText(['IMMUNE','IMMUNE','%50','%10','−%25']);
  await list.getByText('Heat').click();
  await list.getByRole('spinbutton').fill('100');
  await expect(list.locator('output')).toHaveText('Alınan hasar · 50');
  await list.getByText('Cold').click();
  await expect(list.locator('output')).toHaveText('Alınan hasar · 125');
  await list.getByText('Toxin').click();
  await expect(list.locator('output')).toHaveText('Alınan hasar · 0');
  await page.getByRole('button',{name:'Attributes',exact:true}).click();
  await page.getByRole('button',{name:'Resistances',exact:true}).click();
  await page.getByLabel('Resistance Acid',{exact:true}).fill('immune');
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await expect(list.locator('b')).toHaveText(['IMMUNE','IMMUNE','IMMUNE','%50','−%25']);
});

test('combos keep spell modes, repetitions and ordering, and cast only the chosen step', async ({page},info)=>{
  await page.evaluate(()=>{
    const key='battleTrackerLocalCharacters';
    const data=JSON.parse(localStorage.getItem(key)!);
    const action=(name:string,id:string)=>({id,name,description:'Choose your target',cost:'',usageRemaining:'',
      automation:{conditions:[],costs:[{kind:'bar',name:'AP',targetId:'ap',amount:1}],gains:[],statuses:[]},
      macros:[{id:'roll',name:'Result',formula:'1d20'}]});
    data[0].spells=[
      {id:'song',name:'Magical Melodies',actions:[action('Calming Melody','calm'),action('Happy Melody','happy')]},
      {id:'heal',name:'Heal',actions:[action('Cast','cast')]},
    ];
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();
  const open=page.getByRole('button',{name:'Load Character Sheet'});
  await open.click();await goPlay(page);
  const tab=page.getByRole('button',{name:'Combo',exact:true});
  const modal=page.getByRole('dialog');
  const quick=page.getByRole('button',{name:'Combo’ya ekle · Magical Melodies · Calming Melody'});
  await quick.click();
  await modal.getByLabel('Combo adı').fill('Açılış');
  await modal.getByText('Oluştur ve ekle').click();
  await quick.click();
  await modal.getByText('Açılış').click();
  await tab.click();
  const card=page.getByRole('article',{name:'Açılış'});
  await card.getByTitle('Adım ekle').click();
  await modal.getByLabel('Aksiyon ara').fill('heal');
  await modal.getByRole('button',{name:/Heal/}).click();
  await modal.getByLabel('Aksiyon ara').fill('happy');
  await modal.getByRole('button',{name:/Happy Melody/}).click();
  await modal.getByText('Bitti').click();
  const steps=card.getByRole('listitem');
  await expect(steps).toHaveCount(4);
  await card.getByText('Düzenle').click();
  await steps.nth(1).locator('.combo-grip').dragTo(steps.nth(3));
  await expect(steps.locator('h4')).toHaveText(['Magical Melodies · Calming Melody','Heal','Magical Melodies · Happy Melody','Magical Melodies · Calming Melody']);
  await steps.first().getByTitle('Adımı çoğalt').click();
  await expect(steps).toHaveCount(5);
  await steps.nth(1).getByTitle('Listeden çıkar').click();
  await card.getByText('Bitti').click();
  await expect(page.locator('.desk-meter').first()).toContainText('3 / 4');
  await page.reload();
  await open.click();await goPlay(page);
  await tab.click();
  await expect(steps).toHaveCount(0);
  await page.getByLabel('Combo ara').fill('happy melody');
  await expect(card).toBeVisible();
  await page.getByLabel('Combo ara').fill('yok');
  await expect(card).toHaveCount(0);
  await page.getByLabel('Combo ara').fill('acilis');
  await card.locator('.combo-toggle').click();
  await expect(steps).toHaveCount(4);
  await expect(page.locator('.desk-meter').first()).toContainText('3 / 4');
  await steps.last().getByText('Cast',{exact:true}).click();
  await expect(card.locator('.cast-result')).toHaveCount(1);
  await expect(steps.last().locator('.cast-result')).toBeVisible();
  await expect(page.locator('.desk-meter').first()).toContainText('2 / 4');
  await card.screenshot({path:info.outputPath('combo.png')});
  await page.setViewportSize({width:390,height:844});
  await card.getByText('Düzenle').click();
  await steps.first().getByTitle('Aşağı taşı').click();
  await expect(steps.first().locator('h4')).toHaveText('Heal');
  await card.screenshot({path:info.outputPath('combo-mobile.png')});
  expect(await card.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
  await card.getByText('Sil',{exact:true}).click();
  await modal.getByText('Combo’yu sil').click();
  await expect(card).toHaveCount(0);
  await page.getByLabel('Filter actions').selectOption('All');
  await expect(quick).toBeVisible();
});

test('infection chooses three components and refills limited productions manually',async({page})=>{
  await page.evaluate(()=>{
    const people=JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    for(const c of people){
      c.spells=[{id:'infection',name:'Infecto Parabellum',description:'Choose a mixture',magicSchool:'Poxmaster',level:'3',
        totalUsage:'3',usageRemaining:'2',resourceCost:'2 AP',macros:[],actions:[{
          id:'mix',name:'Karışım hazırla',description:'Choose three effects',cost:'',usageRemaining:'',manualOutcome:true,mechanic:'infection',
          mixture:{count:3,effects:Array.from({length:10},(_,i)=>'Component '+i)},
          automation:{conditions:[],costs:[{name:'AP',kind:'bar',targetId:'ap',amount:2}],gains:[],statuses:[]}
        }]}];
    }
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(people));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const card=page.locator('.play-action').filter({hasText:'Infecto Parabellum'});
  const cast=card.getByRole('button',{name:'Cast',exact:true});
  await expect(card).toContainText('2 / 3 uses');
  await expect(cast).toBeDisabled();
  for(const i of [0,2,6])await card.getByRole('checkbox',{name:'Component '+i,exact:true}).check();
  await expect(cast).toBeEnabled();
  await cast.click();
  await expect(card).toContainText('1 / 3 uses');
  await card.getByRole('button',{name:'Üretim hakkı +1'}).click();
  await expect(card).toContainText('2 / 3 uses');
  await card.getByRole('button',{name:'Üretim hakkı +1'}).click();
  await expect(card).toContainText('3 / 3 uses');
  await expect(card.getByRole('button',{name:'Üretim hakkı +1'})).toBeDisabled();
});

test('default potion folders and inventory potion actions stay in Item', async ({page})=>{
  const open=page.getByRole('button',{name:'Load Character Sheet'});
  await open.click();await goPlay(page);
  const savedFolders=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0].inventoryFolders);
  await expect.poll(savedFolders).toEqual(expect.arrayContaining([
    expect.objectContaining({name:'Consumable',parentId:null}),
    expect.objectContaining({name:'Potions',parentId:'default_inventory_consumable'})
  ]));
  await page.evaluate(()=>{
    const key='battleTrackerLocalCharacters', data=JSON.parse(localStorage.getItem(key)!);
    const sheet=data[0], potions=sheet.inventoryFolders.find((f:any)=>f.name==='Potions');
    sheet.inventoryFolders.push({id:'recipe',name:'Recipes',parentId:potions.id,color:'#66ff00'});
    const item=(id:string,name:string,folderId:string|null)=>({id,name,folderId,description:'',quantity:2,equipped:false,effects:[],actions:[{
      id:id+'-use',name:'Use',description:'Use item',cost:'',usageRemaining:'',
      automation:{conditions:[],costs:[{kind:'item',name,targetId:id,amount:1}],gains:[],statuses:[]}
    }]});
    sheet.inventory=[item('potion','Test Potion',potions.id),item('recipe-potion','Recipe Potion','recipe'),item('gear','Other Gear',null)];
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();
  await open.click();await goPlay(page);
  const filter=(name:string)=>page.locator('.desk-tabs').getByRole('button',{name,exact:true});
  await filter('Item').click();
  const potion=page.getByRole('group',{name:'Test Potion',exact:true});
  await expect(potion).toContainText('Item');
  await expect(page.getByRole('group',{name:'Recipe Potion',exact:true})).toBeVisible();
  await expect(page.getByRole('group',{name:'Other Gear',exact:true})).toHaveCount(0);
  await potion.getByText('Use',{exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0].inventory[0].quantity)).toBe(1);
  await potion.getByRole('button',{name:'Combo’ya ekle · Test Potion'}).click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel('Combo adı').fill('Potions');
  await modal.getByText('Oluştur ve ekle').click();
  await filter('Combo').click();
  const combo=page.getByRole('article',{name:'Potions'});
  await expect(combo.getByRole('listitem')).toContainText('Item');
  await combo.getByTitle('Adım ekle').click();
  await modal.getByRole('button',{name:'Item',exact:true}).click();
  await expect(modal.getByRole('button',{name:/Recipe Potion/})).toBeVisible();
  await expect(modal.getByRole('button',{name:/Other Gear/})).toHaveCount(0);
  await modal.getByText('Bitti').click();
  await filter('Equipment').click();
  await expect(potion).toHaveCount(0);
  await expect(page.getByRole('group',{name:'Other Gear',exact:true})).toBeVisible();
});

test('self status immunity can cancel before payment or block only the status',async({page})=>{
  await page.evaluate(()=>{
    const key='battleTrackerLocalCharacters';
    const data=JSON.parse(localStorage.getItem(key)!);
    data[0].resistances=[{id:'resistance_poison',name:'Poison',value:'immune'}];
    data[0].spells[0].actions[0].automation={
      conditions:[],costs:[{kind:'bar',name:'AP',targetId:'ap',amount:1}],gains:[],
      statuses:[{name:'Mist',tags:['Poison'],description:'Cloud',unit:'round',duration:2,modifiers:[]}]
    };
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const cast=page.getByRole('button',{name:'Cast',exact:true});
  const dialog=page.getByRole('dialog',{name:'Statü bağışıklığı'});
  await cast.click();
  await dialog.getByText('Vazgeç').click();
  await expect(page.locator('.desk-meter').first()).toContainText('3 / 4');
  await cast.click();
  await dialog.getByText('Statüyü engelle').click();
  await expect(page.locator('.cast-result')).toContainText('Mist engellendi');
  await expect(page.locator('.desk-condition')).toHaveCount(0);
  await expect(page.locator('.desk-meter').first()).toContainText('2 / 4');
  await cast.click();
  await dialog.getByText('Yine de uygula').click();
  await expect(page.locator('.desk-condition')).toContainText('Mist');
});

test('Talents share actions, modifiers, usage and live persistence with Play',async({page})=>{
  const open=page.getByRole('button',{name:'Load Character Sheet'});
  const talent=page.locator('.sheet-tabs').getByRole('button',{name:'Talent',exact:true});
  const panel=page.getByRole('region',{name:'Talent',exact:true});
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0]);
  await open.click();await goPlay(page);await talent.click();
  await expect(panel.getByText('Henüz talent yok')).toBeVisible();
  await panel.getByText('Talent ekle').click();
  await panel.getByLabel('Talent adı').fill('Navigator');
  await panel.getByLabel('Grup',{exact:true}).fill('Travel');
  await panel.getByRole('button',{name:'Oluştur'}).click();
  await panel.getByLabel('Açıklama',{exact:true}).fill('Read a route.');
  await panel.getByText('Bonus ekle').click();
  await panel.getByLabel('Değer veya formül').fill('3');
  await panel.getByText('Deney zarları ve savaş ödülleri').click();
  await panel.getByLabel('Başarısız deney zarlarını sınırsız tekrar et').check();
  await panel.getByRole('button',{name:'Aksiyon ekle'}).click();
  await panel.getByLabel('Aksiyon adı').fill('Trace route');
  await panel.getByRole('button',{name:'Zar ekle'}).click();
  await panel.getByLabel('Formül',{exact:true}).fill('1d20 + @per');
  await panel.getByText('Kullanım ve yenilenme').click();
  await panel.getByLabel('Remaining',{exact:true}).fill('2');
  await panel.getByLabel('Max',{exact:true}).fill('2');
  await panel.getByText('Düzenlemeyi bitir').click();
  await expect(panel).toContainText('14–33');
  await expect(panel).toContainText('∞ Deney reroll');
  await panel.getByText('Use',{exact:true}).click();
  await expect.poll(async()=>(await saved()).features?.[0].actions[0].usageRemaining).toEqual('1');
  await page.reload();await open.click();await goPlay(page);
  await page.locator('.desk-tabs').getByRole('button',{name:'Talent',exact:true}).click();
  await expect(page.getByRole('group',{name:'Navigator · Trace route'})).toContainText('1 / 2');
  await page.getByText('Talent sayfasını aç').click();
  await panel.getByRole('button',{name:'Düzenle · Navigator'}).click();
  await panel.getByLabel('Etkin',{exact:true}).uncheck();
  await panel.getByText('Düzenlemeyi bitir').click();
  await expect(panel.getByText('Use',{exact:true})).toBeDisabled();
  await expect(panel).toContainText('11–30');
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Sheet section').selectOption('play');
  await page.getByLabel('Sheet section').selectOption('features');
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  await panel.getByRole('button',{name:'Düzenle · Navigator'}).click();
  page.once('dialog',d=>void d.accept());
  await panel.getByText('Talent sil').click();
  await expect.poll(async()=>(await saved()).features).toEqual([]);
});

test('action editor saves damage, bindings and usage as one edit and can cancel a manual edit', async ({page}, info) => {
  await page.route('**/api/send-message', route => route.abort());
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const spell = data[0].spells[0];
    spell.localVariables = [{id:'bonus',value:'3',description:'Extra damage'}];
    spell.actions.push({...spell.actions[0],id:'bolt',name:'Lightning bolt',category:'Attack',
      macros:[{id:'hit',name:'Attack',formula:'1d20'},{id:'dmg',name:'Damage',formula:'1d6 + @@bonus'}],
      battleEvent:[{label:'Hedef',effects:[{kind:'damage',attackRoll:0,amountRoll:1,type:'Lightning'}]}],
      automation:{conditions:[],costs:[{kind:'bar',targetId:'ap',name:'AP',amount:1}],gains:[],statuses:[]}
    });
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  const load = page.getByRole('button',{name:'Load Character Sheet'});
  await load.click();await goPlay(page);
  const dialog = page.getByRole('dialog',{name:'Aksiyonu düzenle'});
  const open = page.getByLabel('Edit action Step into shadow');
  await open.click();
  await dialog.getByText('Formül ekle').click();
  await dialog.getByLabel('Damage formülü',{exact:true}).fill('15');
  await dialog.getByText('Vazgeç').click();
  await open.click();
  await expect(dialog.getByText('Henüz zar yok.',{exact:false})).toBeVisible();
  await dialog.getByText('Formül ekle').click();
  await dialog.getByText('Kaydet').click();
  await expect(page.locator('.play-action')).toContainText('Hasar 1–6');
  await page.getByLabel('Edit action Lightning bolt').click();
  await dialog.getByLabel('Damage formülü',{exact:true}).fill('2d6 + @@bonus');
  await expect(dialog.locator('output').last()).toHaveText('Hasar 5–15');
  await page.screenshot({path:info.outputPath('editor-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:info.outputPath('editor-mobile.png')});
  const section = (label:string) => dialog.locator('nav').getByRole('button',{name:label});
  await dialog.getByLabel('Attack formülünü sil').click();
  await expect(dialog.getByRole('alert')).toContainText('bağlı etkileri');
  await dialog.getByLabel('Damage formülü',{exact:true}).fill('40 + @@bonus');
  await dialog.getByText('Yerel değişkenler',{exact:false}).click();
  await dialog.getByLabel('Value',{exact:true}).fill('4');
  await expect(dialog.locator('output').last()).toHaveText('Hasar 44');
  for (const title of ['Formüller','Hedefler','Seçenekler','Etkiler','Özel kurallar','Otomasyon','Genel','Kullanım']) {
    await section(title).click();
    expect(await dialog.locator('.ae-panel').evaluate(el => el.scrollWidth-el.clientWidth),title).toBeLessThanOrEqual(2);
    await expect(dialog.getByText('Kaydet')).toBeInViewport();
  }
  await dialog.getByLabel('Remaining').first().fill('2');
  await dialog.getByLabel('Max').first().fill('3');
  await dialog.getByText(/Ortak büyü hakları/).click();
  await dialog.getByLabel('Remaining').last().fill('5');
  await dialog.getByLabel('Max').last().fill('7');
  await section('Genel').click();
  await dialog.getByLabel('Aksiyon adı').fill('Chain lightning');
  await dialog.getByText('Kaydet').click();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0].spells[0].actions);
  await expect.poll(async () => (await saved())[1].name).toBe('Chain lightning');
  const actions = await saved();
  expect(actions[0].automation).toBeUndefined();
  expect(actions[0].macros).toHaveLength(1);
  expect(actions[1]).toMatchObject({id:'bolt',usageRemaining:'2',maxUsage:'3',macros:[{id:'hit'},{id:'dmg',formula:'40 + @@bonus'}],
    battleEvent:[{effects:[{amountRoll:1,attackRoll:0}]}]});
  await page.reload();
  await load.click();await goPlay(page);
  const card = page.getByRole('group',{name:'Mist walk · Chain lightning'});
  await expect(card).toContainText('Hasar 44');
  await card.getByText('Cast',{exact:true}).click();
  await expect(card.locator('.cast-result')).toContainText('44');
  await expect(card).toContainText('1 / 3 uses');
  await expect(card).toContainText('4 / 7 uses');
});

test('action editor starts on the selected ammunition and keeps shared rolls intact', async ({page}) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const action = data[0].spells[0].actions[0];
    action.macros = [{id:'common',name:'Damage',formula:'3'}];
    action.automation = {conditions:[],costs:[],gains:[],statuses:[]};
    action.options = ['Fire','Cold'].map((label,i) => ({
      label, costs:[{kind:'bar',name:'AP',targetId:'ap',amount:1}],
      macros:[{id:label,name:'Damage',formula:String(20+i)}]
    }));
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  await page.locator('.cast-choice select').selectOption('1');
  await page.getByLabel('Edit action Step into shadow').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Damage formülü',{exact:true})).toHaveValue('21');
  await dialog.getByLabel('Damage formülü',{exact:true}).fill('55');
  await dialog.getByText('Kaydet').click();
  await expect(page.locator('.play-action')).toContainText('Hasar 55');
  await expect.poll(() => page.evaluate(() => {
    const action = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!)[0].spells[0].actions[0];
    return [action.macros[0], ...action.options.map((o:any) => o.macros[0])].map(m => m.formula);
  })).toEqual(['3','20','55']);
});

test('collapsed spell details stay playable and Attack includes damaging variants', async ({page}) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('battleTrackerLocalCharacters')!);
    const spell = data[0].spells[0];
    spell.hidden = true;
    spell.name = 'Purifying Scorch';
    const cast = {...spell.actions[0],name:'Cast',category:'Control',battleEvent:[
      {label:'Cone',effects:[{kind:'damage',type:'Holy',amount:125}]}]};
    spell.actions = [cast];
    data[0].spells.push({...spell,id:'second',name:'Tiggir',actions:[
      {...cast,id:'hp',category:'Utility',battleEvent:[{label:'Area',effects:[{kind:'currentHpDamage',amount:20}]}]}]});
    data[0].generalItems[0].actions = [
      {id:'weapon',name:'Fire',options:[{label:'Shot',macros:[{id:'shot',name:'Hasar',formula:'10'}]}]},
      {id:'refill',name:'Reload',description:'Reload before an attack.'}];
    localStorage.setItem('battleTrackerLocalCharacters',JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button',{name:'Load Character Sheet'}).click();
  await goPlay(page);
  const modes = page.locator('.play-mode');
  await expect(modes).toHaveCount(4);
  const kind = page.getByLabel('Action type',{exact:true});
  await kind.selectOption('Attack');
  await expect(modes).toHaveCount(3);
  await expect(page.getByRole('heading',{name:'Purifying Scorch'})).toBeVisible();
  await expect(modes.filter({hasText:'Reload'})).toHaveCount(0);
  await page.getByLabel('Search actions').fill('scorch');
  await expect(modes).toHaveCount(1);
  await kind.selectOption('Control');
  await expect(modes).toHaveCount(1);
});
