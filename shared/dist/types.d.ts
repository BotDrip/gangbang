export type Team = 'attackers' | 'defenders';
export type GameMode = 'competitive' | 'unrated' | 'custom' | 'practice' | 'training';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type MatchPhase = 'lobby' | 'operator_select' | 'buy' | 'combat' | 'bomb_planted' | 'round_end' | 'match_end';
export type WeaponCategory = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'lmg' | 'melee';
export type WeaponSlot = 'primary' | 'secondary' | 'melee';
export type SkinTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'exclusive';
export interface Vec3 {
    x: number;
    y: number;
    z: number;
}
export interface AABB {
    id: string;
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
    material?: 'concrete' | 'metal' | 'wood' | 'sandstone' | 'neon' | 'glass' | 'crate' | 'floor' | 'barrier';
    color?: string;
    emissive?: string;
    label?: string;
    penetrable?: boolean;
}
export interface BombSiteDef {
    id: 'A' | 'B';
    name: string;
    center: Vec3;
    radius: number;
}
export interface MapDefinition {
    id: 'neon_city' | 'desert_fortress' | 'industrial_complex';
    name: string;
    subtitle: string;
    themeColor: string;
    skyColor: string;
    fogColor: string;
    ambientColor: string;
    sunColor: string;
    bounds: {
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
    };
    attackerSpawns: Vec3[];
    defenderSpawns: Vec3[];
    buyBarriers: AABB[];
    geometry: AABB[];
    bombSites: BombSiteDef[];
    callouts: {
        name: string;
        x: number;
        z: number;
    }[];
}
export interface WeaponDefinition {
    id: string;
    name: string;
    category: WeaponCategory;
    slot: WeaponSlot;
    cost: number;
    fireMode: 'auto' | 'semi' | 'burst' | 'melee';
    pellets?: number;
    damageHead: number;
    damageBody: number;
    damageLeg: number;
    falloffStart: number;
    falloffMultiplier: number;
    rpm: number;
    magSize: number;
    reserveAmmo: number;
    reloadTimeMs: number;
    equipTimeMs: number;
    baseSpread: number;
    moveSpread: number;
    adsSpreadMultiplier: number;
    recoilVertical: number;
    recoilHorizontal: number;
    recoilRecovery: number;
    adsFov: number;
    moveSpeedMultiplier: number;
    range: number;
    silenced?: boolean;
    killReward: number;
    modelStyle: 'classic' | 'heavy_pistol' | 'auto_pistol' | 'tactical_pistol' | 'compact_smg' | 'rapid_smg' | 'tactical_smg' | 'pump_shotgun' | 'auto_shotgun' | 'phantom' | 'vandal' | 'precision_rifle' | 'burst_rifle' | 'light_sniper' | 'heavy_sniper' | 'heavy_lmg' | 'tactical_lmg' | 'knife';
    description: string;
    audioPitch: number;
}
export interface SkinDefinition {
    id: string;
    name: string;
    tier: SkinTier;
    weaponIds: string[];
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    emissiveColor?: string;
    metalness: number;
    roughness: number;
    pattern: 'solid' | 'digital' | 'dragon' | 'glitch' | 'galaxy' | 'flame' | 'crystal' | 'gold' | 'venom' | 'carbon';
    killEffect?: 'spark' | 'plasma' | 'dragon_burst' | 'void' | 'crimson' | 'ice' | 'solar';
    priceCredits: number;
    featured?: boolean;
    meleeStyle?: 'tactical' | 'katana' | 'karambit' | 'butterfly';
    description: string;
}
export type AbilityEffectType = 'smoke' | 'flash' | 'recon' | 'shield' | 'heal' | 'barrier' | 'molly' | 'sensor';
export interface AbilityDefinition {
    id: string;
    key: 'Q' | 'C';
    name: string;
    type: AbilityEffectType;
    cost: number;
    maxCharges: number;
    cooldownMs: number;
    durationMs: number;
    radius: number;
    description: string;
}
export interface OperatorDefinition {
    id: string;
    name: string;
    role: 'Duelist' | 'Controller' | 'Initiator' | 'Sentinel';
    codename: string;
    bio: string;
    primaryColor: string;
    secondaryColor: string;
    visorColor: string;
    abilities: [AbilityDefinition, AbilityDefinition];
}
export interface MatchSettings {
    mode: GameMode;
    mapId: MapDefinition['id'];
    roundsToWin: number;
    buyTimeSec: number;
    roundTimeSec: number;
    bombTimeSec: number;
    overtimeEnabled: boolean;
    friendlyFire: boolean;
    allowCheats: boolean;
}
export interface LobbyPlayer {
    userId: string;
    username: string;
    team: Team;
    ready: boolean;
    isHost: boolean;
    connected: boolean;
    operatorId: string;
    ping: number;
    rank: string;
    level: number;
    equippedSkins: Record<string, string>;
}
export interface RoomInfo {
    roomId: string;
    roomCode: string;
    hostId: string;
    phase: MatchPhase;
    settings: MatchSettings;
    players: LobbyPlayer[];
    mapVotes: Record<string, string[]>;
    maxPlayers: number;
}
export interface PlayerMatchState {
    userId: string;
    username: string;
    team: Team;
    operatorId: string;
    alive: boolean;
    hp: number;
    maxHp: number;
    shieldHp: number;
    armor: 0 | 25 | 50;
    pos: Vec3;
    vel: Vec3;
    yaw: number;
    pitch: number;
    crouching: boolean;
    walking: boolean;
    grounded: boolean;
    activeSlot: WeaponSlot;
    primaryWeapon: string | null;
    secondaryWeapon: string | null;
    meleeWeapon: string;
    ammo: Record<string, {
        mag: number;
        reserve: number;
    }>;
    reloadingUntil: number;
    credits: number;
    kills: number;
    deaths: number;
    assists: number;
    mvps: number;
    damageDealt: number;
    headshots: number;
    streak: number;
    bounty: number;
    hasBomb: boolean;
    plantingProgress: number;
    defusingProgress: number;
    flashUntil: number;
    flashIntensity: number;
    revealedUntil: number;
    abilityCharges: Record<string, number>;
    abilityCooldowns: Record<string, number>;
    equippedSkins: Record<string, string>;
    ping: number;
    connected: boolean;
    lastActionSeq: number;
}
export interface DroppedItem {
    id: string;
    kind: 'weapon' | 'bomb';
    weaponId?: string;
    skinId?: string;
    mag?: number;
    reserve?: number;
    pos: Vec3;
}
export interface ActiveAbilityObject {
    id: string;
    ownerId: string;
    team: Team;
    type: AbilityEffectType;
    pos: Vec3;
    radius: number;
    expiresAt: number;
    collider?: AABB;
}
export interface KillFeedEvent {
    id: string;
    killerId: string;
    killerName: string;
    killerTeam: Team;
    victimId: string;
    victimName: string;
    victimTeam: Team;
    weaponId: string;
    headshot: boolean;
    wallbang: boolean;
    killEffect?: string;
    timestamp: number;
}
export interface BombState {
    carrierId: string | null;
    planted: boolean;
    site: 'A' | 'B' | null;
    pos: Vec3 | null;
    plantedAt: number;
    detonateAt: number;
    defusingBy: string | null;
    defuseProgress: number;
    halfDefused: boolean;
}
export interface TacticalPing {
    id: string;
    userId: string;
    username: string;
    team: Team;
    pos: Vec3;
    kind: 'danger' | 'assist' | 'site';
    expiresAt: number;
}
export interface MatchSnapshot {
    serverTime: number;
    tick: number;
    phase: MatchPhase;
    roundNumber: number;
    attackerScore: number;
    defenderScore: number;
    phaseEndsAt: number;
    roundWinner: Team | null;
    roundEndReason: string | null;
    matchWinner: Team | null;
    bomb: BombState;
    players: PlayerMatchState[];
    droppedItems: DroppedItem[];
    activeAbilities: ActiveAbilityObject[];
    pings: TacticalPing[];
}
export interface PlayerInputPacket {
    seq: number;
    forward: number;
    strafe: number;
    yaw: number;
    pitch: number;
    jump: boolean;
    crouch: boolean;
    walk: boolean;
    ads: boolean;
    dt: number;
}
export interface UserProfile {
    id: string;
    username: string;
    level: number;
    xp: number;
    rank: string;
    mmr: number;
    currency: number;
    kills: number;
    deaths: number;
    assists: number;
    headshots: number;
    matchesPlayed: number;
    matchesWon: number;
    favoriteWeapon: string;
    createdAt: string;
}
export interface FriendEntry {
    userId: string;
    username: string;
    status: 'online' | 'in_lobby' | 'in_match' | 'offline';
    roomCode?: string;
    level: number;
    rank: string;
}
export interface FriendRequestEntry {
    id: string;
    fromUserId: string;
    fromUsername: string;
    toUserId: string;
    toUsername: string;
    createdAt: string;
}
export interface MatchHistoryEntry {
    id: string;
    mapId: string;
    mode: GameMode;
    attackerScore: number;
    defenderScore: number;
    winnerTeam: Team;
    playerTeam: Team;
    kills: number;
    deaths: number;
    assists: number;
    headshots: number;
    mvp: boolean;
    xpEarned: number;
    createdAt: string;
}
export interface ChatMessage {
    id: string;
    senderId: string;
    senderName: string;
    team: Team | 'system';
    channel: 'all' | 'team' | 'lobby' | 'system';
    text: string;
    timestamp: number;
}
