import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  FriendEntry,
  FriendRequestEntry,
  GameMode,
  MatchHistoryEntry,
  Team,
  UserProfile,
  getLevelFromXp,
  getRankInfo,
} from '@gang-bang/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '../schema.sql');
const schemaSql = fs.readFileSync(schemaPath, 'utf8');

const DATABASE_URL = process.env.DATABASE_URL?.trim();
export const dbMode: 'postgres' | 'sqlite' = DATABASE_URL ? 'postgres' : 'sqlite';

let pgPool: pg.Pool | null = null;
let sqliteDb: DatabaseSync | null = null;

function toPgPlaceholders(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

export async function initDb() {
  if (dbMode === 'postgres' && DATABASE_URL) {
    const useSsl =
      process.env.DATABASE_SSL === 'true' ||
      (process.env.DATABASE_SSL !== 'false' &&
        (DATABASE_URL.includes('supabase.') || DATABASE_URL.includes('sslmode=require')));
    const poolMax = Number(process.env.PG_POOL_MAX || 8);

    pgPool = new pg.Pool({
      connectionString: DATABASE_URL,
      max: poolMax,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });

    let lastErr: any;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const client = await pgPool.connect();
        try {
          await client.query(schemaSql);
        } finally {
          client.release();
        }
        console.log(`[DB] Connected to PostgreSQL (SSL=${useSsl}, pool max=${poolMax})`);
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`[DB] PostgreSQL connect attempt ${attempt}/3 failed, retrying...`);
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    throw lastErr;
  } else {
    const dataDir = process.env.DATA_DIR || path.resolve(__dirname, '../data');
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = process.env.SQLITE_PATH || path.join(dataDir, 'gangbang.db');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    sqliteDb.exec(schemaSql);
    console.log('[DB] Using local SQLite at', dbPath);
  }
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    try {
      sqliteDb.close();
    } catch {}
    sqliteDb = null;
  }
}

async function queryOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
  if (pgPool) {
    const res = await pgPool.query(toPgPlaceholders(sql), params);
    return (res.rows[0] as T) ?? null;
  }
  const row = sqliteDb!.prepare(sql).get(...params) as T | undefined;
  return row ?? null;
}

async function queryAll<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  if (pgPool) {
    const res = await pgPool.query(toPgPlaceholders(sql), params);
    return res.rows as T[];
  }
  return sqliteDb!.prepare(sql).all(...params) as T[];
}

async function execute(sql: string, params: any[] = []): Promise<void> {
  if (pgPool) {
    await pgPool.query(toPgPlaceholders(sql), params);
    return;
  }
  sqliteDb!.prepare(sql).run(...params);
}

const STARTER_SKINS = ['shadow_strike', 'ancient_warrior', 'toxic_venom'];

export async function createUserAccount(
  username: string,
  passwordHash: string,
  salt: string,
  isGuest = false
): Promise<UserProfile> {
  const id = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const now = new Date().toISOString();

  await execute(
    'INSERT INTO users (id, username, password_hash, salt, is_guest, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, username, passwordHash, salt, isGuest ? 1 : 0, now]
  );

  await execute(
    'INSERT INTO profiles (user_id, level, xp, mmr, currency) VALUES (?, 1, 0, 500, 4500)',
    [id]
  );

  for (const skinId of STARTER_SKINS) {
    await execute(
      'INSERT INTO inventory_skins (user_id, skin_id, acquired_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      [id, skinId, now]
    );
  }
  await execute(
    'INSERT INTO equipped_skins (user_id, weapon_id, skin_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    [id, 'phantom', 'shadow_strike']
  );

  return (await getUserProfile(id))!;
}

