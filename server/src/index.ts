import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { Server, type Socket } from 'socket.io';
import {
  MAPS,
  OPERATOR_MAP,
  SKIN_MAP,
  WEAPONS,
  type MatchSettings,
  type PlayerInputPacket,
  type RoomInfo,
  type Team,
  type Vec3,
  type WeaponSlot,
} from '@gang-bang/shared';
import {
  AuthedRequest,
  hashPassword,
  requireAuth,
  signToken,
  verifyPassword,
  verifyToken,
} from './auth.js';
import {
  acceptFriendRequest,
  closeDb,
  createReport,
  createUserAccount,
  dbMode,
  declineFriendRequest,
  equipSkin,
  getFriendsAndRequests,
  getMatchHistory,
  getSelectedOperator,
  getUserByUsername,
  getUserInventory,
  getUserProfile,
  initDb,
  purchaseSkin,
  sendFriendRequest,
  setSelectedOperator,
} from './db.js';
import { RoomManager } from './roomManager.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';
const CLIENT_ORIGIN = (process.env.CLIENT_ORIGIN || '*').trim();
const ALLOW_PAGES_PREVIEWS = process.env.ALLOW_PAGES_PREVIEWS === 'true';
const allowedOrigins = CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);

const corsOrigin = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (!origin || CLIENT_ORIGIN === '*' || allowedOrigins.includes(origin)) {
    callback(null, true);
    return;
  }
  if (ALLOW_PAGES_PREVIEWS && /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev$/i.test(origin)) {
    callback(null, true);
    return;
  }
  if (/^https:\/\/[a-z0-9-]+\.pages\.dev$/i.test(origin) && allowedOrigins.some((o) => o.endsWith('.pages.dev') && origin.endsWith(o.replace(/^https:\/\/[^.]+/, '')))) {
    callback(null, true);
    return;
  }
  callback(new Error(`Origin ${origin} not allowed by CORS`));
};

const app = express();
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json());

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  transports: ['websocket', 'polling'],
  pingInterval: 15000,
  pingTimeout: 20000,
});

const roomManager = new RoomManager(io);
let shuttingDown = false;

type ActionAck = (res: { ok: boolean; error?: string }) => void;
type RoomAck = (res: { ok: boolean; roomCode?: string; error?: string; room?: RoomInfo | null }) => void;

// --- HEALTH & METRICS ---
app.get('/api/health', (_req: Request, res: Response) => {
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  const metrics = roomManager.getMetrics();
  res.status(shuttingDown ? 503 : 200).json({
    ok: !shuttingDown,
    game: 'GANG BANG',
    database: dbMode,
    arch: process.arch,
    uptimeSec: Math.round(process.uptime()),
    cpuTimeMs: Math.round((cpu.user + cpu.system) / 1000),
    memoryMB: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
    },
    ...metrics,
  });
});

// --- AUTH ---
app.post('/api/auth/register', async (req: Request, res: Response) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Username and password required' });
    return;
  }
  const cleanName = username.trim();
  if (!/^[a-zA-Z0-9_.-]{3,18}$/.test(cleanName)) {
    res.status(400).json({ error: 'Username must be 3-18 alphanumeric/underscore characters' });
    return;
  }
  if (password.length < 4) {
    res.status(400).json({ error: 'Password must be at least 4 characters' });
    return;
  }
  if (await getUserByUsername(cleanName)) {
    res.status(409).json({ error: 'Username already taken' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const profile = await createUserAccount(cleanName, hash, salt, false);
  const token = signToken(profile.id, profile.username);
  const inventory = await getUserInventory(profile.id);
  const selectedOperator = await getSelectedOperator(profile.id);
  res.json({ token, profile, inventory, selectedOperator });
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Username and password required' });
    return;
  }
  const user = await getUserByUsername(username.trim());
  if (!user || !verifyPassword(password, user.password_hash, user.salt)) {
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }
  const profile = (await getUserProfile(user.id))!;
  const token = signToken(profile.id, profile.username);
  const inventory = await getUserInventory(profile.id);
  const selectedOperator = await getSelectedOperator(profile.id);
  res.json({ token, profile, inventory, selectedOperator });
});

