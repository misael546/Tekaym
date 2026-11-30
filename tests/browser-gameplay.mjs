import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const baseURL=process.env.TEKAYM_BASE_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist']});
const errors=[];
async function start(context,label){
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(label+': '+e.message));
 await page.goto(baseURL+'/?e2e=1',{waitUntil:'domcontentloaded'});
 await page.locator('#gameMenu:not(.hidden)').waitFor({timeout:45000});
 await page.locator('#newLocalWorldButton').click();
 await page.locator('#worldCreateModal:not(.hidden)').waitFor();
 await page.locator('#worldNameInput').fill('Escenario E2E');
 await page.locator('#worldSeedInput').fill('24680');
 await page.locator('#worldModeInput').selectOption('survival');
 await page.locator('#worldDifficultyInput').selectOption('normal');
 await page.locator('#confirmWorldCreate').click();
 await page.locator('#hud').waitFor({state:'visible'});
 await page.waitForFunction(()=>Boolean(window.__TEKAYM_E2E__?.snapshot().gameStarted));
 return page;
}
try{
 const desktop=await browser.newContext({viewport:{width:1365,height:768}});
 const page=await start(desktop,'desktop');
 const initial=await page.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 await page.keyboard.down('KeyW');await page.waitForTimeout(550);await page.keyboard.up('KeyW');
 const moved=await page.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 assert.ok(Math.hypot(moved.position.x-initial.position.x,moved.position.z-initial.position.z)>.35,'WASD movement must change player position');
 await page.evaluate(()=>{window.__TEKAYM_E2E__.groundPlayer();window.__TEKAYM_E2E__.jump();});
 await page.waitForFunction(()=>window.__TEKAYM_E2E__.snapshot().jumpVelocity>0);
 await page.waitForTimeout(100);
 const jumped=await page.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 assert.ok(!jumped.grounded&&jumped.jumpVelocity>0,'jump must activate upward movement');
 await page.evaluate(()=>{window.__TEKAYM_E2E__.groundPlayer();window.__TEKAYM_E2E__.spawnTrainingZombie();});
 await page.locator('#knifeHit').click();
 await page.waitForTimeout(100);
 const attacked=await page.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 assert.ok(attacked.zombieHealth.some(h=>h<45),'attack button must damage a zombie in front of the player');
 await page.evaluate(()=>window.__TEKAYM_E2E__.setClock(660));
 await page.waitForFunction(()=>window.__TEKAYM_E2E__.snapshot().night===true);
 const beforeNeeds=await page.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 await page.waitForTimeout(2200);
 const afterNeeds=await page.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 assert.ok(afterNeeds.hunger<beforeNeeds.hunger,'hunger must decrease during survival');
 assert.ok(afterNeeds.thirst<beforeNeeds.thirst,'thirst must decrease during survival');
 await page.evaluate(()=>window.__TEKAYM_E2E__.save());
 assert.ok(await page.evaluate(()=>localStorage.getItem('tekaym-voxel-save-v2-'+localStorage.getItem('tekaym-last-world'))),'world progress must be persisted');
 await page.screenshot({path:'artifacts/browser/desktop-survival-e2e.png'});
 await desktop.close();

 const mobile=await browser.newContext({viewport:{width:844,height:390},screen:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 const phone=await start(mobile,'touch-landscape');
 const beforeMove=await phone.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 await phone.locator('#dpadUp').dispatchEvent('pointerdown',{pointerId:91,pointerType:'touch',isPrimary:true});
 await phone.waitForTimeout(450);
 await phone.locator('#dpadUp').dispatchEvent('pointerup',{pointerId:91,pointerType:'touch',isPrimary:true});
 const afterMove=await phone.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 assert.ok(Math.hypot(afterMove.position.x-beforeMove.position.x,afterMove.position.z-beforeMove.position.z)>.25,'touch d-pad must move the player');
 await phone.evaluate(()=>{window.__TEKAYM_E2E__.groundPlayer();document.querySelector('#touchJump').dispatchEvent(new PointerEvent('pointerdown',{pointerId:92,pointerType:'touch',isPrimary:true,bubbles:true,cancelable:true}));});
 await phone.waitForFunction(()=>window.__TEKAYM_E2E__.snapshot().jumpVelocity>0);
 await phone.waitForTimeout(100);
 const afterJump=await phone.evaluate(()=>window.__TEKAYM_E2E__.snapshot());
 assert.ok(!afterJump.grounded&&afterJump.jumpVelocity>0,'touch jump must activate upward movement');
 await phone.screenshot({path:'artifacts/browser/touch-survival-e2e.png'});
 await mobile.close();
 assert.deepEqual(errors,[],'browser runtime errors: '+errors.join(' | '));
 console.log('Chromium gameplay E2E passed: keyboard movement, jump, zombie combat, night cycle, hunger, thirst, save persistence, touch movement and touch jump.');
}finally{await browser.close();}