export async function getUserByUsername(username: string): Promise<{
  id: string;
  username: string;
  password_hash: string;
  salt: string;
  is_guest: number;
} | null> {
  return queryOne(
    'SELECT id, username, password_hash, salt, is_guest FROM users WHERE LOWER(username) = LOWER(?)',
    [username]
  );
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  const row = await queryOne<any>(
    `SELECT u.id, u.username, u.created_at, p.*
     FROM users u
     JOIN profiles p ON u.id = p.user_id
     WHERE u.id = ?`,
    [userId]
  );

  if (!row) return null;

  const weaponKills: Record<string, number> = JSON.parse(row.weapon_kills_json || '{}');
  let favWeapon = 'phantom';
  let bestKills = -1;
  for (const [w, k] of Object.entries(weaponKills)) {
    if (k > bestKills) {
      bestKills = k;
      favWeapon = w;
    }
  }

  const levelInfo = getLevelFromXp(row.xp);
  const rankInfo = getRankInfo(row.mmr);

  return {
    id: row.id,
    username: row.username,
    level: levelInfo.level,
    xp: row.xp,
    rank: rankInfo.name,
    mmr: row.mmr,
    currency: row.currency,
    kills: row.kills,
    deaths: row.deaths,
    assists: row.assists,
    headshots: row.headshots,
    matchesPlayed: row.matches_played,
    matchesWon: row.matches_won,
    favoriteWeapon: favWeapon,
    createdAt: row.created_at,
  };
}

export async function getSelectedOperator(userId: string): Promise<string> {
  const row = await queryOne<any>('SELECT selected_operator FROM profiles WHERE user_id = ?', [userId]);
  return row?.selected_operator || 'vortex';
}

export async function setSelectedOperator(userId: string, operatorId: string) {
  await execute('UPDATE profiles SET selected_operator = ? WHERE user_id = ?', [operatorId, userId]);
}

export async function getUserInventory(userId: string): Promise<{
  ownedSkins: string[];
  equippedSkins: Record<string, string>;
}> {
  const ownedRows = await queryAll<{ skin_id: string }>(
    'SELECT skin_id FROM inventory_skins WHERE user_id = ?',
    [userId]
  );
  const equippedRows = await queryAll<{ weapon_id: string; skin_id: string }>(
    'SELECT weapon_id, skin_id FROM equipped_skins WHERE user_id = ?',
    [userId]
  );

  const equippedSkins: Record<string, string> = {};
  for (const r of equippedRows) {
    equippedSkins[r.weapon_id] = r.skin_id;
  }

  return {
    ownedSkins: ownedRows.map((r) => r.skin_id),
    equippedSkins,
  };
}

export async function purchaseSkin(
  userId: string,
  skinId: string,
  price: number
): Promise<{ ok: boolean; error?: string; currency?: number }> {
  const profile = await queryOne<any>('SELECT currency FROM profiles WHERE user_id = ?', [userId]);
  if (!profile) return { ok: false, error: 'Profile not found' };

  const already = await queryOne('SELECT 1 FROM inventory_skins WHERE user_id = ? AND skin_id = ?', [
    userId,
    skinId,
  ]);
  if (already) return { ok: false, error: 'Skin already owned' };
  if (profile.currency < price) return { ok: false, error: 'Insufficient GB Credits' };

  const nextCurrency = profile.currency - price;
  await execute('UPDATE profiles SET currency = ? WHERE user_id = ?', [nextCurrency, userId]);
  await execute(
    'INSERT INTO inventory_skins (user_id, skin_id, acquired_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    [userId, skinId, new Date().toISOString()]
  );

  return { ok: true, currency: nextCurrency };
}

export async function equipSkin(
  userId: string,
  weaponId: string,
  skinId: string | null
): Promise<{ ok: boolean; error?: string }> {
  if (skinId === null) {
    await execute('DELETE FROM equipped_skins WHERE user_id = ? AND weapon_id = ?', [userId, weaponId]);
    return { ok: true };
  }
  const owned = await queryOne('SELECT 1 FROM inventory_skins WHERE user_id = ? AND skin_id = ?', [
    userId,
    skinId,
  ]);
  if (!owned) return { ok: false, error: 'You do not own this skin' };

  await execute(
    `INSERT INTO equipped_skins (user_id, weapon_id, skin_id)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, weapon_id) DO UPDATE SET skin_id = excluded.skin_id`,
    [userId, weaponId, skinId]
  );
  return { ok: true };
}