app.post('/api/auth/guest', async (req: Request, res: Response) => {
  const rawName = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const suffix = Math.floor(1000 + Math.random() * 9000);
  const base = rawName.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 12) || 'Agent';
  let candidate = `${base}_${suffix}`;
  while (await getUserByUsername(candidate)) {
    candidate = `${base}_${Math.floor(1000 + Math.random() * 9000)}`;
  }
  const { hash, salt } = hashPassword(`guest_${Math.random()}`);
  const profile = await createUserAccount(candidate, hash, salt, true);
  const token = signToken(profile.id, profile.username);
  const inventory = await getUserInventory(profile.id);
  const selectedOperator = await getSelectedOperator(profile.id);
  res.json({ token, profile, inventory, selectedOperator });
});

// --- PROFILE & PROGRESSION ---
app.get('/api/profile', requireAuth, async (req: AuthedRequest, res: Response) => {
  const [profile, inventory, selectedOperator] = await Promise.all([
    getUserProfile(req.userId!),
    getUserInventory(req.userId!),
    getSelectedOperator(req.userId!),
  ]);
  res.json({ profile, inventory, selectedOperator });
});

app.post('/api/profile/operator', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { operatorId } = (req.body || {}) as { operatorId?: unknown };
  if (typeof operatorId !== 'string' || !OPERATOR_MAP[operatorId]) {
    res.status(400).json({ error: 'Unknown operator' });
    return;
  }
  await setSelectedOperator(req.userId!, operatorId);
  res.json({ ok: true, selectedOperator: operatorId });
});

app.get('/api/matches', requireAuth, async (req: AuthedRequest, res: Response) => {
  const history = await getMatchHistory(req.userId!);
  res.json({ matches: history });
});

// --- INVENTORY & STORE ---
app.post('/api/store/buy', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { skinId } = (req.body || {}) as { skinId?: unknown };
  const skin = typeof skinId === 'string' ? SKIN_MAP[skinId] : undefined;
  if (!skin) {
    res.status(400).json({ error: 'Skin not found' });
    return;
  }
  const result = await purchaseSkin(req.userId!, skin.id, skin.priceCredits);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    currency: result.currency,
    inventory: await getUserInventory(req.userId!),
  });
});

app.post('/api/inventory/equip', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { weaponId, skinId } = (req.body || {}) as { weaponId?: unknown; skinId?: unknown };
  if (typeof weaponId !== 'string' || !WEAPONS[weaponId]) {
    res.status(400).json({ error: 'Weapon not found' });
    return;
  }
  let normalizedSkinId: string | null = null;
  if (skinId !== null) {
    const skin = typeof skinId === 'string' ? SKIN_MAP[skinId] : undefined;
    if (!skin) {
      res.status(400).json({ error: 'Skin not found' });
      return;
    }
    if (!skin.weaponIds.includes('all') && !skin.weaponIds.includes(weaponId)) {
      res.status(400).json({ error: 'Skin is not compatible with this weapon' });
      return;
    }
    normalizedSkinId = skin.id;
  }
  const result = await equipSkin(req.userId!, weaponId, normalizedSkinId);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, inventory: await getUserInventory(req.userId!) });
});

// --- FRIENDS & SOCIAL ---
app.get('/api/friends', requireAuth, async (req: AuthedRequest, res: Response) => {
  const data = await getFriendsAndRequests(req.userId!, (uid) => roomManager.getPresence(uid));
  res.json(data);
});

app.post('/api/friends/request', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { username } = (req.body || {}) as { username?: unknown };
  if (typeof username !== 'string') {
    res.status(400).json({ error: 'Username required' });
    return;
  }
  const result = await sendFriendRequest(req.userId!, username.trim());
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/friends/accept', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { requestId } = (req.body || {}) as { requestId?: unknown };
  if (typeof requestId !== 'string') {
    res.status(400).json({ error: 'Request ID required' });
    return;
  }
  const result = await acceptFriendRequest(req.userId!, requestId);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/friends/decline', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { requestId } = (req.body || {}) as { requestId?: unknown };
  if (typeof requestId !== 'string') {
    res.status(400).json({ error: 'Request ID required' });
    return;
  }
  await declineFriendRequest(req.userId!, requestId);
  res.json({ ok: true });
});

