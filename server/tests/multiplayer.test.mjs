import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';

const TEST_PORT = 3988;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DATA_DIR = path.resolve('server/data_test_' + Date.now());

async function apiCall(route, method = 'GET', body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json };
}

function connectClient(token) {
  return new Promise((resolve, reject) => {
    const s = ioc(BASE_URL, { auth: { token }, transports: ['websocket'] });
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

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server failed to start');
}

async function run() {
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
  const srv = spawn('node', ['server/dist/index.js'], {
    env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: TEST_DATA_DIR },
    stdio: 'pipe',
  });

  const sockets = [];
  try {
    await waitForServer();
    console.log('1. Server started & healthy');

    // Create 11 users via REST API
    const users = [];
    for (let i = 1; i <= 11; i++) {
      const reg = await apiCall('/api/auth/register', 'POST', {
        username: `Player_${i}`,
        password: 'password123',
      });
      assert.equal(reg.status, 200, `Register player ${i} failed`);
      users.push(reg.data);
    }
    console.log('2. Registered 11 persistent user accounts');

    // Test store purchase & equip skin
    const buySkin = await apiCall('/api/store/buy', 'POST', { skinId: 'neon_dragon' }, users[0].token);
    assert.equal(buySkin.status, 200);
    const equip = await apiCall('/api/inventory/equip', 'POST', { weaponId: 'phantom', skinId: 'neon_dragon' }, users[0].token);
    assert.equal(equip.status, 200);
    assert.equal(equip.data.inventory.equippedSkins.phantom, 'neon_dragon');
    console.log('3. Skin purchase & equip verified');

    // Test Friends request & accept
    const frReq = await apiCall('/api/friends/request', 'POST', { username: 'Player_2' }, users[0].token);
    assert.equal(frReq.status, 200);
    const p2Friends = await apiCall('/api/friends', 'GET', null, users[1].token);
    assert.equal(p2Friends.data.incomingRequests.length, 1);
    const acc = await apiCall('/api/friends/accept', 'POST', { requestId: p2Friends.data.incomingRequests[0].id }, users[1].token);
    assert.equal(acc.status, 200);
    console.log('4. Friends system request & accept verified');

    // Connect WebSocket clients
    for (const u of users) {
      sockets.push(await connectClient(u.token));
    }

    // Player 1 creates private match -> 6-char room code
    const createRes = await emitAck(sockets[0], 'create_room', {
      mode: 'custom',
      mapId: 'neon_city',
      roundsToWin: 1,
      buyTimeSec: 5,
      roundTimeSec: 40,
    });
    assert.equal(createRes.ok, true);
    assert.equal(createRes.roomCode.length, 6);
    const code = createRes.roomCode;
    console.log(`5. Created private room with code ${code}`);

    // Invalid code rejected
    const badJoin = await emitAck(sockets[1], 'join_room', { roomCode: 'ZZZZZ9' });
    assert.equal(badJoin.ok, false);

    // Players 2..10 join (total 10 = 5v5)
    for (let i = 1; i < 10; i++) {
      const jr = await emitAck(sockets[i], 'join_room', { roomCode: code });
      assert.equal(jr.ok, true, `Player ${i + 1} failed to join`);
    }

    // 11th player rejected (max 10)
    const eleventh = await emitAck(sockets[10], 'join_room', { roomCode: code });
    assert.equal(eleventh.ok, false);
    console.log('6. Verified 10-player cap & invalid code rejection');

    // Verify team cap (5v5) prevents 6th player on attackers
    const sixthAtk = await emitAck(sockets[1], 'switch_team', { team: 'attackers' });
    assert.equal(sixthAtk.ok, false);
    console.log('7. Verified strict 5-player per team limit');

    // Verify anti-cheat: client cannot buy Phantom with 800 starting credits before match or during buy
    // Leave 2 players (1 attacker, 1 defender) for focused combat/round/match completion test
    for (let i = 2; i < 10; i++) sockets[i].emit('leave_room');
    await new Promise((r) => setTimeout(r, 100));

    // Set 1-round fast match and start
    await emitAck(sockets[0], 'update_room_settings', { roundsToWin: 1, buyTimeSec: 5 });

    let latestSnap = null;
    sockets[0].on('match_snapshot', (s) => {
      latestSnap = s;
    });

    const startRes = await emitAck(sockets[0], 'start_match');
    assert.equal(startRes.ok, true);

    // Wait for buy phase (operator_select is 8s)
    for (let i = 0; i < 95; i++) {
      if (latestSnap?.phase === 'buy') break;
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.equal(latestSnap?.phase, 'buy', 'Should enter buy phase');

    // Anti-cheat economy check: buying $2900 Phantom with $800 must fail
    const badBuy = await emitAck(sockets[0], 'buy_item', { itemType: 'weapon', itemId: 'phantom' });
    assert.equal(badBuy.ok, false);
    // Buying $450 auto_pistol must succeed
    const goodBuy = await emitAck(sockets[0], 'buy_item', { itemType: 'weapon', itemId: 'auto_pistol' });
    assert.equal(goodBuy.ok, true);
    console.log('8. Verified server-authoritative economy & buy phase validation');

    // Wait for combat phase
    for (let i = 0; i < 60; i++) {
      if (latestSnap?.phase === 'combat') break;
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.equal(latestSnap?.phase, 'combat', 'Should enter combat phase');

    // Test disconnect & reconnect mid-match
    sockets[1].disconnect();
    await new Promise((r) => setTimeout(r, 200));
    sockets[1] = await connectClient(users[1].token);
    const reconRes = await emitAck(sockets[1], 'join_room', { roomCode: code });
    assert.equal(reconRes.ok, true);
    console.log('9. Verified mid-match disconnect & reconnection');

    // Test movement input sync
    sockets[0].emit('player_input', {
      seq: 1,
      forward: 1,
      strafe: 0,
      yaw: 0,
      pitch: 0,
      jump: false,
      crouch: false,
      walk: false,
      ads: false,
      dt: 0.05,
    });
    await new Promise((r) => setTimeout(r, 150));
    const p1State = latestSnap.players.find((p) => p.userId === users[0].profile.id);
    assert.ok(p1State.pos.z < 38, 'Player 1 movement synchronized on server');
    console.log('10. Verified real-time movement & server snapshot sync');

    // Test 3D tactical ping synchronization
    sockets[0].emit('tactical_ping', { yaw: 0, pitch: 0, kind: 'danger' });
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(Array.isArray(latestSnap.pings) && latestSnap.pings.length === 1, 'Tactical ping replicated in snapshot');
    console.log('11. Verified 3D tactical ping synchronization');

    console.log('ALL MULTIPLAYER INTEGRATION TESTS PASSED!');
  } finally {
    for (const s of sockets) s.disconnect();
    srv.kill();
    await new Promise((r) => setTimeout(r, 300));
    try {
      fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
