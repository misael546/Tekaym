/**
 * TEKAYM AI DIRECTOR
 * Deterministic, local-first world director. No network calls and no per-frame work.
 * It decides world rhythm, weather, events and zombie pressure from periodic snapshots.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : min));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const WEATHER = new Set(['clear', 'cloudy', 'fog', 'rain', 'storm']);

function seededUnit(seed, tick, salt = 0) {
  let x = (Math.trunc(finite(seed)) ^ Math.imul(Math.trunc(finite(tick)), 0x45d9f3b) ^ Math.imul(salt + 1, 0x27d4eb2d)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function phaseForTime(time) {
  if (time < 540) return 'day';
  if (time < 650) return 'dusk';
  if (time < 1150) return 'night';
  return 'dawn';
}

function chooseWeather(seed, tick) {
  const roll = seededUnit(seed, tick, 17);
  const weather = roll < .45 ? 'clear' : roll < .65 ? 'cloudy' : roll < .79 ? 'fog' : roll < .94 ? 'rain' : 'storm';
  const intensityRoll = seededUnit(seed, tick, 19);
  const intensity = weather === 'clear' ? 0
    : weather === 'cloudy' ? .22 + intensityRoll * .2
      : weather === 'fog' ? .45 + intensityRoll * .4
        : weather === 'rain' ? .35 + intensityRoll * .45
          : .7 + intensityRoll * .3;
  return { weather, intensity: Math.round(intensity * 100) / 100 };
}

export function createAIDirector(options = {}) {
  return {
    seed: Math.trunc(finite(options.seed, 20261129)) >>> 0,
    tick: 0,
    pressure: 0,
    lastEvent: 'none',
    eventCooldown: 0,
    totalSpawns: 0,
    lastDecisionAt: 0,
    weather: 'clear',
    weatherIntensity: 0,
    weatherCooldown: 24,
    worldPhase: 'day'
  };
}

export function evaluateDirector(snapshot = {}, memory = createAIDirector()) {
  const state = { ...createAIDirector(), ...memory };
  const time = ((finite(snapshot.timeOfDay, 0) % 1200) + 1200) % 1200;
  const isNight = time >= 650 && time < 1150;
  const phase = phaseForTime(time);
  const timeScale = phase === 'dusk' || phase === 'dawn' ? .78 : phase === 'night' ? 1.08 : 1;
  const mode = String(snapshot.mode || 'survival').toLowerCase();
  const difficulty = ['peaceful', 'easy', 'normal', 'hard'].includes(String(snapshot.difficulty)) ? String(snapshot.difficulty) : 'normal';
  const hp = clamp(snapshot.playerHp, 0, 100);
  const hunger = clamp(snapshot.hunger, 0, 100);
  const thirst = clamp(snapshot.thirst, 0, 100);
  const kills = clamp(snapshot.recentKills, 0, 30);
  const deaths = clamp(snapshot.recentDeaths, 0, 10);
  const nearby = Math.trunc(clamp(snapshot.nearbyZombies, 0, 100));
  const cap = Math.trunc(clamp(snapshot.maxZombies, 0, 40));
  const protectedZone = Boolean(snapshot.torchProtected || snapshot.safeZone);
  const playerCount = Math.trunc(clamp(snapshot.playerCount ?? 1, 1, 16));
  const tick = Math.max(0, Math.trunc(finite(snapshot.tick, state.tick + 1)));
  const seed = Math.trunc(finite(snapshot.seed, state.seed)) >>> 0;

  const survivalStress = (100 - hp) * 0.42 + (100 - hunger) * 0.18 + (100 - thirst) * 0.18 + deaths * 7;
  const combatConfidence = kills * 2.2 + (hp - 50) * 0.12;
  const targetPressure = clamp(24 + combatConfidence - survivalStress, 5, 90);
  const pressure = clamp(state.pressure * 0.72 + targetPressure * 0.28, 0, 100);
  const baseRate = difficulty === 'easy' ? 0.9 : difficulty === 'hard' ? 2.1 : 1.55;
  const populationScale = 1 + (playerCount - 1) * 0.25;
  const spawnBudget = Math.max(0, cap - nearby);
  const canSpawn = mode !== 'creative' && mode !== 'spectator' && difficulty !== 'peaceful' && isNight && !protectedZone && spawnBudget > 0;
  const pressureScale = clamp(0.45 + pressure / 100, 0.45, 1.35);
  let desired = canSpawn ? Math.min(spawnBudget, Math.floor(baseRate * populationScale * pressureScale * (0.65 + seededUnit(seed, tick, 1) * 1.2))) : 0;
  const spawns = desired > 0 ? [{
    count: desired,
    radiusMin: 22,
    radiusMax: 34,
    avoidProtected: true,
    archetype: pressure > 68 ? 'runner' : pressure < 28 ? 'shambler' : 'mixed'
  }] : [];

  let weather = WEATHER.has(state.weather) ? state.weather : 'clear';
  let weatherIntensity = clamp(state.weatherIntensity, 0, 1);
  let weatherCooldown = Math.max(0, Math.trunc(finite(state.weatherCooldown, 24)) - 1);
  if (weatherCooldown === 0) {
    const nextWeather = chooseWeather(seed, tick);
    weather = nextWeather.weather;
    weatherIntensity = nextWeather.intensity;
    weatherCooldown = 24 + Math.floor(seededUnit(seed, tick, 23) * 18);
  }
  const difficultyThreat = difficulty === 'easy' ? .82 : difficulty === 'hard' ? 1.28 : 1;
  const weatherThreat = weather === 'storm' ? 1.18 : weather === 'fog' ? 1.1 : weather === 'rain' ? .94 : 1;
  const zombieSpeedMultiplier = clamp((.78 + pressure / 230) * difficultyThreat * weatherThreat, .62, 1.72);
  const zombieAwareness = isNight ? (weather === 'fog' ? 19 : weather === 'storm' ? 12 : 15) : 0;
  const wildlifeActivity = weather === 'storm' ? .22 : weather === 'rain' ? .62 : weather === 'fog' ? .78 : isNight ? .35 : 1;

  let event = 'none';
  let eventIntensity = 0;
  const cooldown = Math.max(0, Math.trunc(finite(state.eventCooldown)) - 1);
  if (isNight && mode === 'survival' && difficulty !== 'peaceful' && cooldown === 0 && !protectedZone) {
    const roll = seededUnit(seed, tick, 7);
    if (pressure > 72 && nearby < Math.max(2, cap * 0.55) && roll > 0.62) {
      event = 'horde'; eventIntensity = clamp(pressure / 100, 0.2, 1);
    } else if (nearby === 0 && roll > 0.78) {
      event = 'ambush'; eventIntensity = 0.35 + roll * 0.25;
    } else if (roll < 0.08) {
      event = 'quiet'; eventIntensity = 0;
    }
  }
  if (event === 'horde' && canSpawn) {
    const extra = Math.min(Math.max(0, spawnBudget - desired), Math.max(2, Math.ceil(eventIntensity * 4)));
    if (extra > 0) {
      spawns.push({ count: extra, radiusMin: 26, radiusMax: 38, avoidProtected: true, archetype: 'runner' });
      desired += extra;
    }
  }
  const nextMemory = {
    ...state, seed, tick, pressure, lastEvent: event === 'none' ? state.lastEvent : event,
    eventCooldown: event === 'none' ? cooldown : event === 'horde' ? 5 : 3,
    totalSpawns: Math.max(0, Math.trunc(finite(state.totalSpawns))) + desired,
    lastDecisionAt: Math.max(0, finite(snapshot.now, state.lastDecisionAt)),
    weather, weatherIntensity, weatherCooldown, worldPhase: phase
  };
  return {
    spawns, event, eventIntensity, pressure: Math.round(pressure * 100) / 100,
    nextCheckMs: 3000, isNight, canSpawn, spawnBudget,
    difficulty, mode, memory: nextMemory,
    world: { phase, timeScale, isNight, weather, weatherIntensity, zombieSpeedMultiplier, zombieAwareness, wildlifeActivity }
  };
}

export function getSurvivalRates(weather = 'clear', phase = 'day') {
  const rates = {
    clear: { hunger: 0.18, thirst: phase === 'day' ? 0.28 : 0.22 },
    cloudy: { hunger: 0.18, thirst: 0.24 },
    fog: { hunger: 0.18, thirst: 0.22 },
    rain: { hunger: 0.20, thirst: 0.12 },
    storm: { hunger: 0.24, thirst: 0.18 }
  };
  const selected = rates[WEATHER.has(weather) ? weather : 'clear'];
  return { hunger: selected.hunger, thirst: selected.thirst };
}

export function validateDirectorSnapshot(snapshot = {}) {
  const errors = [];
  if (snapshot.playerHp != null && (!Number.isFinite(Number(snapshot.playerHp)) || Number(snapshot.playerHp) < 0 || Number(snapshot.playerHp) > 100)) errors.push('playerHp must be between 0 and 100');
  if (snapshot.timeOfDay != null && (!Number.isFinite(Number(snapshot.timeOfDay)) || Number(snapshot.timeOfDay) < 0 || Number(snapshot.timeOfDay) >= 1200)) errors.push('timeOfDay must be between 0 and 1199');
  if (snapshot.maxZombies != null && (!Number.isInteger(Number(snapshot.maxZombies)) || Number(snapshot.maxZombies) < 0 || Number(snapshot.maxZombies) > 40)) errors.push('maxZombies must be an integer between 0 and 40');
  if (snapshot.playerCount != null && (!Number.isInteger(Number(snapshot.playerCount)) || Number(snapshot.playerCount) < 1 || Number(snapshot.playerCount) > 16)) errors.push('playerCount must be an integer between 1 and 16');
  return { ok: errors.length === 0, errors };
}