app.post('/api/report', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { targetId, reason } = (req.body || {}) as { targetId?: unknown; reason?: unknown };
  if (typeof targetId !== 'string' || typeof reason !== 'string') {
    res.status(400).json({ error: 'Target and reason required' });
    return;
  }
  await createReport(req.userId!, targetId, reason.slice(0, 200));
  res.json({ ok: true });
});

app.get('/api/rooms/:code', requireAuth, (req: AuthedRequest, res: Response) => {
  const code = String(req.params.code || '').toUpperCase();
  const room = roomManager.rooms.get(code);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  res.json({ room: room.getRoomInfo() });
});

// Serve static frontend in production when client/dist exists
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// --- SOCKET.IO AUTHENTICATED MULTIPLAYER ---
io.use(async (socket: Socket, next: (err?: Error) => void) => {
  try {
    const token = socket.handshake.auth?.token as string | undefined;
    const payload = token ? verifyToken(token) : null;
    if (!payload) {
      next(new Error('Authentication required'));
      return;
    }
    const profile = await getUserProfile(payload.userId);
    if (!profile) {
      next(new Error('User not found'));
      return;
    }
    socket.data.userId = profile.id;
    socket.data.username = profile.username;
    next();
  } catch (err: unknown) {
    next(err instanceof Error ? err : new Error(String(err)));
  }
});