export async function sendFriendRequest(
  fromUserId: string,
  targetUsername: string
): Promise<{ ok: boolean; error?: string }> {
  const target = await getUserByUsername(targetUsername);
  if (!target) return { ok: false, error: 'Player not found' };
  if (target.id === fromUserId) return { ok: false, error: 'Cannot add yourself' };

  const alreadyFriend = await queryOne('SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?', [
    fromUserId,
    target.id,
  ]);
  if (alreadyFriend) return { ok: false, error: 'Already friends' };

  const reverseReq = await queryOne<any>(
    'SELECT id FROM friend_requests WHERE from_user_id = ? AND to_user_id = ?',
    [target.id, fromUserId]
  );
  if (reverseReq) {
    await acceptFriendRequest(fromUserId, reverseReq.id);
    return { ok: true };
  }

  const reqId = `fr_${crypto.randomUUID().slice(0, 12)}`;
  try {
    await execute(
      'INSERT INTO friend_requests (id, from_user_id, to_user_id, created_at) VALUES (?, ?, ?, ?)',
      [reqId, fromUserId, target.id, new Date().toISOString()]
    );
    return { ok: true };
  } catch {
    return { ok: false, error: 'Friend request already sent' };
  }
}

export async function acceptFriendRequest(
  userId: string,
  requestId: string
): Promise<{ ok: boolean; error?: string }> {
  const req = await queryOne<any>('SELECT * FROM friend_requests WHERE id = ? AND to_user_id = ?', [
    requestId,
    userId,
  ]);
  if (!req) return { ok: false, error: 'Request not found' };

  const now = new Date().toISOString();
  await execute('INSERT INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [
    req.from_user_id,
    req.to_user_id,
    now,
  ]);
  await execute('INSERT INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [
    req.to_user_id,
    req.from_user_id,
    now,
  ]);
  await execute('DELETE FROM friend_requests WHERE id = ?', [requestId]);
  return { ok: true };
}

export async function declineFriendRequest(userId: string, requestId: string) {
  await execute('DELETE FROM friend_requests WHERE id = ? AND (to_user_id = ? OR from_user_id = ?)', [
    requestId,
    userId,
    userId,
  ]);
}

export async function getFriendsAndRequests(
  userId: string,
  presenceLookup: (id: string) => { status: FriendEntry['status']; roomCode?: string }
): Promise<{ friends: FriendEntry[]; incomingRequests: FriendRequestEntry[] }> {
  const fRows = await queryAll<{ id: string; username: string; xp: number; mmr: number }>(
    `SELECT u.id, u.username, p.xp, p.mmr
     FROM friends f
     JOIN users u ON f.friend_id = u.id
     JOIN profiles p ON u.id = p.user_id
     WHERE f.user_id = ?`,
    [userId]
  );

  const friends: FriendEntry[] = fRows.map((r) => {
    const pres = presenceLookup(r.id);
    return {
      userId: r.id,
      username: r.username,
      status: pres.status,
      roomCode: pres.roomCode,
      level: getLevelFromXp(r.xp).level,
      rank: getRankInfo(r.mmr).name,
    };
  });

  const reqRows = await queryAll<any>(
    `SELECT fr.id, fr.from_user_id, u1.username as from_username, fr.to_user_id, u2.username as to_username, fr.created_at
     FROM friend_requests fr
     JOIN users u1 ON fr.from_user_id = u1.id
     JOIN users u2 ON fr.to_user_id = u2.id
     WHERE fr.to_user_id = ?`,
    [userId]
  );

  const incomingRequests: FriendRequestEntry[] = reqRows.map((r) => ({
    id: r.id,
    fromUserId: r.from_user_id,
    fromUsername: r.from_username,
    toUserId: r.to_user_id,
    toUsername: r.to_username,
    createdAt: r.created_at,
  }));

  return { friends, incomingRequests };
}

