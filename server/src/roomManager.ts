import { Server, Socket } from 'socket.io';
import { FriendEntry, GameMode, MatchSettings } from '@gang-bang/shared';
import { GameRoom } from './gameRoom.js';
import {
  deleteActiveRoomState,
  getSelectedOperator,
  getUserInventory,
  getUserProfile,
  loadAllActiveRoomStates,
  saveActiveRoomState,
} from './db.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  public rooms = new Map<string, GameRoom>(); // roomCode -> GameRoom
  public userRoom = new Map<string, string>(); // userId -> roomCode
  public userSockets = new Map<string, string>(); // userId -> socketId
  private dirtyRooms = new Set<string>();
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(private io: Server) {
    this.persistTimer = setInterval(() => {
      this.flushDirtyRooms().catch(() => {});
    }, 5000);
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  private markRoomDirty = (roomCode: string) => {
    this.dirtyRooms.add(roomCode);
  };

  private handleRoomEmpty = (emptyCode: string) => {
    const room = this.rooms.get(emptyCode);
    room?.dispose();
    this.rooms.delete(emptyCode);
    this.dirtyRooms.delete(emptyCode);
    for (const [uid, rc] of this.userRoom.entries()) {
      if (rc === emptyCode) this.userRoom.delete(uid);
    }
    deleteActiveRoomState(emptyCode).catch(() => {});
  };

  public async restoreRoomsFromDb(): Promise<number> {
    const savedList = await loadAllActiveRoomStates();
    const maxAgeMs = 2 * 60 * 60 * 1000; // Prune stale rooms after >2h of sleep/inactivity
    const now = Date.now();
    let count = 0;
    for (const entry of savedList) {
      const st = entry.state;
      const ageMs = now - new Date(entry.updatedAt).getTime();
      if (!st || !st.roomCode || st.phase === 'match_end' || ageMs > maxAgeMs) {
        await deleteActiveRoomState(entry.roomCode);
        continue;
      }
      const room = GameRoom.restoreFromState(
        this.io,
        st,
        this.handleRoomEmpty,
        this.markRoomDirty
      );
      this.rooms.set(room.roomCode, room);
      for (const p of room.players.values()) {
        this.userRoom.set(p.userId, room.roomCode);
      }
      count++;
    }
    if (count > 0) {
      console.log(`[RoomManager] Restored ${count} active room(s) from database.`);
    }
    return count;
  }

  public async flushDirtyRooms() {
    for (const code of Array.from(this.dirtyRooms)) {
      this.dirtyRooms.delete(code);
      const room = this.rooms.get(code);
      if (!room || room.phase === 'match_end') {
        await deleteActiveRoomState(code);
      } else {
        await saveActiveRoomState(code, room.serializeState());
      }
    }
    // Also checkpoint active in-progress match rooms periodically
    for (const room of this.rooms.values()) {
      if (room.phase !== 'lobby' && room.phase !== 'match_end') {
        await saveActiveRoomState(room.roomCode, room.serializeState());
      }
    }
  }

  public async persistAllRooms() {
    for (const room of this.rooms.values()) {
      if (room.phase === 'match_end') {
        await deleteActiveRoomState(room.roomCode);
      } else {
        await saveActiveRoomState(room.roomCode, room.serializeState());
      }
    }
  }

  public stopAllRooms() {
    if (this.persistTimer) {
      clearInterval(this.persistTimer);
      this.persistTimer = null;
    }
    for (const room of this.rooms.values()) {
      room.dispose();
    }
  }

  public getMetrics() {
    let connectedPlayers = 0;
    let avgTickSum = 0;
    let activeTickingRooms = 0;
    let maxTickMs = 0;
    let lastTickMs = 0;

    for (const room of this.rooms.values()) {
      for (const p of room.players.values()) {
        if (p.connected) connectedPlayers++;
      }
      if (room.phase !== 'lobby' && room.phase !== 'match_end') {
        activeTickingRooms++;
        avgTickSum += room.avgTickDurationMs;
        if (room.maxTickDurationMs > maxTickMs) maxTickMs = room.maxTickDurationMs;
        lastTickMs = Math.max(lastTickMs, room.lastTickDurationMs);
      }
    }

    return {
      activeRooms: this.rooms.size,
      activeTickingRooms,
      connectedSockets: this.userSockets.size,
      connectedPlayersInRooms: connectedPlayers,
      tickStats: {
        avgMs: activeTickingRooms > 0 ? Number((avgTickSum / activeTickingRooms).toFixed(3)) : 0,
        maxMs: Number(maxTickMs.toFixed(3)),
        lastMs: Number(lastTickMs.toFixed(3)),
      },
    };
  }

  public getPresence(userId: string): { status: FriendEntry['status']; roomCode?: string } {
    const socketId = this.userSockets.get(userId);
    if (!socketId) return { status: 'offline' };
    const code = this.userRoom.get(userId);
    if (!code) return { status: 'online' };
    const room = this.rooms.get(code);
    if (!room) return { status: 'online' };
    return {
      status: room.phase === 'lobby' ? 'in_lobby' : 'in_match',
      roomCode: code,
    };
  }

  public registerSocket(userId: string, socket: Socket) {
    this.userSockets.set(userId, socket.id);

    const existingCode = this.userRoom.get(userId);
    if (existingCode) {
      const room = this.rooms.get(existingCode);
      if (room && room.players.has(userId)) {
        socket.emit('active_room_available', { roomCode: existingCode, phase: room.phase });
      }
    }
  }

  public handleSocketDisconnect(userId: string, socketId: string) {
    if (this.userSockets.get(userId) === socketId) {
      this.userSockets.delete(userId);
    }
    const code = this.userRoom.get(userId);
    if (code) {
      const room = this.rooms.get(code);
      if (room) {
        room.handleDisconnect(userId);
        if (room.phase === 'lobby') {
          this.userRoom.delete(userId);
        }
      } else {
        this.userRoom.delete(userId);
      }
    }
  }

  public async createRoom(
    socket: Socket,
    userId: string,
    settings: Partial<MatchSettings>
  ): Promise<{ ok: boolean; roomCode?: string; error?: string }> {
    this.leaveCurrentRoom(userId);

    const profile = await getUserProfile(userId);
    if (!profile) return { ok: false, error: 'Profile not found' };

    const code = this.generateRoomCode();
    const room = new GameRoom(
      this.io,
      code,
      userId,
      settings,
      this.handleRoomEmpty,
      this.markRoomDirty
    );

    this.rooms.set(code, room);
    const [inv, opId] = await Promise.all([
      getUserInventory(userId),
      getSelectedOperator(userId),
    ]);

    const joinRes = room.addOrReconnectPlayer(socket, {
      userId: profile.id,
      username: profile.username,
      rank: profile.rank,
      level: profile.level,
      operatorId: opId,
      equippedSkins: inv.equippedSkins,
    });

    if (!joinRes.ok) {
      room.dispose();
      this.rooms.delete(code);
      return { ok: false, error: joinRes.error };
    }

    this.userRoom.set(userId, code);
    await saveActiveRoomState(code, room.serializeState());
    return { ok: true, roomCode: code };
  }

  public async joinRoom(
    socket: Socket,
    userId: string,
    rawCode: string
  ): Promise<{ ok: boolean; roomCode?: string; error?: string }> {
    const code = rawCode.trim().toUpperCase();
    if (!code || code.length !== 6) {
      return { ok: false, error: 'Room code must be 6 characters.' };
    }

    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `No active match found for code "${code}".` };
    }

    const curCode = this.userRoom.get(userId);
    if (curCode && curCode !== code) {
      this.leaveCurrentRoom(userId);
    }

    const profile = await getUserProfile(userId);
    if (!profile) return { ok: false, error: 'Profile not found' };
    const [inv, opId] = await Promise.all([
      getUserInventory(userId),
      getSelectedOperator(userId),
    ]);

    const res = room.addOrReconnectPlayer(socket, {
      userId: profile.id,
      username: profile.username,
      rank: profile.rank,
      level: profile.level,
      operatorId: opId,
      equippedSkins: inv.equippedSkins,
    });

    if (!res.ok) return { ok: false, error: res.error };
    this.userRoom.set(userId, code);
    await saveActiveRoomState(code, room.serializeState());
    return { ok: true, roomCode: code };
  }

  public async findOrCreatePublicMatch(socket: Socket, userId: string, mode: GameMode) {
    for (const room of this.rooms.values()) {
      if (
        room.settings.mode === mode &&
        room.phase === 'lobby' &&
        room.players.size < 10
      ) {
        return this.joinRoom(socket, userId, room.roomCode);
      }
    }
    return this.createRoom(socket, userId, {
      mode,
      mapId: 'neon_city',
      roundsToWin: mode === 'competitive' ? 13 : 7,
      buyTimeSec: 20,
      roundTimeSec: 100,
    });
  }

  public leaveCurrentRoom(userId: string) {
    const code = this.userRoom.get(userId);
    if (!code) return;
    this.userRoom.delete(userId);
    const room = this.rooms.get(code);
    if (room) {
      room.leaveRoom(userId);
    }
  }

  public getRoomForUser(userId: string): GameRoom | null {
    const code = this.userRoom.get(userId);
    if (!code) return null;
    return this.rooms.get(code) || null;
  }

  public async sendLobbyInvite(fromUserId: string, toUserId: string): Promise<{ ok: boolean; error?: string }> {
    const code = this.userRoom.get(fromUserId);
    if (!code) return { ok: false, error: 'You are not in a lobby' };
    const targetSocketId = this.userSockets.get(toUserId);
    if (!targetSocketId) return { ok: false, error: 'Friend is offline' };
    const sender = await getUserProfile(fromUserId);
    this.io.to(targetSocketId).emit('lobby_invite', {
      roomCode: code,
      fromUserId,
      fromUsername: sender?.username || 'Player',
    });
    return { ok: true };
  }
}