io.on('connection', (socket: Socket) => {
  const userId = socket.data.userId as string;
  roomManager.registerSocket(userId, socket);

  socket.on('ping_check', (sentAt: number, cb?: (ack: number) => void) => {
    const room = roomManager.getRoomForUser(userId);
    if (room) {
      const p = room.players.get(userId);
      if (p && typeof sentAt === 'number') {
        p.ping = Math.max(1, Math.min(999, Date.now() - sentAt));
      }
    }
    if (typeof cb === 'function') cb(Date.now());
  });

  socket.on('create_room', async (settings: Partial<MatchSettings>, cb?: RoomAck) => {
    const res = await roomManager.createRoom(socket, userId, settings || {});
    const room = res.ok && res.roomCode ? roomManager.rooms.get(res.roomCode)?.getRoomInfo() : null;
    if (cb) cb({ ...res, room });
  });

  socket.on('join_room', async (payload: { roomCode: string }, cb?: RoomAck) => {
    const res = await roomManager.joinRoom(socket, userId, payload?.roomCode || '');
    const room = res.ok && res.roomCode ? roomManager.rooms.get(res.roomCode)?.getRoomInfo() : null;
    if (cb) cb({ ...res, room });
  });

  socket.on('queue_match', async (payload: { mode: 'competitive' | 'unrated' }, cb?: RoomAck) => {
    const mode = payload?.mode === 'competitive' ? 'competitive' : 'unrated';
    const res = await roomManager.findOrCreatePublicMatch(socket, userId, mode);
    const room = res.ok && res.roomCode ? roomManager.rooms.get(res.roomCode)?.getRoomInfo() : null;
    if (cb) cb({ ...res, room });
  });

  socket.on('leave_room', () => {
    roomManager.leaveCurrentRoom(userId);
  });

  socket.on('switch_team', (payload: { team: Team }, cb?: ActionAck) => {
    const room = roomManager.getRoomForUser(userId);
    if (!room) return cb?.({ ok: false, error: 'Not in room' });
    const res = room.switchTeam(userId, payload.team);
    cb?.(res);
  });

  socket.on('toggle_ready', () => {
    roomManager.getRoomForUser(userId)?.toggleReady(userId);
  });

  socket.on('select_operator', async (payload: { operatorId: string }) => {
    if (OPERATOR_MAP[payload?.operatorId]) {
      await setSelectedOperator(userId, payload.operatorId);
      roomManager.getRoomForUser(userId)?.selectOperator(userId, payload.operatorId);
    }
  });

  socket.on('update_room_settings', (patch: Partial<MatchSettings>, cb?: ActionAck) => {
    const room = roomManager.getRoomForUser(userId);
    if (!room) return cb?.({ ok: false, error: 'Not in room' });
    cb?.(room.updateSettings(userId, patch));
  });

  socket.on('vote_map', (payload: { mapId: string }) => {
    if (MAPS[payload?.mapId as keyof typeof MAPS]) {
      roomManager.getRoomForUser(userId)?.voteMap(userId, payload.mapId);
    }
  });

  socket.on('kick_player', (payload: { targetUserId: string }, cb?: ActionAck) => {
    const room = roomManager.getRoomForUser(userId);
    if (!room) return cb?.({ ok: false, error: 'Not in room' });
    const res = room.kickPlayer(userId, payload.targetUserId);
    if (res.ok) roomManager.userRoom.delete(payload.targetUserId);
    cb?.(res);
  });

  socket.on('transfer_host', (payload: { targetUserId: string }, cb?: ActionAck) => {
    const room = roomManager.getRoomForUser(userId);
    if (!room) return cb?.({ ok: false, error: 'Not in room' });
    cb?.(room.transferHost(userId, payload.targetUserId));
  });

  socket.on('invite_friend', async (payload: { friendUserId: string }, cb?: ActionAck) => {
    cb?.(await roomManager.sendLobbyInvite(userId, payload.friendUserId));
  });

  socket.on('start_match', (cb?: ActionAck) => {
    const room = roomManager.getRoomForUser(userId);
    if (!room) return cb?.({ ok: false, error: 'Not in room' });
    cb?.(room.startMatch(userId));
  });

  // --- IN-MATCH AUTHORITATIVE ACTIONS ---
  socket.on('player_input', (inp: PlayerInputPacket) => {
    roomManager.getRoomForUser(userId)?.handlePlayerInput(userId, inp);
  });

  socket.on('player_shoot', (payload: { yaw: number; pitch: number; ads: boolean; origin?: Vec3 }) => {
    roomManager.getRoomForUser(userId)?.handleShoot(userId, payload);
  });

  socket.on('player_reload', () => {
    roomManager.getRoomForUser(userId)?.handleReload(userId);
  });

  socket.on('switch_weapon', (payload: { slot: WeaponSlot }) => {
    roomManager.getRoomForUser(userId)?.handleSwitchWeapon(userId, payload.slot);
  });

  socket.on('drop_weapon', () => {
    roomManager.getRoomForUser(userId)?.handleDropWeapon(userId);
  });

  socket.on(
    'buy_item',
    (payload: { itemType: 'weapon' | 'armor' | 'ability'; itemId: string }, cb?: ActionAck) => {
      const room = roomManager.getRoomForUser(userId);
      if (!room) return cb?.({ ok: false, error: 'Not in room' });
      cb?.(room.handleBuy(userId, payload));
    }
  );

  socket.on('player_interact', (payload: { active: boolean }) => {
    roomManager.getRoomForUser(userId)?.handleInteract(userId, Boolean(payload?.active));
  });

  socket.on('use_ability', (payload: { key: 'Q' | 'C' }) => {
    if (payload?.key === 'Q' || payload?.key === 'C') {
      roomManager.getRoomForUser(userId)?.handleUseAbility(userId, payload.key);
    }
  });

  socket.on('tactical_ping', (payload: { yaw: number; pitch: number; kind?: 'danger' | 'assist' | 'site' }) => {
    if (typeof payload?.yaw === 'number' && typeof payload?.pitch === 'number') {
      roomManager.getRoomForUser(userId)?.handleTacticalPing(userId, payload);
    }
  });

  socket.on('chat_message', (payload: { channel: 'all' | 'team' | 'lobby'; text: string }) => {
    roomManager.getRoomForUser(userId)?.sendChat(userId, payload.channel || 'all', payload.text || '');
  });

  socket.on('disconnect', () => {
    roomManager.handleSocketDisconnect(userId, socket.id);
  });
});

async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[GANG BANG SERVER] ${signal} received — persisting active matches and shutting down...`);
  try {
    io.emit('server_restarting', {
      message: 'Game server restarting — match state saved. Reconnecting automatically...',
    });
    await roomManager.persistAllRooms();
    roomManager.stopAllRooms();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
      setTimeout(resolve, 1500);
    });
    await closeDb();
  } catch (err) {
    console.error('[Shutdown Error]', err);
  }
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

async function bootstrap() {
  await initDb();
  await roomManager.restoreRoomsFromDb();
  httpServer.listen(PORT, HOST, () => {
    console.log(`[GANG BANG SERVER] Listening on http://${HOST}:${PORT} (DB: ${dbMode}, Arch: ${process.arch})`);
  });
}

bootstrap().catch((err) => {
  console.error('[Bootstrap Error]', err);
  process.exit(1);
});