export async function recordMatchResult(params: {
  matchId: string;
  mapId: string;
  mode: GameMode;
  attackerScore: number;
  defenderScore: number;
  winnerTeam: Team;
  participants: Array<{
    userId: string;
    team: Team;
    operatorId: string;
    kills: number;
    deaths: number;
    assists: number;
    headshots: number;
    mvp: boolean;
    weaponKills: Record<string, number>;
  }>;
}) {
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO match_history (id, map_id, mode, attacker_score, defender_score, winner_team, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    [
      params.matchId,
      params.mapId,
      params.mode,
      params.attackerScore,
      params.defenderScore,
      params.winnerTeam,
      now,
    ]
  );

  for (const p of params.participants) {
    const won = p.team === params.winnerTeam;
    const xpEarned = 180 + p.kills * 25 + p.assists * 10 + (won ? 160 : 40) + (p.mvp ? 75 : 0);
    const currencyEarned = 150 + (won ? 150 : 50) + p.kills * 10;
    const mmrDelta = params.mode === 'competitive' ? (won ? 26 + p.kills : -18 + Math.min(8, p.kills)) : 0;

    await execute(
      `INSERT INTO match_participants
       (match_id, user_id, team, operator_id, kills, deaths, assists, headshots, mvp, xp_earned)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [
        params.matchId,
        p.userId,
        p.team,
        p.operatorId,
        p.kills,
        p.deaths,
        p.assists,
        p.headshots,
        p.mvp ? 1 : 0,
        xpEarned,
      ]
    );

    const existing = await queryOne<any>('SELECT xp, mmr, weapon_kills_json FROM profiles WHERE user_id = ?', [
      p.userId,
    ]);
    if (!existing) continue;

    const nextXp = existing.xp + xpEarned;
    const nextLevel = getLevelFromXp(nextXp).level;
    const nextMmr = Math.max(0, existing.mmr + mmrDelta);

    const mergedWeapons: Record<string, number> = JSON.parse(existing.weapon_kills_json || '{}');
    for (const [w, count] of Object.entries(p.weaponKills)) {
      mergedWeapons[w] = (mergedWeapons[w] || 0) + count;
    }

    await execute(
      `UPDATE profiles
       SET xp = ?, level = ?, mmr = ?, currency = currency + ?,
           kills = kills + ?, deaths = deaths + ?, assists = assists + ?, headshots = headshots + ?,
           matches_played = matches_played + 1, matches_won = matches_won + ?,
           weapon_kills_json = ?
       WHERE user_id = ?`,
      [
        nextXp,
        nextLevel,
        nextMmr,
        currencyEarned,
        p.kills,
        p.deaths,
        p.assists,
        p.headshots,
        won ? 1 : 0,
        JSON.stringify(mergedWeapons),
        p.userId,
      ]
    );
  }
}

export async function getMatchHistory(userId: string): Promise<MatchHistoryEntry[]> {
  const rows = await queryAll<any>(
    `SELECT m.*, mp.team as player_team, mp.kills, mp.deaths, mp.assists, mp.headshots, mp.mvp, mp.xp_earned
     FROM match_participants mp
     JOIN match_history m ON mp.match_id = m.id
     WHERE mp.user_id = ?
     ORDER BY m.created_at DESC
     LIMIT 25`,
    [userId]
  );

  return rows.map((r) => ({
    id: r.id,
    mapId: r.map_id,
    mode: r.mode,
    attackerScore: r.attacker_score,
    defenderScore: r.defender_score,
    winnerTeam: r.winner_team,
    playerTeam: r.player_team,
    kills: r.kills,
    deaths: r.deaths,
    assists: r.assists,
    headshots: r.headshots,
    mvp: Boolean(r.mvp),
    xpEarned: r.xp_earned,
    createdAt: r.created_at,
  }));
}

export async function createReport(reporterId: string, targetId: string, reason: string) {
  await execute('INSERT INTO player_reports (id, reporter_id, target_id, reason, created_at) VALUES (?, ?, ?, ?, ?)', [
    `rep_${crypto.randomUUID().slice(0, 10)}`,
    reporterId,
    targetId,
    reason,
    new Date().toISOString(),
  ]);
}

// --- ACTIVE ROOM PERSISTENCE FOR SERVER RESTARTS ---
export async function saveActiveRoomState(roomCode: string, state: any) {
  const json = JSON.stringify(state);
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO active_rooms (room_code, state_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(room_code) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
    [roomCode, json, now]
  );
}

export async function deleteActiveRoomState(roomCode: string) {
  await execute('DELETE FROM active_rooms WHERE room_code = ?', [roomCode]);
}

export async function loadAllActiveRoomStates(): Promise<Array<{ roomCode: string; state: any; updatedAt: string }>> {
  const rows = await queryAll<{ room_code: string; state_json: string; updated_at: string }>(
    'SELECT room_code, state_json, updated_at FROM active_rooms'
  );
  const results: Array<{ roomCode: string; state: any; updatedAt: string }> = [];
  for (const r of rows) {
    try {
      results.push({
        roomCode: r.room_code,
        state: JSON.parse(r.state_json),
        updatedAt: r.updated_at,
      });
    } catch {}
  }
  return results;
}
