import crypto from 'node:crypto';
import { EYE_HEIGHT_CROUCH, EYE_HEIGHT_STAND, MAPS, OPERATOR_MAP, SKIN_MAP, WEAPONS, clamp, dist2D, dist3, raycastPlayerHitbox, raycastWorld, stepPlayerMovement, } from '@gang-bang/shared';
import { recordMatchResult } from './db.js';
export class GameRoom {
    io;
    onRoomEmpty;
    onStateDirty;
    roomId;
    roomCode;
    hostId;
    phase = 'lobby';
    settings;
    players = new Map();
    mapVotes = new Map();
    roundNumber = 0;
    attackerScore = 0;
    defenderScore = 0;
    phaseEndsAt = 0;
    roundWinner = null;
    roundEndReason = null;
    matchWinner = null;
    attackerLossStreak = 0;
    defenderLossStreak = 0;
    bomb = {
        carrierId: null,
        planted: false,
        site: null,
        pos: null,
        plantedAt: 0,
        detonateAt: 0,
        defusingBy: null,
        defuseProgress: 0,
        halfDefused: false,
    };
    droppedItems = [];
    activeAbilities = [];
    pings = [];
    tickCount = 0;
    lastTickAt = Date.now();
    tickTimer = null;
    emptySince = null;
    lastMollyTickAt = 0;
    sideSwitched = false;
    matchPersisted = false;
    emptyCleanupTimer = null;
    lastTickDurationMs = 0;
    avgTickDurationMs = 0;
    maxTickDurationMs = 0;
    constructor(io, roomCode, hostUserId, settings, onRoomEmpty, onStateDirty) {
        this.io = io;
        this.onRoomEmpty = onRoomEmpty;
        this.onStateDirty = onStateDirty;
        this.roomId = `rm_${crypto.randomUUID().slice(0, 10)}`;
        this.roomCode = roomCode;
        this.hostId = hostUserId;
        this.settings = {
            mode: settings.mode || 'custom',
            mapId: settings.mapId || 'neon_city',
            roundsToWin: settings.roundsToWin ?? 13,
            buyTimeSec: settings.buyTimeSec ?? 20,
            roundTimeSec: settings.roundTimeSec ?? 100,
            bombTimeSec: settings.bombTimeSec ?? 45,
            overtimeEnabled: settings.overtimeEnabled ?? true,
            friendlyFire: settings.friendlyFire ?? false,
            allowCheats: false,
        };
    }
    getRoomInfo() {
        const lobbyPlayers = Array.from(this.players.values()).map((p) => ({
            userId: p.userId,
            username: p.username,
            team: p.team,
            ready: p.ready,
            isHost: p.isHost,
            connected: p.connected,
            operatorId: p.operatorId,
            ping: p.ping,
            rank: p.rank,
            level: p.level,
            equippedSkins: p.equippedSkins,
        }));
        const votesObj = {};
        for (const [mapId, voters] of this.mapVotes.entries()) {
            votesObj[mapId] = Array.from(voters);
        }
        return {
            roomId: this.roomId,
            roomCode: this.roomCode,
            hostId: this.hostId,
            phase: this.phase,
            settings: this.settings,
            players: lobbyPlayers,
            mapVotes: votesObj,
            maxPlayers: 10,
        };
    }
    getTeamCounts() {
        let attackers = 0;
        let defenders = 0;
        for (const p of this.players.values()) {
            if (p.team === 'attackers')
                attackers++;
            else
                defenders++;
        }
        return { attackers, defenders };
    }
    addOrReconnectPlayer(socket, user) {
        this.emptySince = null;
        if (this.emptyCleanupTimer) {
            clearTimeout(this.emptyCleanupTimer);
            this.emptyCleanupTimer = null;
        }
        const existing = this.players.get(user.userId);
        if (existing) {
            existing.socketId = socket.id;
            existing.connected = true;
            existing.equippedSkins = user.equippedSkins;
            socket.join(this.roomCode);
            this.broadcastRoomInfo();
            if (this.phase !== 'lobby') {
                socket.emit('match_started', { settings: this.settings });
                socket.emit('match_snapshot', this.buildSnapshot());
            }
            this.emitSystemChat(`${user.username} reconnected.`);
            this.onStateDirty?.(this.roomCode);
            return { ok: true, reconnected: true };
        }
        if (this.players.size >= 10) {
            return { ok: false, error: 'Room is full (10/10 players).' };
        }
        if (this.phase !== 'lobby' && this.phase !== 'operator_select') {
            return { ok: false, error: 'Match already in progress.' };
        }
        const counts = this.getTeamCounts();
        let team;
        if (counts.attackers <= counts.defenders && counts.attackers < 5) {
            team = 'attackers';
        }
        else if (counts.defenders < 5) {
            team = 'defenders';
        }
        else if (counts.attackers < 5) {
            team = 'attackers';
        }
        else {
            return { ok: false, error: 'Both teams are full (5v5 max).' };
        }
        const isHost = this.players.size === 0 || user.userId === this.hostId;
        if (isHost)
            this.hostId = user.userId;
        const player = {
            userId: user.userId,
            username: user.username,
            team,
            operatorId: OPERATOR_MAP[user.operatorId] ? user.operatorId : 'vortex',
            alive: true,
            hp: 100,
            maxHp: 100,
            shieldHp: 0,
            armor: 0,
            pos: { x: 0, y: 0, z: 0 },
            vel: { x: 0, y: 0, z: 0 },
            yaw: 0,
            pitch: 0,
            crouching: false,
            walking: false,
            grounded: true,
            activeSlot: 'secondary',
            primaryWeapon: null,
            secondaryWeapon: 'classic',
            meleeWeapon: 'knife',
            ammo: {
                classic: { mag: WEAPONS.classic.magSize, reserve: WEAPONS.classic.reserveAmmo },
            },
            reloadingUntil: 0,
            credits: 800,
            kills: 0,
            deaths: 0,
            assists: 0,
            mvps: 0,
            damageDealt: 0,
            headshots: 0,
            streak: 0,
            bounty: 0,
            hasBomb: false,
            plantingProgress: 0,
            defusingProgress: 0,
            flashUntil: 0,
            flashIntensity: 0,
            revealedUntil: 0,
            abilityCharges: {},
            abilityCooldowns: {},
            equippedSkins: user.equippedSkins,
            ping: 15,
            connected: true,
            lastActionSeq: 0,
            socketId: socket.id,
            ready: isHost,
            isHost,
            rank: user.rank,
            level: user.level,
            lastShotAt: 0,
            lastInputSeq: 0,
            inputCountWindow: 0,
            inputWindowStart: Date.now(),
            weaponKills: {},
            roundDamage: 0,
            roundKills: 0,
            damageContributors: {},
            pendingInput: null,
            isPlanting: false,
            isDefusing: false,
            lastMeleeAt: 0,
        };
        this.players.set(user.userId, player);
        socket.join(this.roomCode);
        this.broadcastRoomInfo();
        this.emitSystemChat(`${user.username} joined the lobby.`);
        this.onStateDirty?.(this.roomCode);
        return { ok: true, reconnected: false };
    }
    handleDisconnect(userId) {
        const p = this.players.get(userId);
        if (!p)
            return;
        p.connected = false;
        p.socketId = null;
        if (this.phase === 'lobby') {
            // In lobby, remove disconnected player immediately so slot frees up
            this.players.delete(userId);
            this.emitSystemChat(`${p.username} left the lobby.`);
        }
        else {
            this.emitSystemChat(`${p.username} disconnected (slot held for reconnect).`);
        }
        // Host migration if needed
        if (this.hostId === userId) {
            const nextHost = Array.from(this.players.values()).find((pl) => pl.connected);
            if (nextHost) {
                if (p)
                    p.isHost = false;
                nextHost.isHost = true;
                this.hostId = nextHost.userId;
                this.emitSystemChat(`${nextHost.username} is now the lobby host.`);
            }
        }
        const anyConnected = Array.from(this.players.values()).some((pl) => pl.connected);
        if (!anyConnected) {
            this.scheduleEmptyCleanup(25000);
        }
        this.broadcastRoomInfo();
        this.onStateDirty?.(this.roomCode);
    }
    scheduleEmptyCleanup(graceMs) {
        if (this.emptyCleanupTimer)
            clearTimeout(this.emptyCleanupTimer);
        this.emptySince = Date.now();
        this.emptyCleanupTimer = setTimeout(() => {
            if (this.emptySince && Date.now() - this.emptySince >= graceMs - 500) {
                this.stopLoop();
                this.onRoomEmpty(this.roomCode);
            }
        }, graceMs);
    }
    leaveRoom(userId) {
        const p = this.players.get(userId);
        if (!p)
            return;
        const sock = p.socketId ? this.io.sockets.sockets.get(p.socketId) : null;
        if (sock)
            sock.leave(this.roomCode);
        if (this.bomb.carrierId === userId) {
            this.dropBombAt(p.pos);
        }
        this.players.delete(userId);
        this.emitSystemChat(`${p.username} left the room.`);
        if (this.hostId === userId) {
            const nextHost = Array.from(this.players.values()).find((pl) => pl.connected) || Array.from(this.players.values())[0];
            if (nextHost) {
                nextHost.isHost = true;
                this.hostId = nextHost.userId;
                this.emitSystemChat(`${nextHost.username} is now the host.`);
            }
        }
        if (this.players.size === 0) {
            this.stopLoop();
            this.onRoomEmpty(this.roomCode);
            return;
        }
        this.broadcastRoomInfo();
    }
    switchTeam(userId, targetTeam) {
        if (this.phase !== 'lobby')
            return { ok: false, error: 'Cannot switch teams mid-match' };
        const p = this.players.get(userId);
        if (!p)
            return { ok: false, error: 'Not in room' };
        if (p.team === targetTeam)
            return { ok: true };
        const counts = this.getTeamCounts();
        if (targetTeam === 'attackers' && counts.attackers >= 5) {
            return { ok: false, error: 'Attackers team is full (5/5)' };
        }
        if (targetTeam === 'defenders' && counts.defenders >= 5) {
            return { ok: false, error: 'Defenders team is full (5/5)' };
        }
        p.team = targetTeam;
        this.broadcastRoomInfo();
        return { ok: true };
    }
    toggleReady(userId) {
        const p = this.players.get(userId);
        if (!p)
            return;
        p.ready = !p.ready;
        this.broadcastRoomInfo();
    }
    selectOperator(userId, operatorId) {
        const p = this.players.get(userId);
        if (!p || !OPERATOR_MAP[operatorId])
            return;
        p.operatorId = operatorId;
        this.initPlayerAbilities(p);
        this.broadcastRoomInfo();
    }
    updateSettings(userId, patch) {
        if (userId !== this.hostId)
            return { ok: false, error: 'Only host can change settings' };
        if (this.phase !== 'lobby')
            return { ok: false, error: 'Cannot change settings after start' };
        if (patch.mapId && MAPS[patch.mapId])
            this.settings.mapId = patch.mapId;
        if (patch.mode)
            this.settings.mode = patch.mode;
        if (typeof patch.roundsToWin === 'number')
            this.settings.roundsToWin = clamp(Math.round(patch.roundsToWin), 1, 13);
        if (typeof patch.buyTimeSec === 'number')
            this.settings.buyTimeSec = clamp(Math.round(patch.buyTimeSec), 5, 45);
        if (typeof patch.roundTimeSec === 'number')
            this.settings.roundTimeSec = clamp(Math.round(patch.roundTimeSec), 30, 180);
        if (typeof patch.bombTimeSec === 'number')
            this.settings.bombTimeSec = clamp(Math.round(patch.bombTimeSec), 20, 60);
        if (typeof patch.overtimeEnabled === 'boolean')
            this.settings.overtimeEnabled = patch.overtimeEnabled;
        if (typeof patch.friendlyFire === 'boolean')
            this.settings.friendlyFire = patch.friendlyFire;
        this.broadcastRoomInfo();
        return { ok: true };
    }
    voteMap(userId, mapId) {
        if (this.phase !== 'lobby' || !MAPS[mapId])
            return;
        for (const voters of this.mapVotes.values())
            voters.delete(userId);
        if (!this.mapVotes.has(mapId))
            this.mapVotes.set(mapId, new Set());
        this.mapVotes.get(mapId).add(userId);
        // Highest vote sets active map in custom lobby
        let bestMap = this.settings.mapId;
        let bestCount = -1;
        for (const [mId, voters] of this.mapVotes.entries()) {
            if (voters.size > bestCount) {
                bestCount = voters.size;
                bestMap = mId;
            }
        }
        this.settings.mapId = bestMap;
        this.broadcastRoomInfo();
    }
    kickPlayer(hostUserId, targetUserId) {
        if (hostUserId !== this.hostId)
            return { ok: false, error: 'Only host can kick players' };
        if (targetUserId === hostUserId)
            return { ok: false, error: 'Cannot kick yourself' };
        const target = this.players.get(targetUserId);
        if (!target)
            return { ok: false, error: 'Player not found' };
        if (target.socketId) {
            const sock = this.io.sockets.sockets.get(target.socketId);
            sock?.emit('kicked_from_room', { reason: 'Removed by lobby host.' });
            sock?.leave(this.roomCode);
        }
        this.players.delete(targetUserId);
        this.emitSystemChat(`${target.username} was kicked by host.`);
        this.broadcastRoomInfo();
        return { ok: true };
    }
    transferHost(hostUserId, targetUserId) {
        if (hostUserId !== this.hostId)
            return { ok: false, error: 'Only host can transfer host' };
        const currentHost = this.players.get(hostUserId);
        const nextHost = this.players.get(targetUserId);
        if (!nextHost)
            return { ok: false, error: 'Target player not found' };
        if (currentHost)
            currentHost.isHost = false;
        nextHost.isHost = true;
        this.hostId = targetUserId;
        this.emitSystemChat(`${nextHost.username} is now the lobby host.`);
        this.broadcastRoomInfo();
        return { ok: true };
    }
    startMatch(userId) {
        if (userId !== this.hostId)
            return { ok: false, error: 'Only the host can start the match' };
        if (this.phase !== 'lobby')
            return { ok: false, error: 'Match already started' };
        if (this.players.size < 1)
            return { ok: false, error: 'Need at least 1 player' };
        this.roundNumber = 0;
        this.attackerScore = 0;
        this.defenderScore = 0;
        this.sideSwitched = false;
        this.matchPersisted = false;
        this.matchWinner = null;
        for (const p of this.players.values()) {
            p.kills = 0;
            p.deaths = 0;
            p.assists = 0;
            p.mvps = 0;
            p.damageDealt = 0;
            p.headshots = 0;
            p.streak = 0;
            p.bounty = 0;
            p.credits = 800;
            p.primaryWeapon = null;
            p.secondaryWeapon = 'classic';
            p.armor = 0;
            p.weaponKills = {};
            this.initPlayerAbilities(p);
        }
        this.phase = 'operator_select';
        this.phaseEndsAt = Date.now() + 8000;
        this.io.to(this.roomCode).emit('match_started', { settings: this.settings });
        this.broadcastRoomInfo();
        this.startLoop();
        return { ok: true };
    }
    initPlayerAbilities(p) {
        const op = OPERATOR_MAP[p.operatorId] || OPERATOR_MAP.vortex;
        p.abilityCharges = {};
        p.abilityCooldowns = {};
        for (const ab of op.abilities) {
            p.abilityCharges[ab.id] = 1; // 1 free signature charge each round
            p.abilityCooldowns[ab.id] = 0;
        }
    }
    beginRound() {
        this.roundNumber++;
        const halfRound = Math.max(1, this.settings.roundsToWin - 1);
        if (!this.sideSwitched && this.settings.roundsToWin > 1 && this.roundNumber === halfRound + 1) {
            this.sideSwitched = true;
            const oldAtk = this.attackerScore;
            this.attackerScore = this.defenderScore;
            this.defenderScore = oldAtk;
            for (const p of this.players.values()) {
                p.team = p.team === 'attackers' ? 'defenders' : 'attackers';
                p.credits = 800;
                p.primaryWeapon = null;
                p.secondaryWeapon = 'classic';
                p.armor = 0;
            }
            this.emitSystemChat('SIDE SWITCH! Attackers and Defenders have swapped sides.');
        }
        const map = MAPS[this.settings.mapId];
        this.droppedItems = [];
        this.activeAbilities = [];
        this.pings = [];
        this.roundWinner = null;
        this.roundEndReason = null;
        this.bomb = {
            carrierId: null,
            planted: false,
            site: null,
            pos: null,
            plantedAt: 0,
            detonateAt: 0,
            defusingBy: null,
            defuseProgress: 0,
            halfDefused: false,
        };
        let atkIdx = 0;
        let defIdx = 0;
        let bombAssigned = false;
        for (const p of this.players.values()) {
            const spawns = p.team === 'attackers' ? map.attackerSpawns : map.defenderSpawns;
            const idx = p.team === 'attackers' ? atkIdx++ : defIdx++;
            const sp = spawns[idx % spawns.length];
            p.pos = { x: sp.x, y: sp.y, z: sp.z };
            p.vel = { x: 0, y: 0, z: 0 };
            p.yaw = p.team === 'attackers' ? 0 : Math.PI;
            p.pitch = 0;
            p.alive = true;
            p.hp = 100;
            p.maxHp = 100;
            p.shieldHp = 0;
            p.crouching = false;
            p.walking = false;
            p.grounded = true;
            p.reloadingUntil = 0;
            p.flashUntil = 0;
            p.flashIntensity = 0;
            p.revealedUntil = 0;
            p.plantingProgress = 0;
            p.defusingProgress = 0;
            p.isPlanting = false;
            p.isDefusing = false;
            p.roundDamage = 0;
            p.roundKills = 0;
            p.damageContributors = {};
            p.hasBomb = false;
            if (!p.secondaryWeapon)
                p.secondaryWeapon = 'classic';
            p.activeSlot = p.primaryWeapon ? 'primary' : 'secondary';
            p.ammo = {};
            if (p.primaryWeapon && WEAPONS[p.primaryWeapon]) {
                const w = WEAPONS[p.primaryWeapon];
                p.ammo[w.id] = { mag: w.magSize, reserve: w.reserveAmmo };
            }
            if (p.secondaryWeapon && WEAPONS[p.secondaryWeapon]) {
                const w = WEAPONS[p.secondaryWeapon];
                p.ammo[w.id] = { mag: w.magSize, reserve: w.reserveAmmo };
            }
            const op = OPERATOR_MAP[p.operatorId] || OPERATOR_MAP.vortex;
            for (const ab of op.abilities) {
                if ((p.abilityCharges[ab.id] || 0) < 1) {
                    p.abilityCharges[ab.id] = 1;
                }
                p.abilityCooldowns[ab.id] = 0;
            }
            if (p.team === 'attackers' && !bombAssigned && p.connected) {
                p.hasBomb = true;
                this.bomb.carrierId = p.userId;
                bombAssigned = true;
            }
        }
        if (!bombAssigned) {
            const anyAtk = Array.from(this.players.values()).find((p) => p.team === 'attackers');
            if (anyAtk) {
                anyAtk.hasBomb = true;
                this.bomb.carrierId = anyAtk.userId;
            }
        }
        this.phase = 'buy';
        this.phaseEndsAt = Date.now() + this.settings.buyTimeSec * 1000;
        this.io.to(this.roomCode).emit('round_started', {
            roundNumber: this.roundNumber,
            phase: this.phase,
        });
    }
    getColliders() {
        const map = MAPS[this.settings.mapId];
        const list = [...map.geometry];
        if (this.phase === 'buy') {
            list.push(...map.buyBarriers);
        }
        for (const ab of this.activeAbilities) {
            if (ab.type === 'barrier' && ab.collider) {
                list.push(ab.collider);
            }
        }
        return list;
    }
    startLoop() {
        if (this.tickTimer)
            return;
        this.lastTickAt = Date.now();
        this.tickTimer = setInterval(() => this.tick(), 33);
    }
    stopLoop() {
        if (this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
    }
    tick() {
        const tickStart = performance.now();
        const now = Date.now();
        const dt = clamp((now - this.lastTickAt) / 1000, 0.005, 0.08);
        this.lastTickAt = now;
        this.tickCount++;
        // If zero players are connected (e.g., waiting for reconnect after server restart), pause phase timers
        const anyConnected = Array.from(this.players.values()).some((pl) => pl.connected);
        if (!anyConnected) {
            this.phaseEndsAt += Math.round(dt * 1000);
            if (this.bomb.planted && this.bomb.detonateAt > 0) {
                this.bomb.detonateAt += Math.round(dt * 1000);
            }
            return;
        }
        // Phase state machine
        if (this.phase === 'operator_select') {
            if (now >= this.phaseEndsAt) {
                this.beginRound();
            }
        }
        else if (this.phase === 'buy') {
            if (now >= this.phaseEndsAt) {
                this.phase = 'combat';
                this.phaseEndsAt = now + this.settings.roundTimeSec * 1000;
                this.io.to(this.roomCode).emit('phase_changed', { phase: 'combat' });
            }
        }
        else if (this.phase === 'combat') {
            if (now >= this.phaseEndsAt) {
                this.endRound('defenders', 'Round time expired');
            }
        }
        else if (this.phase === 'bomb_planted') {
            if (now >= this.bomb.detonateAt) {
                this.detonateBomb();
            }
        }
        else if (this.phase === 'round_end') {
            if (now >= this.phaseEndsAt) {
                if (this.checkMatchComplete()) {
                    this.finishMatch();
                }
                else {
                    this.beginRound();
                }
            }
        }
        // Expire abilities & tactical pings
        this.activeAbilities = this.activeAbilities.filter((ab) => ab.expiresAt > now);
        this.pings = this.pings.filter((pg) => pg.expiresAt > now);
        const colliders = this.getColliders();
        const map = MAPS[this.settings.mapId];
        // Step each player's queued movement
        for (const p of this.players.values()) {
            if (!p.alive)
                continue;
            if (p.reloadingUntil > 0 && now >= p.reloadingUntil) {
                this.finishReload(p);
            }
            if (p.pendingInput) {
                const inp = p.pendingInput;
                p.pendingInput = null;
                p.yaw = inp.yaw;
                p.pitch = clamp(inp.pitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
                p.crouching = inp.crouch;
                p.walking = inp.walk;
                p.lastActionSeq = inp.seq;
                // Planting / defusing slows or locks movement
                if (p.isPlanting || p.isDefusing) {
                    inp.forward = 0;
                    inp.strafe = 0;
                    inp.jump = false;
                }
                const wId = this.getActiveWeaponId(p);
                const wDef = WEAPONS[wId] || WEAPONS.classic;
                const stepped = stepPlayerMovement(p.pos, p.vel, inp, colliders, wDef.moveSpeedMultiplier);
                p.pos = stepped.pos;
                p.vel = stepped.vel;
                p.grounded = stepped.grounded;
                // Clamp within map bounds
                p.pos.x = clamp(p.pos.x, map.bounds.minX + 0.5, map.bounds.maxX - 0.5);
                p.pos.z = clamp(p.pos.z, map.bounds.minZ + 0.5, map.bounds.maxZ - 0.5);
            }
            // Auto pickup bomb or primary weapon if slot empty
            for (let i = this.droppedItems.length - 1; i >= 0; i--) {
                const item = this.droppedItems[i];
                if (dist2D(p.pos, item.pos) < 1.65) {
                    if (item.kind === 'bomb' && p.team === 'attackers' && !this.bomb.planted) {
                        p.hasBomb = true;
                        this.bomb.carrierId = p.userId;
                        this.droppedItems.splice(i, 1);
                        this.io.to(this.roomCode).emit('bomb_event', { type: 'picked_up', playerId: p.userId });
                    }
                    else if (item.kind === 'weapon' && item.weaponId && !p.primaryWeapon && WEAPONS[item.weaponId]?.slot === 'primary') {
                        p.primaryWeapon = item.weaponId;
                        p.ammo[item.weaponId] = {
                            mag: item.mag ?? WEAPONS[item.weaponId].magSize,
                            reserve: item.reserve ?? WEAPONS[item.weaponId].reserveAmmo,
                        };
                        p.activeSlot = 'primary';
                        this.droppedItems.splice(i, 1);
                    }
                }
            }
            // Bomb plant progression
            if (p.isPlanting && p.alive && p.hasBomb && this.phase === 'combat' && !this.bomb.planted) {
                const site = map.bombSites.find((s) => dist2D(p.pos, s.center) <= s.radius);
                if (!site) {
                    p.isPlanting = false;
                    p.plantingProgress = 0;
                }
                else {
                    p.plantingProgress += dt / 3.5;
                    if (p.plantingProgress >= 1) {
                        this.completeBombPlant(p, site.id);
                    }
                }
            }
            else if (!p.isPlanting) {
                p.plantingProgress = 0;
            }
            // Bomb defuse progression
            if (p.isDefusing && p.alive && p.team === 'defenders' && this.phase === 'bomb_planted' && this.bomb.pos) {
                if (dist2D(p.pos, this.bomb.pos) > 2.6) {
                    p.isDefusing = false;
                    p.defusingProgress = 0;
                    if (this.bomb.defusingBy === p.userId)
                        this.bomb.defusingBy = null;
                }
                else {
                    this.bomb.defusingBy = p.userId;
                    this.bomb.defuseProgress += dt / 7.0;
                    if (!this.bomb.halfDefused && this.bomb.defuseProgress >= 0.5) {
                        this.bomb.halfDefused = true;
                    }
                    p.defusingProgress = this.bomb.defuseProgress;
                    if (this.bomb.defuseProgress >= 1) {
                        this.endRound('defenders', `Bomb defused by ${p.username}`);
                    }
                }
            }
            else if (this.bomb.defusingBy === p.userId && !p.isDefusing) {
                this.bomb.defusingBy = null;
                this.bomb.defuseProgress = this.bomb.halfDefused ? 0.5 : 0;
                p.defusingProgress = 0;
            }
        }
        // Periodic molly / heal / sensor ticks every 350ms
        if (now - this.lastMollyTickAt >= 350) {
            this.lastMollyTickAt = now;
            for (const ab of this.activeAbilities) {
                if (ab.type === 'molly') {
                    for (const p of this.players.values()) {
                        if (!p.alive)
                            continue;
                        if (!this.settings.friendlyFire && p.team === ab.team && p.userId !== ab.ownerId)
                            continue;
                        if (dist2D(p.pos, ab.pos) <= ab.radius) {
                            this.applyDamage(ab.ownerId, p, 11, 'ability_molly', false, false);
                        }
                    }
                }
                else if (ab.type === 'heal') {
                    for (const p of this.players.values()) {
                        if (!p.alive || p.team !== ab.team)
                            continue;
                        if (dist2D(p.pos, ab.pos) <= ab.radius) {
                            p.hp = Math.min(p.maxHp, p.hp + 5);
                        }
                    }
                }
                else if (ab.type === 'sensor') {
                    for (const p of this.players.values()) {
                        if (!p.alive || p.team === ab.team)
                            continue;
                        if (dist2D(p.pos, ab.pos) <= ab.radius) {
                            p.revealedUntil = Math.max(p.revealedUntil, now + 2200);
                        }
                    }
                }
            }
        }
        // Check elimination win condition (only in multiplayer rounds when opposing side exists)
        if (this.phase === 'combat' || this.phase === 'bomb_planted') {
            const atkTotal = Array.from(this.players.values()).filter((p) => p.team === 'attackers').length;
            const defTotal = Array.from(this.players.values()).filter((p) => p.team === 'defenders').length;
            if (atkTotal > 0 && defTotal > 0) {
                const atkAlive = Array.from(this.players.values()).filter((p) => p.team === 'attackers' && p.alive).length;
                const defAlive = Array.from(this.players.values()).filter((p) => p.team === 'defenders' && p.alive).length;
                if (defAlive === 0) {
                    this.endRound('attackers', 'Defenders eliminated');
                }
                else if (atkAlive === 0 && !this.bomb.planted) {
                    this.endRound('defenders', 'Attackers eliminated');
                }
            }
        }
        // Broadcast authoritative snapshot at 30 Hz
        this.io.to(this.roomCode).emit('match_snapshot', this.buildSnapshot());
        const elapsed = performance.now() - tickStart;
        this.lastTickDurationMs = elapsed;
        this.avgTickDurationMs = this.avgTickDurationMs === 0 ? elapsed : this.avgTickDurationMs * 0.95 + elapsed * 0.05;
        if (elapsed > this.maxTickDurationMs)
            this.maxTickDurationMs = elapsed;
    }
    handlePlayerInput(userId, inp) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        // Rate limit anti-cheat (>90 packets/sec rejected)
        const now = Date.now();
        if (now - p.inputWindowStart > 1000) {
            p.inputWindowStart = now;
            p.inputCountWindow = 0;
        }
        p.inputCountWindow++;
        if (p.inputCountWindow > 95)
            return;
        if (inp.seq <= p.lastInputSeq)
            return;
        p.lastInputSeq = inp.seq;
        p.pendingInput = inp;
    }
    handleShoot(userId, payload) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        if (this.phase !== 'combat' && this.phase !== 'bomb_planted' && this.phase !== 'buy')
            return;
        const now = Date.now();
        const weaponId = this.getActiveWeaponId(p);
        const wDef = WEAPONS[weaponId];
        if (!wDef)
            return;
        // In buy phase, block shooting across barriers (still allow knife swing)
        if (this.phase === 'buy' && wDef.slot !== 'melee')
            return;
        const minIntervalMs = (60000 / wDef.rpm) * 0.88;
        if (now - p.lastShotAt < minIntervalMs)
            return;
        if (p.reloadingUntil > now)
            return;
        if (wDef.slot !== 'melee') {
            const ammoState = p.ammo[weaponId];
            if (!ammoState || ammoState.mag <= 0)
                return;
            ammoState.mag--;
        }
        p.lastShotAt = now;
        p.yaw = payload.yaw;
        p.pitch = clamp(payload.pitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
        const eyeY = p.pos.y + (p.crouching ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND);
        const origin = { x: p.pos.x, y: eyeY, z: p.pos.z };
        const speed = Math.hypot(p.vel.x, p.vel.z);
        const movePenalty = speed > 1.2 ? wDef.moveSpread * Math.min(1.5, speed / 6.0) : 0;
        const airPenalty = !p.grounded ? 0.065 : 0;
        const adsMult = payload.ads ? wDef.adsSpreadMultiplier : 1.0;
        const totalSpread = (wDef.baseSpread + movePenalty + airPenalty) * adsMult;
        const pellets = wDef.pellets || 1;
        const colliders = this.getColliders();
        const tracers = [];
        for (let i = 0; i < pellets; i++) {
            const spreadYaw = (Math.random() - 0.5) * 2 * totalSpread;
            const spreadPitch = (Math.random() - 0.5) * 2 * totalSpread;
            const yaw = p.yaw + spreadYaw;
            const pitch = clamp(p.pitch + spreadPitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
            const cosP = Math.cos(pitch);
            const dir = {
                x: -Math.sin(yaw) * cosP,
                y: Math.sin(pitch),
                z: -Math.cos(yaw) * cosP,
            };
            const worldHit = raycastWorld(origin, dir, wDef.range, colliders);
            const maxHitDist = worldHit ? worldHit.dist : wDef.range;
            let wallbang = false;
            // Check penetrable wallbang
            let wallbangDist = maxHitDist;
            if (worldHit && worldHit.box.penetrable && wDef.slot !== 'melee') {
                wallbangDist = Math.min(wDef.range, worldHit.dist + 3.0);
                wallbang = true;
            }
            let bestTarget = null;
            let bestHit = null;
            for (const other of this.players.values()) {
                if (!other.alive || other.userId === p.userId)
                    continue;
                if (!this.settings.friendlyFire && other.team === p.team)
                    continue;
                const hit = raycastPlayerHitbox(origin, dir, wallbangDist, other.pos, other.crouching);
                if (hit && (!bestHit || hit.dist < bestHit.dist)) {
                    bestHit = hit;
                    bestTarget = other;
                }
            }
            if (bestTarget && bestHit) {
                const didWallbang = wallbang && bestHit.dist > maxHitDist;
                let baseDmg = bestHit.zone === 'head'
                    ? wDef.damageHead
                    : bestHit.zone === 'body'
                        ? wDef.damageBody
                        : wDef.damageLeg;
                if (bestHit.dist > wDef.falloffStart) {
                    baseDmg *= wDef.falloffMultiplier;
                }
                if (didWallbang) {
                    baseDmg *= 0.55;
                }
                // Knife backstab check
                if (wDef.slot === 'melee' && bestHit.zone !== 'head') {
                    const targetForwardX = -Math.sin(bestTarget.yaw);
                    const targetForwardZ = -Math.cos(bestTarget.yaw);
                    if (dir.x * targetForwardX + dir.z * targetForwardZ > 0.45) {
                        baseDmg = 100;
                    }
                }
                this.applyDamage(p.userId, bestTarget, Math.round(baseDmg), weaponId, bestHit.zone === 'head', didWallbang);
                tracers.push({ from: origin, to: bestHit.point, impact: false });
            }
            else {
                const endPt = worldHit
                    ? worldHit.point
                    : {
                        x: origin.x + dir.x * wDef.range,
                        y: origin.y + dir.y * wDef.range,
                        z: origin.z + dir.z * wDef.range,
                    };
                tracers.push({ from: origin, to: endPt, impact: Boolean(worldHit) });
            }
        }
        this.io.to(this.roomCode).emit('shot_fired', {
            shooterId: p.userId,
            weaponId,
            silenced: Boolean(wDef.silenced),
            tracers,
        });
    }
    applyDamage(attackerId, victim, rawDamage, weaponId, headshot, wallbang) {
        if (!victim.alive)
            return;
        let remaining = rawDamage;
        // Personal shield absorbs first
        if (victim.shieldHp > 0) {
            const absorbed = Math.min(victim.shieldHp, remaining);
            victim.shieldHp -= absorbed;
            remaining -= absorbed;
        }
        // Armor mitigates 50% of non-melee damage until depleted
        if (remaining > 0 && victim.armor > 0 && weaponId !== 'knife') {
            const armorAbsorb = Math.min(victim.armor, Math.floor(remaining * 0.5));
            victim.armor -= armorAbsorb;
            remaining -= armorAbsorb;
        }
        const totalApplied = Math.max(1, Math.round(remaining));
        victim.hp = Math.max(0, victim.hp - totalApplied);
        const attacker = this.players.get(attackerId);
        if (attacker && attacker.userId !== victim.userId) {
            attacker.damageDealt += totalApplied;
            attacker.roundDamage += totalApplied;
            victim.damageContributors[attacker.userId] = {
                amount: (victim.damageContributors[attacker.userId]?.amount || 0) + totalApplied,
                at: Date.now(),
            };
            if (attacker.socketId) {
                this.io.to(attacker.socketId).emit('hit_confirm', {
                    headshot,
                    damage: totalApplied,
                    killed: victim.hp <= 0,
                });
            }
        }
        if (victim.socketId) {
            this.io.to(victim.socketId).emit('damage_taken', {
                attackerId,
                attackerPos: attacker?.pos || victim.pos,
                damage: totalApplied,
                headshot,
            });
        }
        if (victim.hp <= 0) {
            this.handlePlayerDeath(attacker || null, victim, weaponId, headshot, wallbang);
        }
    }
    handlePlayerDeath(killer, victim, weaponId, headshot, wallbang) {
        victim.alive = false;
        victim.deaths++;
        victim.isPlanting = false;
        victim.isDefusing = false;
        victim.plantingProgress = 0;
        victim.defusingProgress = 0;
        if (victim.hasBomb) {
            this.dropBombAt(victim.pos);
            victim.hasBomb = false;
        }
        if (victim.primaryWeapon) {
            const wAmmo = victim.ammo[victim.primaryWeapon];
            this.droppedItems.push({
                id: `drop_${crypto.randomUUID().slice(0, 8)}`,
                kind: 'weapon',
                weaponId: victim.primaryWeapon,
                skinId: victim.equippedSkins[victim.primaryWeapon],
                mag: wAmmo?.mag ?? WEAPONS[victim.primaryWeapon]?.magSize ?? 25,
                reserve: wAmmo?.reserve ?? 50,
                pos: { x: victim.pos.x, y: victim.pos.y, z: victim.pos.z },
            });
            victim.primaryWeapon = null;
        }
        if (killer && killer.userId !== victim.userId) {
            killer.kills++;
            killer.roundKills++;
            killer.streak++;
            killer.bounty = killer.streak >= 2 ? killer.streak * 150 : 0;
            if (headshot)
                killer.headshots++;
            killer.weaponKills[weaponId] = (killer.weaponKills[weaponId] || 0) + 1;
            const shutdownBounty = victim.bounty || 0;
            const wReward = (WEAPONS[weaponId]?.killReward ?? 200) + shutdownBounty;
            killer.credits = Math.min(9000, killer.credits + wReward);
            if (shutdownBounty > 0) {
                this.emitSystemChat(`${killer.username} claimed a +$${shutdownBounty} Syndicate Bounty shutting down ${victim.username}!`);
            }
        }
        victim.streak = 0;
        victim.bounty = 0;
        // Credit assists
        const now = Date.now();
        for (const [contribId, info] of Object.entries(victim.damageContributors)) {
            if (killer && contribId === killer.userId)
                continue;
            if (info.amount >= 35 || now - info.at < 6000) {
                const assister = this.players.get(contribId);
                if (assister && assister.team !== victim.team)
                    assister.assists++;
            }
        }
        const skinId = killer?.equippedSkins[weaponId];
        const killEffect = skinId ? SKIN_MAP[skinId]?.killEffect : undefined;
        const killEvent = {
            id: `kf_${crypto.randomUUID().slice(0, 8)}`,
            killerId: killer?.userId || 'world',
            killerName: killer?.username || 'Environment',
            killerTeam: killer?.team || (victim.team === 'attackers' ? 'defenders' : 'attackers'),
            victimId: victim.userId,
            victimName: victim.username,
            victimTeam: victim.team,
            weaponId,
            headshot,
            wallbang,
            killEffect,
            timestamp: now,
        };
        this.io.to(this.roomCode).emit('kill_feed', killEvent);
    }
    handleReload(userId) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        const wId = this.getActiveWeaponId(p);
        const wDef = WEAPONS[wId];
        if (!wDef || wDef.slot === 'melee')
            return;
        const ammo = p.ammo[wId];
        if (!ammo || ammo.mag >= wDef.magSize || ammo.reserve <= 0)
            return;
        if (p.reloadingUntil > Date.now())
            return;
        p.reloadingUntil = Date.now() + wDef.reloadTimeMs;
        this.io.to(this.roomCode).emit('player_reload', { userId, weaponId: wId, durationMs: wDef.reloadTimeMs });
    }
    finishReload(p) {
        const wId = this.getActiveWeaponId(p);
        const wDef = WEAPONS[wId];
        const ammo = p.ammo[wId];
        if (wDef && ammo) {
            const needed = wDef.magSize - ammo.mag;
            const take = Math.min(needed, ammo.reserve);
            ammo.mag += take;
            ammo.reserve -= take;
        }
        p.reloadingUntil = 0;
    }
    handleSwitchWeapon(userId, slot) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        if (slot === 'primary' && !p.primaryWeapon)
            return;
        if (slot === 'secondary' && !p.secondaryWeapon)
            return;
        p.activeSlot = slot;
        p.reloadingUntil = 0;
        p.isPlanting = false;
        p.isDefusing = false;
    }
    handleDropWeapon(userId) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        if (p.hasBomb && !this.bomb.planted && p.activeSlot === 'melee') {
            // Allow dropping bomb if holding knife or fallback
        }
        if (p.activeSlot === 'primary' && p.primaryWeapon) {
            const wId = p.primaryWeapon;
            const ammo = p.ammo[wId];
            this.droppedItems.push({
                id: `drop_${crypto.randomUUID().slice(0, 8)}`,
                kind: 'weapon',
                weaponId: wId,
                skinId: p.equippedSkins[wId],
                mag: ammo?.mag ?? WEAPONS[wId].magSize,
                reserve: ammo?.reserve ?? WEAPONS[wId].reserveAmmo,
                pos: {
                    x: p.pos.x - Math.sin(p.yaw) * 1.4,
                    y: p.pos.y,
                    z: p.pos.z - Math.cos(p.yaw) * 1.4,
                },
            });
            p.primaryWeapon = null;
            p.activeSlot = p.secondaryWeapon ? 'secondary' : 'melee';
        }
        else if (p.hasBomb && !this.bomb.planted) {
            this.dropBombAt({
                x: p.pos.x - Math.sin(p.yaw) * 1.6,
                y: p.pos.y,
                z: p.pos.z - Math.cos(p.yaw) * 1.6,
            });
            p.hasBomb = false;
        }
    }
    handleBuy(userId, payload) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return { ok: false, error: 'Cannot buy while dead' };
        if (this.phase !== 'buy')
            return { ok: false, error: 'Buy phase has ended' };
        if (payload.itemType === 'armor') {
            if (payload.itemId === 'light') {
                if (p.armor >= 25)
                    return { ok: false, error: 'Already have armor' };
                if (p.credits < 400)
                    return { ok: false, error: 'Not enough credits' };
                p.credits -= 400;
                p.armor = 25;
                return { ok: true };
            }
            if (payload.itemId === 'heavy') {
                if (p.armor >= 50)
                    return { ok: false, error: 'Already have heavy armor' };
                const cost = p.armor === 25 ? 600 : 1000;
                if (p.credits < cost)
                    return { ok: false, error: 'Not enough credits' };
                p.credits -= cost;
                p.armor = 50;
                return { ok: true };
            }
            return { ok: false, error: 'Invalid armor tier' };
        }
        if (payload.itemType === 'ability') {
            const op = OPERATOR_MAP[p.operatorId] || OPERATOR_MAP.vortex;
            const ab = op.abilities.find((a) => a.id === payload.itemId);
            if (!ab)
                return { ok: false, error: 'Invalid ability' };
            const cur = p.abilityCharges[ab.id] || 0;
            if (cur >= ab.maxCharges)
                return { ok: false, error: 'Max charges reached' };
            if (p.credits < ab.cost)
                return { ok: false, error: 'Not enough credits' };
            p.credits -= ab.cost;
            p.abilityCharges[ab.id] = cur + 1;
            return { ok: true };
        }
        const wDef = WEAPONS[payload.itemId];
        if (!wDef || wDef.slot === 'melee')
            return { ok: false, error: 'Invalid weapon' };
        if (p.credits < wDef.cost)
            return { ok: false, error: 'Insufficient credits' };
        p.credits -= wDef.cost;
        if (wDef.slot === 'primary') {
            p.primaryWeapon = wDef.id;
            p.activeSlot = 'primary';
        }
        else {
            p.secondaryWeapon = wDef.id;
            if (!p.primaryWeapon)
                p.activeSlot = 'secondary';
        }
        p.ammo[wDef.id] = { mag: wDef.magSize, reserve: wDef.reserveAmmo };
        return { ok: true };
    }
    handleInteract(userId, active) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        if (!active) {
            p.isPlanting = false;
            p.isDefusing = false;
            return;
        }
        if (p.team === 'attackers' && p.hasBomb && this.phase === 'combat' && !this.bomb.planted) {
            const map = MAPS[this.settings.mapId];
            const onSite = map.bombSites.some((s) => dist2D(p.pos, s.center) <= s.radius);
            if (onSite) {
                p.isPlanting = true;
                this.io.to(this.roomCode).emit('bomb_event', { type: 'planting_start', playerId: p.userId });
            }
        }
        else if (p.team === 'defenders' && this.phase === 'bomb_planted' && this.bomb.pos) {
            if (dist2D(p.pos, this.bomb.pos) <= 2.6 && (!this.bomb.defusingBy || this.bomb.defusingBy === p.userId)) {
                p.isDefusing = true;
                this.io.to(this.roomCode).emit('bomb_event', { type: 'defuse_start', playerId: p.userId });
            }
        }
    }
    handleUseAbility(userId, key) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        if (this.phase !== 'combat' && this.phase !== 'bomb_planted')
            return;
        const op = OPERATOR_MAP[p.operatorId] || OPERATOR_MAP.vortex;
        const ab = op.abilities.find((a) => a.key === key);
        if (!ab)
            return;
        const now = Date.now();
        if ((p.abilityCharges[ab.id] || 0) <= 0)
            return;
        if ((p.abilityCooldowns[ab.id] || 0) > now)
            return;
        p.abilityCharges[ab.id]--;
        p.abilityCooldowns[ab.id] = now + ab.cooldownMs;
        const forwardX = -Math.sin(p.yaw);
        const forwardZ = -Math.cos(p.yaw);
        const deployDist = ab.type === 'shield' || ab.type === 'heal' ? 0 : ab.type === 'barrier' ? 3.5 : 8.0;
        const rawPos = {
            x: p.pos.x + forwardX * deployDist,
            y: p.pos.y,
            z: p.pos.z + forwardZ * deployDist,
        };
        // Raycast so abilities don't spawn inside solid walls
        const colliders = this.getColliders();
        const eye = { x: p.pos.x, y: p.pos.y + 1.4, z: p.pos.z };
        const dir = { x: forwardX, y: 0, z: forwardZ };
        const hit = deployDist > 0 ? raycastWorld(eye, dir, deployDist, colliders) : null;
        const targetPos = hit
            ? { x: hit.point.x - forwardX * 0.8, y: 0, z: hit.point.z - forwardZ * 0.8 }
            : { x: rawPos.x, y: 0, z: rawPos.z };
        if (ab.type === 'shield') {
            p.shieldHp = Math.min(50, p.shieldHp + 35);
        }
        else if (ab.type === 'flash') {
            for (const other of this.players.values()) {
                if (!other.alive)
                    continue;
                const d = dist3(other.pos, targetPos);
                if (d <= ab.radius) {
                    const toFlashX = targetPos.x - other.pos.x;
                    const toFlashZ = targetPos.z - other.pos.z;
                    const len = Math.hypot(toFlashX, toFlashZ) || 1;
                    const lookX = -Math.sin(other.yaw);
                    const lookZ = -Math.cos(other.yaw);
                    const dot = (toFlashX / len) * lookX + (toFlashZ / len) * lookZ;
                    const intensity = dot > 0.15 ? clamp(1 - d / ab.radius + 0.35, 0.25, 1) : 0.2;
                    other.flashUntil = now + Math.round(ab.durationMs * intensity);
                    other.flashIntensity = intensity;
                }
            }
        }
        else if (ab.type === 'recon') {
            for (const other of this.players.values()) {
                if (!other.alive || other.team === p.team)
                    continue;
                if (dist2D(other.pos, targetPos) <= ab.radius) {
                    other.revealedUntil = now + ab.durationMs;
                }
            }
        }
        let barrierBox;
        if (ab.type === 'barrier') {
            // Orient perpendicular to player look direction
            const perpX = Math.abs(forwardZ) >= Math.abs(forwardX);
            const halfW = perpX ? 2.6 : 0.35;
            const halfD = perpX ? 0.35 : 2.6;
            barrierBox = {
                id: `bar_${crypto.randomUUID().slice(0, 6)}`,
                minX: targetPos.x - halfW,
                maxX: targetPos.x + halfW,
                minY: 0,
                maxY: 3.2,
                minZ: targetPos.z - halfD,
                maxZ: targetPos.z + halfD,
                material: 'barrier',
            };
        }
        this.activeAbilities.push({
            id: `ab_${crypto.randomUUID().slice(0, 8)}`,
            ownerId: p.userId,
            team: p.team,
            type: ab.type,
            pos: targetPos,
            radius: ab.radius,
            expiresAt: now + ab.durationMs,
            collider: barrierBox,
        });
        this.io.to(this.roomCode).emit('ability_cast', {
            userId: p.userId,
            abilityId: ab.id,
            type: ab.type,
            pos: targetPos,
        });
    }
    completeBombPlant(planter, siteId) {
        const now = Date.now();
        planter.hasBomb = false;
        planter.isPlanting = false;
        planter.plantingProgress = 0;
        this.bomb = {
            carrierId: null,
            planted: true,
            site: siteId,
            pos: { x: planter.pos.x, y: planter.pos.y, z: planter.pos.z },
            plantedAt: now,
            detonateAt: now + this.settings.bombTimeSec * 1000,
            defusingBy: null,
            defuseProgress: 0,
            halfDefused: false,
        };
        for (const p of this.players.values()) {
            if (p.team === 'attackers')
                p.credits = Math.min(9000, p.credits + 300);
        }
        this.phase = 'bomb_planted';
        this.phaseEndsAt = this.bomb.detonateAt;
        this.io.to(this.roomCode).emit('bomb_event', {
            type: 'planted',
            site: siteId,
            playerId: planter.userId,
            pos: this.bomb.pos,
        });
        this.emitSystemChat(`BOMB PLANTED at Site ${siteId} by ${planter.username}!`);
    }
    detonateBomb() {
        if (!this.bomb.pos)
            return;
        for (const p of this.players.values()) {
            if (!p.alive)
                continue;
            if (dist3(p.pos, this.bomb.pos) < 18) {
                p.hp = 0;
                p.alive = false;
                p.deaths++;
            }
        }
        this.io.to(this.roomCode).emit('bomb_event', { type: 'exploded', pos: this.bomb.pos });
        this.endRound('attackers', 'Bomb detonated!');
    }
    dropBombAt(pos) {
        this.bomb.carrierId = null;
        this.droppedItems.push({
            id: `bomb_${crypto.randomUUID().slice(0, 6)}`,
            kind: 'bomb',
            pos: { x: pos.x, y: pos.y, z: pos.z },
        });
        this.io.to(this.roomCode).emit('bomb_event', { type: 'dropped', pos });
    }
    endRound(winner, reason) {
        if (this.phase === 'round_end' || this.phase === 'match_end')
            return;
        this.phase = 'round_end';
        this.roundWinner = winner;
        this.roundEndReason = reason;
        this.phaseEndsAt = Date.now() + 4800;
        if (winner === 'attackers') {
            this.attackerScore++;
            this.attackerLossStreak = 0;
            this.defenderLossStreak = Math.min(3, this.defenderLossStreak + 1);
        }
        else {
            this.defenderScore++;
            this.defenderLossStreak = 0;
            this.attackerLossStreak = Math.min(3, this.attackerLossStreak + 1);
        }
        // Round MVP
        let mvpPlayer = null;
        let bestScore = -1;
        for (const p of this.players.values()) {
            const score = p.roundKills * 100 + p.roundDamage + (p.team === winner ? 40 : 0);
            if (score > bestScore) {
                bestScore = score;
                mvpPlayer = p;
            }
        }
        if (mvpPlayer && bestScore > 0)
            mvpPlayer.mvps++;
        // Economy awards
        for (const p of this.players.values()) {
            if (p.team === winner) {
                p.credits = Math.min(9000, p.credits + 3000);
            }
            else {
                const streak = p.team === 'attackers' ? this.attackerLossStreak : this.defenderLossStreak;
                const lossBonus = 1900 + Math.max(0, streak - 1) * 500;
                p.credits = Math.min(9000, p.credits + lossBonus);
            }
        }
        this.io.to(this.roomCode).emit('round_ended', {
            winner,
            reason,
            attackerScore: this.attackerScore,
            defenderScore: this.defenderScore,
            mvpId: mvpPlayer?.userId || null,
            mvpName: mvpPlayer?.username || null,
        });
    }
    checkMatchComplete() {
        const target = this.settings.roundsToWin;
        if (this.attackerScore >= target && this.attackerScore - this.defenderScore >= 2)
            return true;
        if (this.defenderScore >= target && this.defenderScore - this.attackerScore >= 2)
            return true;
        if (!this.settings.overtimeEnabled && (this.attackerScore >= target || this.defenderScore >= target)) {
            return true;
        }
        // In sudden-death or if overtime not triggered yet (e.g. target 13, 13-11 wins; 12-12 enters OT win-by-2)
        if (this.attackerScore === target && this.defenderScore < target - 1)
            return true;
        if (this.defenderScore === target && this.attackerScore < target - 1)
            return true;
        return false;
    }
    finishMatch() {
        this.phase = 'match_end';
        this.matchWinner = this.attackerScore >= this.defenderScore ? 'attackers' : 'defenders';
        if (!this.matchPersisted) {
            this.matchPersisted = true;
            let topMvpId = '';
            let topVal = -1;
            for (const p of this.players.values()) {
                const val = p.mvps * 100 + p.kills * 10 + p.damageDealt * 0.05;
                if (val > topVal) {
                    topVal = val;
                    topMvpId = p.userId;
                }
            }
            recordMatchResult({
                matchId: `m_${crypto.randomUUID().slice(0, 12)}`,
                mapId: this.settings.mapId,
                mode: this.settings.mode,
                attackerScore: this.attackerScore,
                defenderScore: this.defenderScore,
                winnerTeam: this.matchWinner,
                participants: Array.from(this.players.values()).map((p) => ({
                    userId: p.userId,
                    team: p.team,
                    operatorId: p.operatorId,
                    kills: p.kills,
                    deaths: p.deaths,
                    assists: p.assists,
                    headshots: p.headshots,
                    mvp: p.userId === topMvpId,
                    weaponKills: p.weaponKills,
                })),
            }).catch((err) => {
                console.error('Failed to persist match result:', err);
            });
        }
        this.io.to(this.roomCode).emit('match_ended', {
            winner: this.matchWinner,
            attackerScore: this.attackerScore,
            defenderScore: this.defenderScore,
        });
        this.io.to(this.roomCode).emit('match_snapshot', this.buildSnapshot());
        this.onStateDirty?.(this.roomCode);
        this.stopLoop();
    }
    dispose() {
        this.stopLoop();
        if (this.emptyCleanupTimer) {
            clearTimeout(this.emptyCleanupTimer);
            this.emptyCleanupTimer = null;
        }
    }
    serializeState() {
        const now = Date.now();
        const votesObj = {};
        for (const [mId, voters] of this.mapVotes.entries()) {
            votesObj[mId] = Array.from(voters);
        }
        return {
            roomId: this.roomId,
            roomCode: this.roomCode,
            hostId: this.hostId,
            phase: this.phase,
            settings: this.settings,
            roundNumber: this.roundNumber,
            attackerScore: this.attackerScore,
            defenderScore: this.defenderScore,
            remainingPhaseMs: Math.max(8000, this.phaseEndsAt - now),
            roundWinner: this.roundWinner,
            roundEndReason: this.roundEndReason,
            matchWinner: this.matchWinner,
            attackerLossStreak: this.attackerLossStreak,
            defenderLossStreak: this.defenderLossStreak,
            sideSwitched: this.sideSwitched,
            matchPersisted: this.matchPersisted,
            bomb: {
                ...this.bomb,
                remainingDetonateMs: this.bomb.planted ? Math.max(8000, this.bomb.detonateAt - now) : 0,
            },
            droppedItems: this.droppedItems,
            activeAbilities: this.activeAbilities,
            mapVotes: votesObj,
            players: Array.from(this.players.values()).map((p) => ({
                ...p,
                socketId: null,
                connected: false,
                pendingInput: null,
            })),
        };
    }
    static restoreFromState(io, saved, onRoomEmpty, onStateDirty) {
        const room = new GameRoom(io, saved.roomCode, saved.hostId, saved.settings || {}, onRoomEmpty, onStateDirty);
        room.roomId = saved.roomId || room.roomId;
        room.phase = saved.phase || 'lobby';
        room.roundNumber = saved.roundNumber || 0;
        room.attackerScore = saved.attackerScore || 0;
        room.defenderScore = saved.defenderScore || 0;
        room.phaseEndsAt = Date.now() + (saved.remainingPhaseMs || 15000);
        room.roundWinner = saved.roundWinner || null;
        room.roundEndReason = saved.roundEndReason || null;
        room.matchWinner = saved.matchWinner || null;
        room.attackerLossStreak = saved.attackerLossStreak || 0;
        room.defenderLossStreak = saved.defenderLossStreak || 0;
        room.sideSwitched = Boolean(saved.sideSwitched);
        room.matchPersisted = Boolean(saved.matchPersisted);
        if (saved.bomb) {
            room.bomb = {
                ...saved.bomb,
                detonateAt: saved.bomb.planted ? Date.now() + (saved.bomb.remainingDetonateMs || 25000) : 0,
            };
        }
        room.droppedItems = Array.isArray(saved.droppedItems) ? saved.droppedItems : [];
        room.activeAbilities = Array.isArray(saved.activeAbilities) ? saved.activeAbilities : [];
        if (saved.mapVotes) {
            for (const [mId, list] of Object.entries(saved.mapVotes)) {
                room.mapVotes.set(mId, new Set(list));
            }
        }
        for (const sp of saved.players || []) {
            room.players.set(sp.userId, {
                ...sp,
                socketId: null,
                connected: false,
                pendingInput: null,
            });
        }
        // Hold restored room for 120s awaiting player reconnection after restart
        room.scheduleEmptyCleanup(120000);
        if (room.phase !== 'lobby' && room.phase !== 'match_end') {
            room.startLoop();
        }
        return room;
    }
    handleTacticalPing(userId, payload) {
        const p = this.players.get(userId);
        if (!p || !p.alive)
            return;
        const eyeY = p.pos.y + (p.crouching ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND);
        const origin = { x: p.pos.x, y: eyeY, z: p.pos.z };
        const cosP = Math.cos(payload.pitch);
        const dir = {
            x: -Math.sin(payload.yaw) * cosP,
            y: Math.sin(payload.pitch),
            z: -Math.cos(payload.yaw) * cosP,
        };
        const hit = raycastWorld(origin, dir, 110, this.getColliders());
        const pos = hit
            ? hit.point
            : { x: origin.x + dir.x * 40, y: Math.max(0.2, origin.y + dir.y * 40), z: origin.z + dir.z * 40 };
        // Keep at most 1 active ping per player
        this.pings = this.pings.filter((pg) => pg.userId !== userId);
        this.pings.push({
            id: `pg_${crypto.randomUUID().slice(0, 6)}`,
            userId: p.userId,
            username: p.username,
            team: p.team,
            pos,
            kind: payload.kind || 'danger',
            expiresAt: Date.now() + 5500,
        });
    }
    sendChat(userId, channel, rawText) {
        const p = this.players.get(userId);
        if (!p)
            return;
        const text = rawText.trim().slice(0, 200);
        if (!text)
            return;
        const msg = {
            id: `chat_${crypto.randomUUID().slice(0, 8)}`,
            senderId: p.userId,
            senderName: p.username,
            team: p.team,
            channel,
            text,
            timestamp: Date.now(),
        };
        if (channel === 'team') {
            for (const member of this.players.values()) {
                if (member.team === p.team && member.socketId) {
                    this.io.to(member.socketId).emit('chat_message', msg);
                }
            }
        }
        else {
            this.io.to(this.roomCode).emit('chat_message', msg);
        }
    }
    emitSystemChat(text) {
        const msg = {
            id: `sys_${crypto.randomUUID().slice(0, 8)}`,
            senderId: 'system',
            senderName: 'SYSTEM',
            team: 'system',
            channel: 'system',
            text,
            timestamp: Date.now(),
        };
        this.io.to(this.roomCode).emit('chat_message', msg);
    }
    getActiveWeaponId(p) {
        if (p.activeSlot === 'primary' && p.primaryWeapon)
            return p.primaryWeapon;
        if (p.activeSlot === 'secondary' && p.secondaryWeapon)
            return p.secondaryWeapon;
        return p.meleeWeapon || 'knife';
    }
    buildSnapshot() {
        return {
            serverTime: Date.now(),
            tick: this.tickCount,
            phase: this.phase,
            roundNumber: this.roundNumber,
            attackerScore: this.attackerScore,
            defenderScore: this.defenderScore,
            phaseEndsAt: this.phaseEndsAt,
            roundWinner: this.roundWinner,
            roundEndReason: this.roundEndReason,
            matchWinner: this.matchWinner,
            bomb: { ...this.bomb },
            players: Array.from(this.players.values()).map((p) => ({
                userId: p.userId,
                username: p.username,
                team: p.team,
                operatorId: p.operatorId,
                alive: p.alive,
                hp: p.hp,
                maxHp: p.maxHp,
                shieldHp: p.shieldHp,
                armor: p.armor,
                pos: p.pos,
                vel: p.vel,
                yaw: p.yaw,
                pitch: p.pitch,
                crouching: p.crouching,
                walking: p.walking,
                grounded: p.grounded,
                activeSlot: p.activeSlot,
                primaryWeapon: p.primaryWeapon,
                secondaryWeapon: p.secondaryWeapon,
                meleeWeapon: p.meleeWeapon,
                ammo: p.ammo,
                reloadingUntil: p.reloadingUntil,
                credits: p.credits,
                kills: p.kills,
                deaths: p.deaths,
                assists: p.assists,
                mvps: p.mvps,
                damageDealt: p.damageDealt,
                headshots: p.headshots,
                streak: p.streak,
                bounty: p.bounty,
                hasBomb: p.hasBomb,
                plantingProgress: p.plantingProgress,
                defusingProgress: p.defusingProgress,
                flashUntil: p.flashUntil,
                flashIntensity: p.flashIntensity,
                revealedUntil: p.revealedUntil,
                abilityCharges: p.abilityCharges,
                abilityCooldowns: p.abilityCooldowns,
                equippedSkins: p.equippedSkins,
                ping: p.ping,
                connected: p.connected,
                lastActionSeq: p.lastActionSeq,
            })),
            droppedItems: this.droppedItems,
            activeAbilities: this.activeAbilities,
            pings: this.pings,
        };
    }
    broadcastRoomInfo() {
        this.io.to(this.roomCode).emit('room_updated', this.getRoomInfo());
    }
}
