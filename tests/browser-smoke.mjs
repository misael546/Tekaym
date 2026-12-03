import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const baseURL=process.env.TEKAYM_BASE_URL||'http://127.0.0.1:4173';
const output='artifacts/browser';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist']});
const failures=[];
async function openGame(context,label){
 const page=await context.newPage();
 page.on('pageerror',error=>failures.push(label+': '+error.message));
 await page.goto(baseURL,{waitUntil:'domcontentloaded'});
 await page.locator('#gameMenu:not(.hidden)').waitFor({timeout:45000});
 await page.locator('#newLocalWorldButton').click();
 await page.locator('#worldCreateModal:not(.hidden)').waitFor();
 await page.locator('#worldNameInput').fill('Prueba Chromium');
 await page.locator('#worldSeedInput').fill('24680');
 await page.locator('#confirmWorldCreate').click();
 await page.locator('#hud').waitFor({state:'visible'});
 await page.locator('canvas').waitFor({state:'visible'});
 await page.waitForTimeout(1800);
 return page;
}

try {
 // Desktop: boot, create a saved world, run the render loop, open/close inventory and return to menu.
 const desktop=await browser.newContext({viewport:{width:1365,height:768}});
 const page=await openGame(desktop,'desktop');
 assert.equal(await page.locator('#gameMenu').evaluate(el=>el.classList.contains('hidden')),true,'menu should close after world creation');
 assert.ok(await page.locator('canvas').evaluate(el=>el.width>0&&el.height>0),'WebGL canvas must have a drawing buffer');
 const clock=await page.locator('#worldClock').innerText();
 assert.match(clock,/(DÍA|ATARDECER|NOCHE|AMANECER)/,'world clock must be visible');
 await page.screenshot({path:output+'/desktop-gameplay.png'});
 await page.locator('#openInventory').click();
 await page.locator('#inventoryModal:not(.hidden)').waitFor();
 assert.ok(await page.locator('#inventoryGrid .inventoryItem').count()>=0);
 await page.locator('#closeInventory').click();
 await page.locator('#returnMenuButton').click();
 await page.locator('#gameMenu:not(.hidden)').waitFor();
 await page.screenshot({path:output+'/desktop-menu.png'});
 await desktop.close();

 // Touch landscape: verify the actual on-screen controls and the inventory fit inside the viewport.
 const mobile=await browser.newContext({viewport:{width:844,height:390},screen:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 const phone=await openGame(mobile,'touch-landscape');
 for(const id of ['dpadUp','dpadDown','dpadLeft','dpadRight','touchCrouch','touchJump']){
  const control=phone.locator('#'+id);
  assert.equal(await control.isVisible(),true,id+' must be visible in landscape');
  const b=await control.boundingBox();
  assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=844&&b.y+b.height<=390,id+' must stay inside landscape viewport');
 }
 const bar=await phone.locator('#hotbarDock').boundingBox();
 assert.ok(bar&&bar.x>=0&&bar.x+bar.width<=844&&bar.y+bar.height<=390,'hotbar must fit landscape viewport');
 await phone.screenshot({path:output+'/touch-landscape-gameplay.png'});
 await phone.locator('#openInventory').click();
 await phone.locator('#inventoryModal:not(.hidden)').waitFor();
 const panel=await phone.locator('.inventoryPanel').boundingBox();
 assert.ok(panel&&panel.x>=0&&panel.x+panel.width<=844,'inventory panel must fit landscape width');
 await phone.screenshot({path:output+'/touch-landscape-inventory.png'});
 await mobile.close();

 // Touch portrait: check that controls remain reachable instead of being clipped off-screen.
 const portrait=await browser.newContext({viewport:{width:390,height:844},screen:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 const vertical=await openGame(portrait,'touch-portrait');
 for(const id of ['dpadUp','dpadDown','dpadLeft','dpadRight','touchCrouch','touchJump']){
  const b=await vertical.locator('#'+id).boundingBox();
  assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=390&&b.y+b.height<=844,id+' must stay inside portrait viewport');
 }
 await vertical.screenshot({path:output+'/touch-portrait-gameplay.png'});
 await portrait.close();

 assert.deepEqual(failures,[],'browser runtime errors: '+failures.join(' | '));
 console.log('Chromium player smoke tests passed: desktop gameplay, inventory, menu return, touch landscape and portrait.');
} finally {
 await browser.close();
}
