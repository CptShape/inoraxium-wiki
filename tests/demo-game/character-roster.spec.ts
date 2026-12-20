import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const blueprint = JSON.parse(readFileSync('docs/blueprints/character-blueprints.md', 'utf8').split('```json')[1].split('```')[0]);

test.beforeEach(async ({ page }) => {
  await page.route('**/src/lib/auth.ts', route => route.fulfill({ contentType:'application/javascript', body:`
    export const authProvider = {
      getUid: () => localStorage.getItem('roster-test-uid') || 'guest',
      getDisplayName: () => 'QA', onAuthChange(cb) { cb({uid:this.getUid(),email:null,displayName:'QA'}); return () => {}; }
    };
  ` }));
  await page.route('**/src/lib/firestore.ts', route => route.fulfill({ contentType:'application/javascript', body:`
    export * from './firestore.ts?actualRoster';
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
  await expect(page.getByRole('heading',{name:blueprint.name})).toBeVisible();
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
