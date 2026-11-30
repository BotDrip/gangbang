import assert from 'node:assert/strict';
import {
  MAPS,
  OPERATORS,
  SKINS,
  WEAPON_LIST,
  WEAPONS,
  raycastPlayerHitbox,
  raycastWorld,
  stepPlayerMovement,
} from '../dist/index.js';

// 1. Verify weapons, skins, operators, maps counts & integrity
assert.ok(WEAPON_LIST.length >= 18, 'Expected at least 18 weapons');
assert.ok(WEAPONS.phantom.silenced && WEAPONS.phantom.rpm > WEAPONS.vandal.rpm, 'Phantom distinct from Vandal');
assert.ok(WEAPONS.vandal.damageHead >= 160 && WEAPONS.vandal.falloffStart > 500, 'Vandal has 1-tap headshot at range');
assert.ok(SKINS.length >= 18, 'Expected at least 18 skins');
assert.equal(OPERATORS.length, 8, 'Expected 8 original operators');
assert.equal(Object.keys(MAPS).length, 3, 'Expected 3 competitive maps');

for (const map of Object.values(MAPS)) {
  assert.equal(map.attackerSpawns.length, 5, `${map.id} must have 5 attacker spawns`);
  assert.equal(map.defenderSpawns.length, 5, `${map.id} must have 5 defender spawns`);
  assert.equal(map.bombSites.length, 2, `${map.id} must have sites A and B`);
}

// 2. Verify movement, counter-strafing acceleration & friction deceleration
let curPos = { x: 0, y: 0, z: 38 };
let curVel = { x: 0, y: 0, z: 0 };
for (let i = 0; i < 6; i++) {
  const res = stepPlayerMovement(
    curPos,
    curVel,
    { seq: i + 1, forward: 1, strafe: 0, yaw: 0, pitch: 0, jump: false, crouch: false, walk: false, ads: false, dt: 0.033 },
    MAPS.neon_city.geometry,
    1.0
  );
  curPos = res.pos;
  curVel = res.vel;
}
assert.ok(curPos.z < 38 && curVel.z < -4.0, 'Accelerates forward toward -Z');
const stopRes = stepPlayerMovement(
  curPos,
  curVel,
  { seq: 7, forward: -1, strafe: 0, yaw: 0, pitch: 0, jump: false, crouch: false, walk: false, ads: false, dt: 0.033 },
  MAPS.neon_city.geometry,
  1.0
);
assert.ok(Math.abs(stopRes.vel.z) < Math.abs(curVel.z), 'Counter-strafing rapidly decelerates velocity');

// 3. Verify headshot & body hitbox raycasts
const headHit = raycastPlayerHitbox(
  { x: 0, y: 1.62, z: 5 },
  { x: 0, y: 0, z: -1 },
  50,
  { x: 0, y: 0, z: 0 },
  false
);
assert.equal(headHit?.zone, 'head');

const bodyHit = raycastPlayerHitbox(
  { x: 0, y: 1.1, z: 5 },
  { x: 0, y: 0, z: -1 },
  50,
  { x: 0, y: 0, z: 0 },
  false
);
assert.equal(bodyHit?.zone, 'body');

// 4. Verify world wall raycast occlusion
const wallHit = raycastWorld(
  { x: 0, y: 1.5, z: 8 },
  { x: 0, y: 0, z: -1 },
  50,
  MAPS.neon_city.geometry
);
assert.ok(wallHit && wallHit.dist < 8, 'Mid kiosk blocks center sightline');

console.log('ALL SHARED PHYSICS & CONTENT ASSERTIONS PASSED!');
