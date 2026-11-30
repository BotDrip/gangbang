import { AABB, PlayerInputPacket, Vec3 } from './types.js';
export declare const PLAYER_RADIUS = 0.42;
export declare const PLAYER_HEIGHT_STAND = 1.85;
export declare const PLAYER_HEIGHT_CROUCH = 1.25;
export declare const EYE_HEIGHT_STAND = 1.62;
export declare const EYE_HEIGHT_CROUCH = 1.05;
export declare const GRAVITY = 22;
export declare const JUMP_VELOCITY = 7.4;
export declare const BASE_RUN_SPEED = 6.4;
export declare const WALK_SPEED_MULT = 0.56;
export declare const CROUCH_SPEED_MULT = 0.52;
export declare const RANKS: {
    name: string;
    minMmr: number;
    color: string;
}[];
export declare function getRankInfo(mmr: number): {
    name: string;
    minMmr: number;
    color: string;
};
export declare function getLevelFromXp(xp: number): {
    level: number;
    currentXp: number;
    nextLevelXp: number;
};
export declare function clamp(v: number, min: number, max: number): number;
export declare function dist3(a: Vec3, b: Vec3): number;
export declare function dist2D(a: Vec3, b: Vec3): number;
export declare function stepPlayerMovement(pos: Vec3, vel: Vec3, input: PlayerInputPacket, colliders: AABB[], weaponSpeedMult?: number): {
    pos: Vec3;
    vel: Vec3;
    grounded: boolean;
};
export declare function raycastAABB(origin: Vec3, dir: Vec3, maxDist: number, box: AABB): {
    dist: number;
    normal: Vec3;
} | null;
export declare function raycastWorld(origin: Vec3, dir: Vec3, maxDist: number, colliders: AABB[]): {
    dist: number;
    point: Vec3;
    normal: Vec3;
    box: AABB;
} | null;
export declare function raycastPlayerHitbox(origin: Vec3, dir: Vec3, maxDist: number, targetPos: Vec3, crouching: boolean): {
    zone: 'head' | 'body' | 'leg';
    dist: number;
    point: Vec3;
} | null;
