import * as THREE from 'three';

const CHUNK_SIZE = 16;
const RENDER_DISTANCE = typeof window !== 'undefined' && window.innerWidth <= 800 ? 1 : 2;
const MAX_Y = 48;
const BLOCK = Object.freeze({ AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WOOD: 5, LEAVES: 6, COAL_ORE: 7, IRON_ORE: 8, GOLD_ORE: 9, DIAMOND_ORE: 10, PLANKS: 11, CRAFTING_TABLE: 12, FURNACE: 13, TORCH: 14 });
const COLORS = {
  [BLOCK.GRASS]: new THREE.Color(0x8fc466),
  [BLOCK.DIRT]: new THREE.Color(0x936849),
  [BLOCK.STONE]: new THREE.Color(0x77766f),
  [BLOCK.SAND]: new THREE.Color(0xbda978),
  [BLOCK.WOOD]: new THREE.Color(0x795638),
  [BLOCK.LEAVES]: new THREE.Color(0x609b50),
  [BLOCK.COAL_ORE]: new THREE.Color(0x353633),
  [BLOCK.IRON_ORE]: new THREE.Color(0x8d7768),
  [BLOCK.GOLD_ORE]: new THREE.Color(0xbca45b),
  [BLOCK.DIAMOND_ORE]: new THREE.Color(0x5caeaa),
  [BLOCK.PLANKS]: new THREE.Color(0x98734b),
  [BLOCK.CRAFTING_TABLE]: new THREE.Color(0x785032),
  [BLOCK.FURNACE]: new THREE.Color(0x4b4b48),
  [BLOCK.TORCH]: new THREE.Color(0xd7a05b)
};
const DIRECTIONS = [
  { n: [1, 0, 0], v: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]] },
  { n: [-1, 0, 0], v: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]] },
  { n: [0, 1, 0], v: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]] },
  { n: [0, -1, 0], v: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]] },
  { n: [0, 0, 1], v: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]] },
  { n: [0, 0, -1], v: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]] }
];
const key = (x, y, z) => x + ',' + y + ',' + z;
const chunkKey = (x, z) => x + ',' + z;
function hash(x, z, seed = 7919) {
  let n = Math.imul(x ^ seed, 374761393) + Math.imul(z, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function terrainHeight(x, z, seed=7919) {
  const sx=((seed>>>0)%997)/997*5, sz=((seed>>>8)%991)/991*5;
  const broad = Math.sin((x+sx) * 0.055) * 4.1 + Math.cos((z+sz) * 0.047) * 3.6;
  const detail = Math.sin((x + z+sx) * 0.15) * 1.25 + Math.cos((x - z+sz) * 0.11) * 0.9;
  return Math.max(4, Math.min(18, Math.floor(9 + broad + detail)));
}

export function createVoxelWorld(scene, seedValue=7919) {
  const group = new THREE.Group();
  group.name = 'TekaymVoxelWorld';
  const blocks = new Map();
  const chunks = new Map();
  const dataChunks = new Set();
  const materials = new Map();
  const changes = new Map();
  const originals = new Map();
  const raycaster = new THREE.Raycaster();
  raycaster.far = 6;
  const center = new THREE.Vector3();
  const seed = Number.isFinite(Number(seedValue)) ? (Number(seedValue)>>>0) : 7919;

  function getBlock(x, y, z) {
    if (y < 0) return BLOCK.STONE;
    const k = key(x, y, z);
    if (changes.has(k)) return changes.get(k);
    return blocks.get(k) || BLOCK.AIR;
  }
  function putRaw(x, y, z, id) {
    if (y < 0 || y >= MAX_Y) return;
    const k = key(x, y, z);
    if (id === BLOCK.AIR) blocks.delete(k);
    else blocks.set(k, id);
  }
  function chunkOf(v) { return Math.floor(v / CHUNK_SIZE); }
  function surfaceY(x, z) { return terrainHeight(x, z, seed); }
  function ensureChunkData(cx, cz) {
    const ck = chunkKey(cx, cz);
    if (dataChunks.has(ck)) return;
    dataChunks.add(ck);
    const startX = cx * CHUNK_SIZE, startZ = cz * CHUNK_SIZE;
    for (let x = startX; x < startX + CHUNK_SIZE; x++) {
      for (let z = startZ; z < startZ + CHUNK_SIZE; z++) {
        const top = surfaceY(x, z);
        for (let y = 0; y <= top; y++) {
          let id = y === top ? (top <= 4 ? BLOCK.SAND : BLOCK.GRASS) : y >= top - 3 ? BLOCK.DIRT : BLOCK.STONE;
          if (y > 1 && y < top - 3) {
            const ore = hash(x * 31 + y * 7, z * 29 - y * 11, seed + y * 101);
            if (y < 8 && ore > 0.997) id = BLOCK.DIAMOND_ORE;
            else if (y < 13 && ore > 0.992) id = BLOCK.GOLD_ORE;
            else if (y < 20 && ore > 0.965) id = BLOCK.IRON_ORE;
            else if (ore > 0.993) id = BLOCK.COAL_ORE;
          }
          putRaw(x, y, z, id);
        }
      }
    }
    // Coal appears in small connected veins inside stone, including higher exposed hillsides.
    for (let vx = startX; vx < startX + CHUNK_SIZE; vx += 4) {
      for (let vz = startZ; vz < startZ + CHUNK_SIZE; vz += 4) {
        if (hash(vx, vz, seed + 901) < 0.48) continue;
        const top = surfaceY(vx, vz), depth = Math.max(1, top - 3);
        const cy = 2 + Math.floor(hash(vz, vx, seed + 902) * depth);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const chance = hash(vx + dx, vz + dz, seed + cy * 17);
          const bx = vx + dx, by = cy + (chance > 0.62 ? 1 : 0), bz = vz + dz;
          if (by > 1 && by < surfaceY(bx, bz) - 1 && getBlock(bx, by, bz) === BLOCK.STONE && chance > 0.18) putRaw(bx, by, bz, BLOCK.COAL_ORE);
        }
      }
    }
    // Generate deterministic tree canopies across chunk borders.
    for (let tx = startX - 2; tx < startX + CHUNK_SIZE + 2; tx++) {
      for (let tz = startZ - 2; tz < startZ + CHUNK_SIZE + 2; tz++) {
        if (tx % 5 !== 0 || tz % 5 !== 0 || hash(tx, tz, seed) < 0.66 || Math.hypot(tx, tz) < 22) continue;
        const ground = surfaceY(tx, tz), trunk = 3 + Math.floor(hash(tz, tx, seed + 1) * 3);
        for (let y = 1; y <= trunk; y++) putRaw(tx, ground + y, tz, BLOCK.WOOD);
        for (let dy = -1; dy <= 2; dy++) {
          const radius = dy === 2 ? 1 : 2;
          for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
            if (Math.abs(dx) === radius && Math.abs(dz) === radius && hash(tx + dx, tz + dz, seed + dy) < 0.45) continue;
            const bx = tx + dx, by = ground + trunk + dy, bz = tz + dz;
            if (getBlock(bx, by, bz) === BLOCK.AIR) putRaw(bx, by, bz, BLOCK.LEAVES);
          }
        }
      }
    }
    for (const [k, id] of changes) {
      const [x, y, z] = k.split(',').map(Number);
      if (chunkOf(x) === cx && chunkOf(z) === cz) {
        if (id === BLOCK.AIR) blocks.delete(k); else blocks.set(k, id);
      }
    }
  }
  function unloadChunkData(cx, cz) {
    dataChunks.delete(chunkKey(cx, cz));
    const minX = cx * CHUNK_SIZE, maxX = minX + CHUNK_SIZE;
    const minZ = cz * CHUNK_SIZE, maxZ = minZ + CHUNK_SIZE;
    for (let x = minX; x < maxX; x++) {
      for (let z = minZ; z < maxZ; z++) {
        for (let y = 0; y < MAX_Y; y++) blocks.delete(key(x, y, z));
      }
    }
  }
  function updateStreaming(position) {
    const pcx = chunkOf(position.x), pcz = chunkOf(position.z);
    const wanted = new Set();
    for (let cx = pcx - RENDER_DISTANCE - 1; cx <= pcx + RENDER_DISTANCE + 1; cx++) {
      for (let cz = pcz - RENDER_DISTANCE - 1; cz <= pcz + RENDER_DISTANCE + 1; cz++) wanted.add(chunkKey(cx, cz));
    }
    for (const [ck, mesh] of Array.from(chunks.entries())) {
      if (!wanted.has(ck)) { group.remove(mesh); mesh.geometry.dispose(); chunks.delete(ck); }
    }
    for (const ck of Array.from(dataChunks)) {
      if (!wanted.has(ck)) { const [cx, cz] = ck.split(',').map(Number); unloadChunkData(cx, cz); }
    }
    const rebuild = new Set();
    for (const ck of wanted) {
      const [cx, cz] = ck.split(',').map(Number);
      ensureChunkData(cx, cz);
      if (!chunks.has(ck)) {
        rebuild.add(chunkKey(cx - 1, cz)); rebuild.add(chunkKey(cx + 1, cz));
        rebuild.add(chunkKey(cx, cz - 1)); rebuild.add(chunkKey(cx, cz + 1));
      }
    }
    for (const ck of wanted) {
      const [cx, cz] = ck.split(',').map(Number);
      if (!chunks.has(ck) || rebuild.has(ck)) buildChunk(cx, cz);
    }
  }

  function buildChunk(cx, cz) {
    ensureChunkData(cx, cz);
    const ck = chunkKey(cx, cz);
    const old = chunks.get(ck);
    if (old) { group.remove(old); old.geometry.dispose(); }
    const positions = [], colors = [], indices = [];
    let vertex = 0;
    const startX = cx * CHUNK_SIZE, startZ = cz * CHUNK_SIZE;
    for (let x = startX; x < startX + CHUNK_SIZE; x++) {
      for (let z = startZ; z < startZ + CHUNK_SIZE; z++) {
        for (let y = 0; y < MAX_Y; y++) {
          const id = getBlock(x, y, z);
          if (!id) continue;
          const base = COLORS[id];
          if (id === BLOCK.TORCH) {
            const prism = (x0, y0, z0, x1, y1, z1, color) => {
              for (const dir of DIRECTIONS) {
                for (const v of dir.v) {
                  positions.push(x0 + v[0] * (x1-x0), y0 + v[1] * (y1-y0), z0 + v[2] * (z1-z0));
                  colors.push(color.r, color.g, color.b);
                }
                indices.push(vertex, vertex+1, vertex+2, vertex, vertex+2, vertex+3); vertex += 4;
              }
            };
            prism(x+.43,y,z+.43,x+.57,y+.72,z+.57,new THREE.Color(0x76502e));
            prism(x+.34,y+.58,z+.34,x+.66,y+.86,z+.66,new THREE.Color(0xffa332));
            continue;
          }
          for (let face = 0; face < DIRECTIONS.length; face++) {
            const dir = DIRECTIONS[face];
            if (getBlock(x + dir.n[0], y + dir.n[1], z + dir.n[2])) continue;
            const shade = face === 2 ? 1 : face === 3 ? 0.58 : (face < 2 ? 0.78 : 0.88);
            const corners = dir.v.map(v => [x + v[0], y + v[1], z + v[2]]);
            const sample = (u, v) => [
              corners[0][0]*(1-u)*(1-v)+corners[1][0]*u*(1-v)+corners[2][0]*u*v+corners[3][0]*(1-u)*v,
              corners[0][1]*(1-u)*(1-v)+corners[1][1]*u*(1-v)+corners[2][1]*u*v+corners[3][1]*(1-u)*v,
              corners[0][2]*(1-u)*(1-v)+corners[1][2]*u*(1-v)+corners[2][2]*u*v+corners[3][2]*(1-u)*v
            ];
            // Four larger color tiles per face preserve the pixel-art look while cutting terrain mesh vertices by 75%.
            for (let py = 0; py < 2; py++) for (let px = 0; px < 2; px++) {
              const u0=px/2,u1=(px+1)/2,v0=py/2,v1=(py+1)/2;
              const noise=0.84+hash(x*13+px*29+face*17,y*11+py*31+id*7,z*17+seed)*0.24;
              let tileVariation=noise;
              if(id===BLOCK.WOOD||id===BLOCK.PLANKS||id===BLOCK.CRAFTING_TABLE)tileVariation*=((py===0)?0.88:1.08)*((px===0||px===1)?0.92:1);
              else if(id===BLOCK.STONE||id===BLOCK.FURNACE||id===BLOCK.COAL_ORE)tileVariation*=((px+py*3)%5===0)?0.68:1;
              else if(id===BLOCK.GRASS)tileVariation*=py===0?1.14:py===1?0.82:1;
              else if(id===BLOCK.DIRT)tileVariation*=((px*7+py*3)%6===0)?0.74:1;
              else if(id===BLOCK.LEAVES)tileVariation*=((px+py)%3===0)?1.16:0.91;
              else if(id===BLOCK.SAND)tileVariation*=((px+py*2)%5===0)?0.9:1.03;
              // Build a distinct pixel-art palette for each block instead of tinting every face uniformly.
              let tileColor = base.clone();
              const fleck = hash(x * 47 + px * 19 + face * 7 + id, y * 31 + py * 23, z * 53 + seed);
              if (id === BLOCK.GRASS && face === 2) {
                const grassPixel = hash(x * 17 + px * 31, z * 19 + py * 23, seed + face * 13);
                tileColor = grassPixel > 0.78 ? new THREE.Color(0x9bd66b) : grassPixel < 0.16 ? new THREE.Color(0x4f873c) : new THREE.Color(0x75ad4d);
              } else if (id === BLOCK.GRASS && face !== 3) {
                tileColor = px === 3 ? new THREE.Color(0x557c35) : new THREE.Color(0x76503a);
                if (px === 3) tileVariation *= 0.9 + fleck * 0.18;
              } else if (id === BLOCK.GRASS && face === 3) {
                tileColor = new THREE.Color(0x5b4937);
              } else if (id === BLOCK.WOOD && face === 2) {
                const ring = hash(x * 23 + px * 7, z * 29 + py * 11, seed);
                tileColor = ring > 0.62 ? new THREE.Color(0xc2965c) : ring < 0.2 ? new THREE.Color(0x684326) : new THREE.Color(0x9a7044);
              } else if (id === BLOCK.WOOD && face !== 2 && face !== 3) {
                tileColor = py === 0 ? new THREE.Color(0x70482b) : py === 1 ? new THREE.Color(0x9b7044) : new THREE.Color(0x80532f);
              } else if (id === BLOCK.WOOD && face === 3) {
                tileColor = fleck > 0.55 ? new THREE.Color(0x78502e) : new THREE.Color(0x9b7447);
              } else if ([BLOCK.COAL_ORE, BLOCK.IRON_ORE, BLOCK.GOLD_ORE, BLOCK.DIAMOND_ORE].includes(id)) {
                tileColor = id === BLOCK.DIAMOND_ORE ? new THREE.Color(0x687b7c) : new THREE.Color(0x77766f);
                const oreChance = id === BLOCK.COAL_ORE ? 0.34 : id === BLOCK.DIAMOND_ORE ? 0.38 : 0.29;
                if (fleck > 1 - oreChance) {
                  const oreCore = id === BLOCK.COAL_ORE ? 0x242629 : id === BLOCK.IRON_ORE ? 0xc18e72 : id === BLOCK.GOLD_ORE ? 0xf2c84b : 0x5ef4ed;
                  tileColor = new THREE.Color(oreCore).multiplyScalar(0.84 + fleck * 0.3);
                }
                tileVariation = 0.88 + hash(x + px * 5, y + py * 7, z + face * 11 + seed) * 0.22;
              } else if (id === BLOCK.STONE || id === BLOCK.FURNACE) {
                if (fleck > 0.84) tileColor = new THREE.Color(0x96958d);
                else if (fleck < 0.12) tileColor = new THREE.Color(0x62635f);
              } else if (id === BLOCK.DIRT) {
                if (fleck > 0.83) tileColor = new THREE.Color(0x896047);
                else if (fleck < 0.14) tileColor = new THREE.Color(0x573c2d);
              } else if (id === BLOCK.LEAVES && fleck > 0.62) {
                tileColor = new THREE.Color(fleck > 0.82 ? 0x47783a : 0x2d4d2a);
              } else if (id === BLOCK.SAND && fleck > 0.78) {
                tileColor = new THREE.Color(0xd0bc88);
              } else if (id === BLOCK.PLANKS || id === BLOCK.CRAFTING_TABLE) {
                tileVariation *= (px === 0 || px === 1) ? 0.82 : 1.04;
                if (fleck > 0.88) tileColor = new THREE.Color(0xb18a5b);
              }
              const c=tileColor.multiplyScalar(shade*tileVariation);
              for (const p of [sample(u0,v0),sample(u1,v0),sample(u1,v1),sample(u0,v1)]) {
                positions.push(p[0],p[1],p[2]); colors.push(c.r,c.g,c.b);
              }
              indices.push(vertex,vertex+1,vertex+2,vertex,vertex+2,vertex+3); vertex+=4;
            }
          }
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    let material = materials.get('blocks');
    if (!material) {
      material = new THREE.MeshLambertMaterial({ vertexColors: true });
      materials.set('blocks', material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'chunk-' + ck;
    mesh.userData.chunkX = cx; mesh.userData.chunkZ = cz;
    mesh.receiveShadow = true; mesh.castShadow = false;
    chunks.set(ck, mesh); group.add(mesh);
  }

  scene.add(group);
  updateStreaming(new THREE.Vector3(0.5, 0, 0.5));

  function rebuildAt(x, z) {
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    buildChunk(cx, cz);
    if (x - cx * CHUNK_SIZE === 0) buildChunk(cx - 1, cz);
    if (x - cx * CHUNK_SIZE === CHUNK_SIZE - 1) buildChunk(cx + 1, cz);
    if (z - cz * CHUNK_SIZE === 0) buildChunk(cx, cz - 1);
    if (z - cz * CHUNK_SIZE === CHUNK_SIZE - 1) buildChunk(cx, cz + 1);
  }
  function targetFromCamera(camera, ndc = null) {
    raycaster.setFromCamera(ndc && Number.isFinite(ndc.x) && Number.isFinite(ndc.y) ? ndc : center, camera);
    const hit = raycaster.intersectObjects(Array.from(chunks.values()), false)[0];
    if (!hit || !hit.face) return null;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    const p = hit.point.clone();
    const bx = Math.floor(p.x - n.x * 0.01), by = Math.floor(p.y - n.y * 0.01), bz = Math.floor(p.z - n.z * 0.01);
    return { x: bx, y: by, z: bz, normal: { x: Math.round(n.x), y: Math.round(n.y), z: Math.round(n.z) }, point: hit.point.clone() };
  }
  function breakBlockAt(x, y, z, expectedId = null) {
    if (![x, y, z].every(Number.isFinite)) return false;
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y <= 0 || y >= MAX_Y) return false;
    const id = getBlock(x, y, z);
    if (!id || (expectedId !== null && id !== expectedId)) return false;
    const k = key(x, y, z);
    if (!changes.has(k)) originals.set(k, id);
    putRaw(x, y, z, BLOCK.AIR);
    changes.set(k, BLOCK.AIR);
    rebuildAt(x, z);
    return id;
  }
  function breakBlock(camera, ndc = null) {
    const hit = targetFromCamera(camera, ndc);
    if (!hit) return false;
    return breakBlockAt(hit.x, hit.y, hit.z);
  }
  function placeBlock(camera, id = BLOCK.DIRT, playerPosition = null, ndc = null) {
    const hit = targetFromCamera(camera, ndc);
    if (!hit) return false;
    const x = hit.x + hit.normal.x, y = hit.y + hit.normal.y, z = hit.z + hit.normal.z;
    if (getBlock(x, y, z) !== BLOCK.AIR || y <= 0 || y >= MAX_Y) return false;
    if (playerPosition) {
      // Never place a solid block inside or immediately against the player's collision capsule.
      // Use the block AABB on all three axes; this also prevents getting trapped by a block
      // placed at the feet, beside the body, or in the head/camera space on touch devices.
      const playerRadius = 0.42;
      const overlapsX = x < playerPosition.x + playerRadius && x + 1 > playerPosition.x - playerRadius;
      const overlapsZ = z < playerPosition.z + playerRadius && z + 1 > playerPosition.z - playerRadius;
      const feetY = playerPosition.y - 1.78;
      const headY = playerPosition.y + 0.34;
      const overlapsY = y < headY && y + 1 > feetY;
      if (overlapsX && overlapsZ && overlapsY) return false;
    }
    const k = key(x, y, z);
    if (!changes.has(k)) originals.set(k, getBlock(x, y, z));
    putRaw(x, y, z, id);
    changes.set(k, id);
    rebuildAt(x, z);
    return true;
  }
  function findSafeSpawn(originX = 0, originZ = 0) {
    for (let radius = 0; radius <= 24; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (radius > 0 && Math.abs(dx) !== radius && Math.abs(dz) !== radius) continue;
          const x = Math.floor(originX) + dx, z = Math.floor(originZ) + dz;
          ensureChunkData(chunkOf(x), chunkOf(z));
          let top = -1;
          for (let y = Math.min(MAX_Y - 1, surfaceY(x, z)); y >= 0; y--) {
            if (getBlock(x, y, z)) { top = y; break; }
          }
          if (top < 0) continue;
          let clear = true;
          for (let ox = -1; ox <= 1 && clear; ox++) for (let oz = -1; oz <= 1 && clear; oz++) {
            ensureChunkData(chunkOf(x + ox), chunkOf(z + oz));
            for (let y = top + 1; y <= top + 2; y++) {
              if (getBlock(x + ox, y, z + oz)) { clear = false; break; }
            }
          }
          if (clear) return new THREE.Vector3(x + 0.5, top + 2.65, z + 0.5);
        }
      }
    }
    const x = Math.floor(originX), z = Math.floor(originZ);
    ensureChunkData(chunkOf(x), chunkOf(z));
    return new THREE.Vector3(x + 0.5, surfaceY(x, z) + 2.65, z + 0.5);
  }
  function getHeightAt(x, z) {
    const bx = Math.floor(x), bz = Math.floor(z);
    ensureChunkData(chunkOf(bx), chunkOf(bz));
    const naturalTop = surfaceY(bx, bz);
    // Include player-placed blocks above the terrain, but ignore natural tree canopies.
    for (let y = MAX_Y - 1; y > naturalTop; y--) {
      const k = key(bx, y, bz);
      if (changes.has(k) && changes.get(k) !== BLOCK.AIR) return y + 2.65;
    }
    for (let y = Math.min(MAX_Y - 1, naturalTop); y >= 0; y--) {
      if (getBlock(bx, y, bz)) return y + 2.65;
    }
    return 1.65;
  }
  function applyChanges(saved) {
    if (!Array.isArray(saved)) return;
    for (const entry of saved) {
      if (!entry || !Number.isInteger(entry.x) || !Number.isInteger(entry.y) || !Number.isInteger(entry.z)) continue;
      if (entry.y < 0 || entry.y >= MAX_Y) continue;
      ensureChunkData(chunkOf(entry.x), chunkOf(entry.z));
      const id = Number(entry.id);
      if (!Number.isInteger(id) || id < BLOCK.AIR || id > BLOCK.TORCH) continue;
      const k = key(entry.x, entry.y, entry.z);
      if (!changes.has(k)) originals.set(k, getBlock(entry.x, entry.y, entry.z));
      putRaw(entry.x, entry.y, entry.z, id);
      changes.set(k, id);
    }
    const touched = new Set();
    for (const entry of saved) {
      if (!entry || !Number.isInteger(entry.x) || !Number.isInteger(entry.z)) continue;
      const cx = Math.floor(entry.x / CHUNK_SIZE), cz = Math.floor(entry.z / CHUNK_SIZE);
      touched.add(chunkKey(cx, cz));
      if ((entry.x - cx * CHUNK_SIZE) === 0) touched.add(chunkKey(cx - 1, cz));
      if ((entry.x - cx * CHUNK_SIZE) === CHUNK_SIZE - 1) touched.add(chunkKey(cx + 1, cz));
      if ((entry.z - cz * CHUNK_SIZE) === 0) touched.add(chunkKey(cx, cz - 1));
      if ((entry.z - cz * CHUNK_SIZE) === CHUNK_SIZE - 1) touched.add(chunkKey(cx, cz + 1));
    }
    for (const ck of touched) {
      const [cx, cz] = ck.split(',').map(Number);
      if (chunks.has(ck)) buildChunk(cx, cz);
    }
  }
  function resetChanges(position = new THREE.Vector3(0.5, 0, 0.5)) {
    for (const [k, id] of originals) {
      const [x, y, z] = k.split(',').map(Number);
      putRaw(x, y, z, id);
    }
    changes.clear();
    originals.clear();
    for (const mesh of chunks.values()) { group.remove(mesh); mesh.geometry.dispose(); }
    chunks.clear(); blocks.clear(); dataChunks.clear();
    updateStreaming(position);
  }
  function serializeChanges() {
    return Array.from(changes, ([k, id]) => {
      const [x, y, z] = k.split(',').map(Number);
      return { x, y, z, id };
    });
  }
  function blockName(id) {
    return ({1:'Pasto',2:'Tierra',3:'Piedra',4:'Arena',5:'Madera',6:'Hojas',7:'Mineral de carbón',8:'Mineral de hierro',9:'Mineral de oro',10:'Mineral de diamante',11:'Tablas',12:'Mesa de trabajo',13:'Horno',14:'Antorcha'})[id] || 'Bloque';
  }
  function dispose() {
    for (const mesh of chunks.values()) mesh.geometry.dispose();
    for (const material of materials.values()) material.dispose();
    scene.remove(group);
  }

  return {
    group, BLOCK, getBlock, getHeightAt, breakBlock, breakBlockAt, placeBlock, targetFromCamera,
    applyChanges, resetChanges, serializeChanges, blockName, updateStreaming,
    safeSpawn: findSafeSpawn,
    get spawn() { return findSafeSpawn(0, 0); },
    dispose
  };
}
