import { GameRoom } from './gameRoom.js';
import { deleteActiveRoomState, getSelectedOperator, getUserInventory, getUserProfile, loadAllActiveRoomStates, saveActiveRoomState, } from './db.js';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export class RoomManager {
    io;
    rooms = new Map(); // roomCode -> GameRoom
    userRoom = new Map(); // userId -> roomCode
    userSockets = new Map(); // userId -> socketId
    dirtyRooms = new Set();
    persistTimer = null;
    constructor(io) {
        this.io = io;
        this.persistTimer = setInterval(() => {
            this.flushDirtyRooms().catch(() => { });
        }, 5000);
    }
    generateRoomCode() {
        for (let attempt = 0; attempt < 100; attempt++) {
            let code = '';
            for (let i = 0; i < 6; i++) {
                code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
            }
            if (!this.rooms.has(code))
                return code;
        }
        return Math.random().toString(36).slice(2, 8).toUpperCase();
    }
    markRoomDirty = (roomCode) => {
        this.dirtyRooms.add(roomCode);
    };
    handleRoomEmpty = (emptyCode) => {
        const room = this.rooms.get(emptyCode);
        room?.dispose();
        this.rooms.delete(emptyCode);
        this.dirtyRooms.delete(emptyCode);
        for (const [uid, rc] of this.userRoom.entries()) {
            if (rc === emptyCode)
                this.userRoom.delete(uid);
        }
        deleteActiveRoomState(emptyCode).catch(() => { });
    };
    async restoreRoomsFromDb() {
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
            const room = GameRoom.restoreFromState(this.io, st, this.handleRoomEmpty, this.markRoomDirty);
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
    async flushDirtyRooms() {
        for (const code of Array.from(this.dirtyRooms)) {
            this.dirtyRooms.delete(code);
            const room = this.rooms.get(code);
            if (!room || room.phase === 'match_end') {
                await deleteActiveRoomState(code);
            }
            else {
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
    async persistAllRooms() {
        for (const room of this.rooms.values()) {
            if (room.phase === 'match_end') {
                await deleteActiveRoomState(room.roomCode);
            }
            else {
                await saveActiveRoomState(room.roomCode, room.serializeState());
            }
        }
    }
    stopAllRooms() {
        if (this.persistTimer) {
            clearInterval(this.persistTimer);
            this.persistTimer = null;
        }
        for (const room of this.rooms.values()) {
            room.dispose();
        }
    }
    getMetrics() {
        let connectedPlayers = 0;
        let avgTickSum = 0;
        let activeTickingRooms = 0;
        let maxTickMs = 0;
        let lastTickMs = 0;
        for (const room of this.rooms.values()) {
            for (const p of room.players.values()) {
                if (p.connected)
                    connectedPlayers++;
            }
            if (room.phase !== 'lobby' && room.phase !== 'match_end') {
                activeTickingRooms++;
                avgTickSum += room.avgTickDurationMs;
                if (room.maxTickDurationMs > maxTickMs)
                    maxTickMs = room.maxTickDurationMs;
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
    getPresence(userId) {
        const socketId = this.userSockets.get(userId);
        if (!socketId)
            return { status: 'offline' };
        const code = this.userRoom.get(userId);
        if (!code)
            return { status: 'online' };
        const room = this.rooms.get(code);
        if (!room)
            return { status: 'online' };
        return {
            status: room.phase === 'lobby' ? 'in_lobby' : 'in_match',
            roomCode: code,
        };
    }
    registerSocket(userId, socket) {
        this.userSockets.set(userId, socket.id);
        const existingCode = this.userRoom.get(userId);
        if (existingCode) {
            const room = this.rooms.get(existingCode);
            if (room && room.players.has(userId)) {
                socket.emit('active_room_available', { roomCode: existingCode, phase: room.phase });
            }
        }
    }
    handleSocketDisconnect(userId, socketId) {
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
            }
            else {
                this.userRoom.delete(userId);
            }
        }
    }
    async createRoom(socket, userId, settings) {
        this.leaveCurrentRoom(userId);
        const profile = await getUserProfile(userId);
        if (!profile)
            return { ok: false, error: 'Profile not found' };
        const code = this.generateRoomCode();
        const room = new GameRoom(this.io, code, userId, settings, this.handleRoomEmpty, this.markRoomDirty);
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
    async joinRoom(socket, userId, rawCode) {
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
        if (!profile)
            return { ok: false, error: 'Profile not found' };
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
        if (!res.ok)
            return { ok: false, error: res.error };
        this.userRoom.set(userId, code);
        await saveActiveRoomState(code, room.serializeState());
        return { ok: true, roomCode: code };
    }
    async findOrCreatePublicMatch(socket, userId, mode) {
        for (const room of this.rooms.values()) {
            if (room.settings.mode === mode &&
                room.phase === 'lobby' &&
                room.players.size < 10) {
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
    leaveCurrentRoom(userId) {
        const code = this.userRoom.get(userId);
        if (!code)
            return;
        this.userRoom.delete(userId);
        const room = this.rooms.get(code);
        if (room) {
            room.leaveRoom(userId);
        }
    }
    getRoomForUser(userId) {
        const code = this.userRoom.get(userId);
        if (!code)
            return null;
        return this.rooms.get(code) || null;
    }
    async sendLobbyInvite(fromUserId, toUserId) {
        const code = this.userRoom.get(fromUserId);
        if (!code)
            return { ok: false, error: 'You are not in a lobby' };
        const targetSocketId = this.userSockets.get(toUserId);
        if (!targetSocketId)
            return { ok: false, error: 'Friend is offline' };
        const sender = await getUserProfile(fromUserId);
        this.io.to(targetSocketId).emit('lobby_invite', {
            roomCode: code,
            fromUserId,
            fromUsername: sender?.username || 'Player',
        });
        return { ok: true };
    }
}
