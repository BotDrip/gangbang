export const PLAYER_RADIUS = 0.42;
export const PLAYER_HEIGHT_STAND = 1.85;
export const PLAYER_HEIGHT_CROUCH = 1.25;
export const EYE_HEIGHT_STAND = 1.62;
export const EYE_HEIGHT_CROUCH = 1.05;
export const GRAVITY = 22.0;
export const JUMP_VELOCITY = 7.4;
export const BASE_RUN_SPEED = 6.4;
export const WALK_SPEED_MULT = 0.56;
export const CROUCH_SPEED_MULT = 0.52;
export const RANKS = [
    { name: 'Iron', minMmr: 0, color: '#71717a' },
    { name: 'Bronze', minMmr: 300, color: '#b45309' },
    { name: 'Silver', minMmr: 600, color: '#cbd5e1' },
    { name: 'Gold', minMmr: 900, color: '#facc15' },
    { name: 'Platinum', minMmr: 1200, color: '#22d3ee' },
    { name: 'Diamond', minMmr: 1500, color: '#818cf8' },
    { name: 'Ascendant', minMmr: 1850, color: '#34d399' },
    { name: 'Immortal', minMmr: 2200, color: '#f43f5e' },
    { name: 'Apex Radiant', minMmr: 2600, color: '#fde047' },
];
export function getRankInfo(mmr) {
    let current = RANKS[0];
    for (const r of RANKS) {
        if (mmr >= r.minMmr)
            current = r;
    }
    return current;
}
export function getLevelFromXp(xp) {
    let level = 1;
    let remaining = Math.max(0, xp);
    let needed = 500;
    while (remaining >= needed) {
        remaining -= needed;
        level++;
        needed = 500 + (level - 1) * 150;
    }
    return { level, currentXp: remaining, nextLevelXp: needed };
}
export function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}
export function dist3(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
export function dist2D(a, b) {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dz * dz);
}
function overlapsXZ(x, z, r, box) {
    return (x + r > box.minX &&
        x - r < box.maxX &&
        z + r > box.minZ &&
        z - r < box.maxZ);
}
function overlapsY(y, h, box) {
    return y + h > box.minY + 0.001 && y < box.maxY - 0.001;
}
export function stepPlayerMovement(pos, vel, input, colliders, weaponSpeedMult = 1.0) {
    const dt = clamp(input.dt, 0.001, 0.08);
    const forward = clamp(input.forward, -1, 1);
    const strafe = clamp(input.strafe, -1, 1);
    const height = input.crouch ? PLAYER_HEIGHT_CROUCH : PLAYER_HEIGHT_STAND;
    let maxSpeed = BASE_RUN_SPEED * weaponSpeedMult;
    if (input.crouch)
        maxSpeed *= CROUCH_SPEED_MULT;
    else if (input.walk)
        maxSpeed *= WALK_SPEED_MULT;
    const sinY = Math.sin(input.yaw);
    const cosY = Math.cos(input.yaw);
    // Three.js camera forward at yaw=0 looks toward -Z: (-sin(yaw), 0, -cos(yaw)), right = (cos(yaw), 0, -sin(yaw))
    let wishX = -sinY * forward + cosY * strafe;
    let wishZ = -cosY * forward - sinY * strafe;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-5) {
        wishX /= Math.max(1, wishLen);
        wishZ /= Math.max(1, wishLen);
    }
    // Check if currently grounded before horizontal blending
    let grounded = pos.y <= 0.001;
    if (!grounded) {
        for (const box of colliders) {
            if (overlapsXZ(pos.x, pos.z, PLAYER_RADIUS, box) &&
                Math.abs(pos.y - box.maxY) < 0.05 &&
                vel.y <= 0) {
                grounded = true;
                break;
            }
        }
    }
    // Crisp tactical counter-strafing acceleration & friction
    const targetVx = wishX * maxSpeed;
    const targetVz = wishZ * maxSpeed;
    const hasInput = wishLen > 1e-4;
    const blendRate = grounded ? (hasInput ? 19.0 : 16.5) : hasInput ? 5.5 : 1.5;
    const alpha = Math.min(1, blendRate * dt);
    let vx = vel.x + (targetVx - vel.x) * alpha;
    let vz = vel.z + (targetVz - vel.z) * alpha;
    if (!hasInput && Math.hypot(vx, vz) < 0.08) {
        vx = 0;
        vz = 0;
    }
    const nextVel = {
        x: vx,
        y: vel.y,
        z: vz,
    };
    if (grounded && input.jump && !input.crouch) {
        nextVel.y = JUMP_VELOCITY;
        grounded = false;
    }
    else if (!grounded) {
        nextVel.y -= GRAVITY * dt;
    }
    else {
        nextVel.y = Math.max(0, nextVel.y);
    }
    let nx = pos.x + nextVel.x * dt;
    let ny = pos.y + nextVel.y * dt;
    let nz = pos.z + nextVel.z * dt;
    // Resolve X axis with step-up check
    for (const box of colliders) {
        if (overlapsXZ(nx, pos.z, PLAYER_RADIUS, box) && overlapsY(pos.y, height, box)) {
            const stepDelta = box.maxY - pos.y;
            if (stepDelta > 0 && stepDelta <= 0.78 && !overlapsAnyY(nx, pos.z, box.maxY, height, colliders)) {
                ny = Math.max(ny, box.maxY);
            }
            else {
                if (nx > pos.x)
                    nx = box.minX - PLAYER_RADIUS - 0.001;
                else if (nx < pos.x)
                    nx = box.maxX + PLAYER_RADIUS + 0.001;
                nextVel.x = 0;
            }
        }
    }
    // Resolve Z axis with step-up check
    for (const box of colliders) {
        if (overlapsXZ(nx, nz, PLAYER_RADIUS, box) && overlapsY(pos.y, height, box)) {
            const stepDelta = box.maxY - pos.y;
            if (stepDelta > 0 && stepDelta <= 0.78 && !overlapsAnyY(nx, nz, box.maxY, height, colliders)) {
                ny = Math.max(ny, box.maxY);
            }
            else {
                if (nz > pos.z)
                    nz = box.minZ - PLAYER_RADIUS - 0.001;
                else if (nz < pos.z)
                    nz = box.maxZ + PLAYER_RADIUS + 0.001;
                nextVel.z = 0;
            }
        }
    }
    // Resolve Y axis
    let nowGrounded = false;
    if (ny <= 0) {
        ny = 0;
        nextVel.y = 0;
        nowGrounded = true;
    }
    for (const box of colliders) {
        if (overlapsXZ(nx, nz, PLAYER_RADIUS, box)) {
            if (pos.y >= box.maxY - 0.08 && ny <= box.maxY && nextVel.y <= 0) {
                ny = box.maxY;
                nextVel.y = 0;
                nowGrounded = true;
            }
            else if (pos.y + height <= box.minY + 0.08 && ny + height >= box.minY && nextVel.y > 0) {
                ny = box.minY - height - 0.001;
                nextVel.y = 0;
            }
        }
    }
    return {
        pos: { x: nx, y: ny, z: nz },
        vel: nextVel,
        grounded: nowGrounded,
    };
}
function overlapsAnyY(x, z, y, h, colliders) {
    for (const box of colliders) {
        if (overlapsXZ(x, z, PLAYER_RADIUS, box) && overlapsY(y, h, box)) {
            return true;
        }
    }
    return false;
}
export function raycastAABB(origin, dir, maxDist, box) {
    let tmin = 0;
    let tmax = maxDist;
    let hitNormal = { x: 0, y: 0, z: 0 };
    const axes = ['x', 'y', 'z'];
    const minArr = [box.minX, box.minY, box.minZ];
    const maxArr = [box.maxX, box.maxY, box.maxZ];
    for (let i = 0; i < 3; i++) {
        const axis = axes[i];
        const o = origin[axis];
        const d = dir[axis];
        const bmin = minArr[i];
        const bmax = maxArr[i];
        if (Math.abs(d) < 1e-8) {
            if (o < bmin || o > bmax)
                return null;
        }
        else {
            let t1 = (bmin - o) / d;
            let t2 = (bmax - o) / d;
            let nSign = -1;
            if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
                nSign = 1;
            }
            if (t1 > tmin) {
                tmin = t1;
                hitNormal = {
                    x: i === 0 ? nSign : 0,
                    y: i === 1 ? nSign : 0,
                    z: i === 2 ? nSign : 0,
                };
            }
            if (t2 < tmax) {
                tmax = t2;
            }
            if (tmin > tmax)
                return null;
        }
    }
    if (tmin < 0 || tmin > maxDist)
        return null;
    return { dist: tmin, normal: hitNormal };
}
export function raycastWorld(origin, dir, maxDist, colliders) {
    let closestDist = maxDist;
    let closestBox = null;
    let closestNormal = { x: 0, y: 1, z: 0 };
    for (const box of colliders) {
        const hit = raycastAABB(origin, dir, closestDist, box);
        if (hit && hit.dist < closestDist) {
            closestDist = hit.dist;
            closestBox = box;
            closestNormal = hit.normal;
        }
    }
    if (!closestBox)
        return null;
    return {
        dist: closestDist,
        point: {
            x: origin.x + dir.x * closestDist,
            y: origin.y + dir.y * closestDist,
            z: origin.z + dir.z * closestDist,
        },
        normal: closestNormal,
        box: closestBox,
    };
}
export function raycastPlayerHitbox(origin, dir, maxDist, targetPos, crouching) {
    const standScale = crouching ? 0.68 : 1.0;
    // Head box
    const headCenterY = targetPos.y + 1.62 * standScale;
    const headBox = {
        id: 'head',
        minX: targetPos.x - 0.2,
        maxX: targetPos.x + 0.2,
        minY: headCenterY - 0.2,
        maxY: headCenterY + 0.22,
        minZ: targetPos.z - 0.2,
        maxZ: targetPos.z + 0.2,
    };
    // Torso box
    const bodyBox = {
        id: 'body',
        minX: targetPos.x - 0.32,
        maxX: targetPos.x + 0.32,
        minY: targetPos.y + 0.72 * standScale,
        maxY: headCenterY - 0.2,
        minZ: targetPos.z - 0.28,
        maxZ: targetPos.z + 0.28,
    };
    // Leg box
    const legBox = {
        id: 'leg',
        minX: targetPos.x - 0.3,
        maxX: targetPos.x + 0.3,
        minY: targetPos.y,
        maxY: targetPos.y + 0.72 * standScale,
        minZ: targetPos.z - 0.26,
        maxZ: targetPos.z + 0.26,
    };
    const headHit = raycastAABB(origin, dir, maxDist, headBox);
    if (headHit) {
        return {
            zone: 'head',
            dist: headHit.dist,
            point: {
                x: origin.x + dir.x * headHit.dist,
                y: origin.y + dir.y * headHit.dist,
                z: origin.z + dir.z * headHit.dist,
            },
        };
    }
    const bodyHit = raycastAABB(origin, dir, maxDist, bodyBox);
    if (bodyHit) {
        return {
            zone: 'body',
            dist: bodyHit.dist,
            point: {
                x: origin.x + dir.x * bodyHit.dist,
                y: origin.y + dir.y * bodyHit.dist,
                z: origin.z + dir.z * bodyHit.dist,
            },
        };
    }
    const legHit = raycastAABB(origin, dir, maxDist, legBox);
    if (legHit) {
        return {
            zone: 'leg',
            dist: legHit.dist,
            point: {
                x: origin.x + dir.x * legHit.dist,
                y: origin.y + dir.y * legHit.dist,
                z: origin.z + dir.z * legHit.dist,
            },
        };
    }
    return null;
}
