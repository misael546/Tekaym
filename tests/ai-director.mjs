import assert from 'node:assert/strict';
import {createAIDirector,evaluateDirector,validateDirectorSnapshot,getSurvivalRates} from '../src/ai-director.mjs';

const base={timeOfDay:700,mode:'survival',difficulty:'normal',playerHp:100,hunger:100,thirst:100,recentKills:12,recentDeaths:0,nearbyZombies:0,maxZombies:18,torchProtected:false,safeZone:false,playerCount:1,seed:24680};
const first=evaluateDirector({...base,tick:1},createAIDirector({seed:base.seed}));
const repeat=evaluateDirector({...base,tick:1},createAIDirector({seed:base.seed}));
assert.deepEqual(first,repeat,'same world seed and snapshot must produce the same decision');
assert.ok(first.pressure>=0&&first.pressure<=100,'pressure must remain bounded');
assert.ok(['clear','cloudy','fog','rain','storm'].includes(first.world.weather),'weather must use a supported state');
assert.ok(first.world.weatherIntensity>=0&&first.world.weatherIntensity<=1,'weather intensity must remain bounded');

const daytime=evaluateDirector({...base,timeOfDay:200,tick:2},createAIDirector({seed:base.seed}));
assert.equal(daytime.world.phase,'day');
assert.equal(daytime.spawns.length,0,'daytime must not spawn hostile mobs');

const peaceful=evaluateDirector({...base,difficulty:'peaceful',tick:3},createAIDirector({seed:base.seed}));
assert.equal(peaceful.spawns.length,0,'peaceful mode must disable hostile spawns');

const protectedResult=evaluateDirector({...base,torchProtected:true,tick:4},createAIDirector({seed:base.seed}));
assert.equal(protectedResult.spawns.length,0,'torch-protected areas must not receive hostile spawns');

let memory={...createAIDirector({seed:base.seed}),pressure:100};
let horde=null;
for(let tick=1;tick<=500;tick++){
 const result=evaluateDirector({...base,tick,playerHp:100,hunger:100,thirst:100,recentKills:30},memory);
 memory=result.memory;
 if(result.event==='horde'){horde=result;break;}
}
assert.ok(horde,'high combat pressure at night must eventually trigger a horde event');
assert.ok(horde.spawns.some(spawn=>spawn.archetype==='runner'&&spawn.radiusMin>=26),'horde event must request an extra runner wave at a distant spawn radius');
assert.ok(horde.memory.totalSpawns>0,'director must account for event-driven spawns');

const clearRates=getSurvivalRates('clear','day');
const rainRates=getSurvivalRates('rain','day');
const stormRates=getSurvivalRates('storm','night');
assert.ok(rainRates.thirst<clearRates.thirst,'rain must reduce thirst loss');
assert.ok(stormRates.hunger>clearRates.hunger,'storms must increase hunger loss');
assert.ok(stormRates.thirst<clearRates.thirst,'storm weather must moderate thirst loss versus a hot clear day');
assert.deepEqual(getSurvivalRates('unknown','day'),clearRates,'unknown weather must safely fall back to clear rates');

assert.equal(validateDirectorSnapshot({playerHp:100,timeOfDay:1199,maxZombies:40,playerCount:16}).ok,true);
assert.equal(validateDirectorSnapshot({playerHp:101}).ok,false);
assert.equal(validateDirectorSnapshot({timeOfDay:1200}).ok,false);
console.log('AI Director unit tests passed: deterministic decisions, day/night, peaceful mode, safe zones, adaptive pressure, weather-aware survival, and real horde waves.');
