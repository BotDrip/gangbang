import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';

const TEST_PORT = 3992;
const LOCAL_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DATA_DIR = path.resolve('server/data_stress_' + Date.now());

function getNonLoopbackIPv4() {
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

async function apiCall(baseUrl, route, method = 'GET', body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json };
}

function connectClient(baseUrl, token) {
  return new Promise((resolve, reject) => {
    const s = ioc(baseUrl, { auth: { token }, transports: ['websocket'], reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    if (payload !== undefined) socket.emit(event, payload, resolve);
    else socket.emit(event, resolve);
  });
}

async function waitForHealth(baseUrl) {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server failed to start');
}

function spawnServer() {
  return spawn('node', ['server/dist/index.js'], {
    env: { ...process.env, PORT: String(TEST_PORT), HOST: '0.0.0.0', DATA_DIR: TEST_DATA_DIR },
    stdio: 'pipe',
  });
}

async function run() {
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
  let srv = spawnServer();
  const allSockets = [];

  try {
    const h0 = await waitForHealth(LOCAL_URL);
    console.log(`[Init] Server healthy (DB=${h0.database}, Arch=${h0.arch}, Base RSS=${h0.memoryMB.rss}MB)`);

    // --- 1. CREATE 20 REAL USER ACCOUNTS FOR TWO 5v5 ROOMS ---
    const users = [];
    for (let i = 1; i <= 20; i++) {
      const reg = await apiCall(LOCAL_URL, '/api/auth/register', 'POST', {
        username: `StressBot_${i}`,
        password: 'password123',
      });
      assert.equal(reg.status, 200);
      users.push(reg.data);
    }

    // --- 2. TEST NON-LOOPBACK LAN IPv4 CONNECTION (if interface exists) ---
    const lanIp = getNonLoopbackIPv4();
    const connectBase = lanIp ? `http://${lanIp}:${TEST_PORT}` : LOCAL_URL;
    if (lanIp) {
      const lanHealth = await waitForHealth(connectBase);
      assert.equal(lanHealth.ok, true);
      console.log(`[LAN Test] Verified non-localhost connection on ${connectBase}`);
    } else {
      console.log('[LAN Test] No external non-loopback IPv4 interface available on this host');
    }

    // Connect 10 clients for Room 1 (via LAN IP if available!)
    const room1Sockets = [];
    for (let i = 0; i < 10; i++) {
      const s = await connectClient(connectBase, users[i].token);
      room1Sockets.push(s);
      allSockets.push(s);
    }

    const r1Create = await emitAck(room1Sockets[0], 'create_room', {
      mode: 'competitive',
      mapId: 'neon_city',
      roundsToWin: 5,
      buyTimeSec: 5,
      roundTimeSec: 60,
    });
    assert.equal(r1Create.ok, true);
    const room1Code = r1Create.roomCode;

    for (let i = 1; i < 10; i++) {
      const jr = await emitAck(room1Sockets[i], 'join_room', { roomCode: room1Code });
      assert.equal(jr.ok, true);
    }

    let r1Snaps = 0;
    let r1BytesApprox = 0;
    let latestR1Snap = null;
    for (const s of room1Sockets) {
      s.on('match_snapshot', (snap) => {
        r1Snaps++;
        r1BytesApprox += JSON.stringify(snap).length;
        latestR1Snap = snap;
      });
    }

    const startR1 = await emitAck(room1Sockets[0], 'start_match');
    assert.equal(startR1.ok, true);

    // Wait for Room 1 combat phase
    for (let i = 0; i < 120; i++) {
      if (latestR1Snap?.phase === 'combat') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(latestR1Snap?.phase, 'combat', 'Room 1 reached combat phase');

    const hBefore10 = await waitForHealth(LOCAL_URL);
    const tBefore10 = Date.now();
    // Run active 10-client combat simulation for 4 seconds
    let seq = 1;
    const sim1Timer = setInterval(() => {
      seq++;
      for (let i = 0; i < 10; i++) {
        room1Sockets[i].emit('player_input', {
          seq,
          forward: i % 2 === 0 ? 1 : -1,
          strafe: i % 3 === 0 ? 1 : 0,
          yaw: (i * 0.4 + seq * 0.05) % 6.28,
          pitch: 0,
          jump: seq % 20 === 0,
          crouch: false,
          walk: false,
          ads: false,
          dt: 0.033,
        });
        if (seq % 10 === i) {
          room1Sockets[i].emit('player_shoot', { yaw: i * 0.4, pitch: 0, ads: false });
        }
      }
    }, 34);

    await new Promise((r) => setTimeout(r, 4000));
    clearInterval(sim1Timer);

    const h10 = await waitForHealth(LOCAL_URL);
    const wall10Ms = Math.max(1, Date.now() - tBefore10);
    const cpu10Pct = (((h10.cpuTimeMs - hBefore10.cpuTimeMs) / wall10Ms) * 100).toFixed(1);
    console.log(
      `[10-Client Room 1] CPU=${cpu10Pct}% (1 core equiv), RSS=${h10.memoryMB.rss}MB, Heap=${h10.memoryMB.heapUsed}MB, ` +
        `Tick avg=${h10.tickStats.avgMs}ms, max=${h10.tickStats.maxMs}ms, ` +
        `Snapshots=${r1Snaps}, Outbound~=${Math.round(r1BytesApprox / 1024)}KB`
    );
    assert.ok(h10.tickStats.avgMs < 15, 'Tick average well within 33ms budget');

    // --- 3. TEST TWO SIMULTANEOUS 10-PLAYER ROOMS (20 REAL CONCURRENT CLIENTS) ---
    const room2Sockets = [];
    for (let i = 10; i < 20; i++) {
      const s = await connectClient(LOCAL_URL, users[i].token);
      room2Sockets.push(s);
      allSockets.push(s);
    }

    const r2Create = await emitAck(room2Sockets[0], 'create_room', {
      mode: 'unrated',
      mapId: 'desert_fortress',
      roundsToWin: 5,
      buyTimeSec: 5,
      roundTimeSec: 60,
    });
    assert.equal(r2Create.ok, true);
    const room2Code = r2Create.roomCode;
    for (let i = 1; i < 10; i++) {
      const jr = await emitAck(room2Sockets[i], 'join_room', { roomCode: room2Code });
      assert.equal(jr.ok, true);
    }
    let latestR2Snap = null;
    room2Sockets[0].on('match_snapshot', (s) => {
      latestR2Snap = s;
    });
    await emitAck(room2Sockets[0], 'start_match');
    for (let i = 0; i < 120; i++) {
      if (latestR2Snap?.phase === 'combat') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(latestR2Snap?.phase, 'combat', 'Room 2 also reached combat phase');

    const hBefore20 = await waitForHealth(LOCAL_URL);
    const tBefore20 = Date.now();
    let seq2 = 1000;
    const simDual = setInterval(() => {
      seq2++;
      for (let i = 0; i < 10; i++) {
        room1Sockets[i].emit('player_input', { seq: seq2, forward: 1, strafe: 0, yaw: 0.2, pitch: 0, jump: false, crouch: false, walk: false, ads: false, dt: 0.033 });
        room2Sockets[i].emit('player_input', { seq: seq2, forward: 1, strafe: 0, yaw: 0.2, pitch: 0, jump: false, crouch: false, walk: false, ads: false, dt: 0.033 });
      }
    }, 34);
    await new Promise((r) => setTimeout(r, 3000));
    clearInterval(simDual);

    const h20 = await waitForHealth(LOCAL_URL);
    const wall20Ms = Math.max(1, Date.now() - tBefore20);
    const cpu20Pct = (((h20.cpuTimeMs - hBefore20.cpuTimeMs) / wall20Ms) * 100).toFixed(1);
    console.log(
      `[Dual-Room 20-Client] ActiveRooms=${h20.activeRooms}, Connected=${h20.connectedSockets}, ` +
        `CPU=${cpu20Pct}% (1 core equiv), RSS=${h20.memoryMB.rss}MB, Heap=${h20.memoryMB.heapUsed}MB, ` +
        `Tick avg=${h20.tickStats.avgMs}ms, max=${h20.tickStats.maxMs}ms`
    );
    assert.equal(h20.activeRooms, 2);
    assert.equal(h20.connectedSockets, 20);

    // --- 4. TEST GRACEFUL SERVER RESTART & RECONNECTION RECOVERY ---
    let restartNoticeReceived = false;
    room1Sockets[0].on('server_restarting', () => {
      restartNoticeReceived = true;
    });

    // Send SIGTERM (or kill cleanly on Windows) and let server persist rooms
    srv.kill('SIGTERM');
    await new Promise((resolve) => {
      srv.once('exit', resolve);
      setTimeout(resolve, 2500);
    });
    for (const s of allSockets) s.disconnect();
    allSockets.length = 0;

    // Boot fresh server process against the same DB
    srv = spawnServer();
    const hRestart = await waitForHealth(LOCAL_URL);
    assert.equal(hRestart.activeRooms, 2, 'Both active matches restored across server restart');
    assert.equal(hRestart.connectedPlayersInRooms, 0, 'Restored players accurately marked disconnected until reconnect');

    // Reconnect Player 1 from Room 1 and verify active_room_available + room rejoin
    const reconnectedP1 = await connectClient(LOCAL_URL, users[0].token);
    allSockets.push(reconnectedP1);
    const activeRoomNotice = await new Promise((resolve) => {
      reconnectedP1.once('active_room_available', resolve);
      setTimeout(() => resolve(null), 2000);
    });
    assert.equal(activeRoomNotice?.roomCode, room1Code, 'Server offers exact restored room code on reconnect');

    const rejoinRes = await emitAck(reconnectedP1, 'join_room', { roomCode: room1Code });
    assert.equal(rejoinRes.ok, true);
    assert.equal(rejoinRes.room.players.find((p) => p.userId === users[0].profile.id).connected, true);
    assert.equal(rejoinRes.room.players.find((p) => p.userId === users[1].profile.id).connected, false);
    console.log(
      `[Restart Recovery] Passed! RestartNotice=${restartNoticeReceived}, RestoredRooms=${hRestart.activeRooms}, ` +
        `Player1Reconnected=true, DisconnectedPeerMarkedOffline=true`
    );

    console.log('ALL PERFORMANCE, DUAL-ROOM, LAN & RESTART RECOVERY TESTS PASSED!');
  } finally {
    for (const s of allSockets) s.disconnect();
    srv.kill();
    await new Promise((r) => setTimeout(r, 350));
    try {
      fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error('STRESS TEST FAILED:', err);
  process.exit(1);
});
