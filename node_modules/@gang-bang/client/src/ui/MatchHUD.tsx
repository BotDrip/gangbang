import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bomb,
  Crosshair,
  Flame,
  Flag,
  Heart,
  LogOut,
  Send,
  Shield,
  ShoppingBag,
  Skull,
  VolumeX,
} from 'lucide-react';
import {
  ChatMessage,
  KillFeedEvent,
  MAPS,
  MatchSnapshot,
  OPERATORS,
  OPERATOR_MAP,
  PlayerMatchState,
  RoomInfo,
  WEAPONS,
  WEAPON_LIST,
} from '@gang-bang/shared';
import { Socket } from 'socket.io-client';
import { GameSettings } from '../game/FPSGameEngine.js';
import { ThreePreview } from '../components/ThreePreview.js';
import { soundEngine } from '../audio/SoundEngine.js';

interface MatchHUDProps {
  room: RoomInfo;
  snapshot: MatchSnapshot | null;
  localYaw: number;
  localUserId: string;
  socket: Socket;
  pointerLocked: boolean;
  fallbackLookActive: boolean;
  serverStatus: 'online' | 'waking' | 'reconnecting' | 'restarting' | 'offline';
  buyOpen: boolean;
  setBuyOpen: (open: boolean) => void;
  scoreboardOpen: boolean;
  pauseOpen: boolean;
  setPauseOpen: (open: boolean) => void;
  chatOpen: boolean;
  chatTeamOnly: boolean;
  setChatOpen: (open: boolean) => void;
  chatMessages: ChatMessage[];
  killFeed: KillFeedEvent[];
  hitMarker: { headshot: boolean; killed: boolean; at: number } | null;
  damageFlashAt: number;
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onResumeLock: () => void;
  onLeaveMatch: () => void;
}

export const MatchHUD: React.FC<MatchHUDProps> = ({
  room,
  snapshot,
  localYaw,
  localUserId,
  socket,
  pointerLocked,
  fallbackLookActive,
  serverStatus,
  buyOpen,
  setBuyOpen,
  scoreboardOpen,
  pauseOpen,
  setPauseOpen,
  chatOpen,
  chatTeamOnly,
  setChatOpen,
  chatMessages,
  killFeed,
  hitMarker,
  damageFlashAt,
  settings,
  onUpdateSettings,
  onResumeLock,
  onLeaveMatch,
}) => {
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const [chatInput, setChatInput] = useState('');
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [buyError, setBuyError] = useState<string | null>(null);

  const localPlayer = snapshot?.players.find((p) => p.userId === localUserId);
  const map = MAPS[room.settings.mapId];

  useEffect(() => {
    const canvas = minimapRef.current;
    if (!canvas || !snapshot) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(8, 12, 22, 0.9)';
    ctx.fillRect(0, 0, w, h);

    const spanX = map.bounds.maxX - map.bounds.minX;
    const spanZ = map.bounds.maxZ - map.bounds.minZ;
    const toX = (wx: number) => ((wx - map.bounds.minX) / spanX) * w;
    const toY = (wz: number) => ((wz - map.bounds.minZ) / spanZ) * h;

    ctx.fillStyle = 'rgba(100, 116, 139, 0.58)';
    for (const box of map.geometry) {
      if (box.material === 'floor') continue;
      const bx = toX(box.minX);
      const by = toY(box.minZ);
      const bw = Math.max(2, ((box.maxX - box.minX) / spanX) * w);
      const bh = Math.max(2, ((box.maxZ - box.minZ) / spanZ) * h);
      ctx.fillRect(bx, by, bw, bh);
    }

    for (const site of map.bombSites) {
      const sx = toX(site.center.x);
      const sy = toY(site.center.z);
      ctx.strokeStyle = site.id === 'A' ? '#f43f5e' : '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, (site.radius / spanX) * w, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = site.id === 'A' ? '#f43f5e' : '#38bdf8';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(site.id, sx - 4, sy + 4);
    }

    if (snapshot.bomb.planted && snapshot.bomb.pos) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(toX(snapshot.bomb.pos.x), toY(snapshot.bomb.pos.z), 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (const item of snapshot.droppedItems) {
        if (item.kind === 'bomb') {
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(toX(item.pos.x) - 3, toY(item.pos.z) - 3, 6, 6);
        }
      }
    }

    const now = Date.now();
    const myTeam = localPlayer?.team || 'attackers';

    // Draw teammate pings on minimap
    for (const pg of snapshot.pings || []) {
      if (pg.team !== myTeam) continue;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(toX(pg.pos.x), toY(pg.pos.z), 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const p of snapshot.players) {
      if (!p.alive) continue;
      const isTeammate = p.team === myTeam;
      const isRevealed = p.revealedUntil > now;
      if (!isTeammate && !isRevealed) continue;

      const px = toX(p.pos.x);
      const py = toY(p.pos.z);

      if (p.userId === localUserId) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath();
        ctx.moveTo(px, py);
        const fx = -Math.sin(localYaw);
        const fz = -Math.cos(localYaw);
        const baseAng = Math.atan2(fz, fx);
        ctx.arc(px, py, 22, baseAng - 0.5, baseAng + 0.5);
        ctx.closePath();
        ctx.fill();
      }

      ctx.fillStyle = p.userId === localUserId ? '#fde047' : isTeammate ? '#22c55e' : '#ef4444';
      ctx.beginPath();
      ctx.arc(px, py, p.userId === localUserId ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [snapshot, localYaw, localPlayer?.team, localUserId, map]);

  if (!snapshot) return null;

  const now = Date.now();
  const timeLeftSec = Math.max(0, Math.ceil((snapshot.phaseEndsAt - now) / 1000));
  const mins = Math.floor(timeLeftSec / 60);
  const secs = String(timeLeftSec % 60).padStart(2, '0');

  const activeWeaponId =
    localPlayer?.activeSlot === 'primary' && localPlayer.primaryWeapon
      ? localPlayer.primaryWeapon
      : localPlayer?.activeSlot === 'secondary' && localPlayer.secondaryWeapon
        ? localPlayer.secondaryWeapon
        : localPlayer?.meleeWeapon || 'knife';
  const activeWeapon = WEAPONS[activeWeaponId] || WEAPONS.classic;
  const activeAmmo = localPlayer?.ammo[activeWeaponId];
  const localOp = OPERATOR_MAP[localPlayer?.operatorId || 'vortex'] || OPERATOR_MAP.vortex;

  const isFlashed = localPlayer && localPlayer.flashUntil > now;
  const flashOpacity = isFlashed
    ? Math.min(0.95, ((localPlayer.flashUntil - now) / 2200) * localPlayer.flashIntensity)
    : 0;
  const showDamageVignette = now - damageFlashAt < 380;

  const attackers = snapshot.players.filter((p) => p.team === 'attackers');
  const defenders = snapshot.players.filter((p) => p.team === 'defenders');
  const myTeamList = localPlayer?.team === 'attackers' ? attackers : defenders;
  const enemyTeamList = localPlayer?.team === 'attackers' ? defenders : attackers;
  const isLastStanding =
    Boolean(localPlayer?.alive) &&
    myTeamList.length > 1 &&
    myTeamList.filter((p) => p.alive).length === 1 &&
    enemyTeamList.filter((p) => p.alive).length >= 1;

  const buyItem = (itemType: 'weapon' | 'armor' | 'ability', itemId: string) => {
    socket.emit('buy_item', { itemType, itemId }, (res: any) => {
      if (!res?.ok) {
        soundEngine.playDryFire();
        setBuyError(res?.error || 'Cannot buy');
      } else {
        soundEngine.playBuySound();
        setBuyError(null);
      }
    });
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatInput.trim()) {
      socket.emit('chat_message', { channel: chatTeamOnly ? 'team' : 'all', text: chatInput });
    }
    setChatInput('');
    setChatOpen(false);
    onResumeLock();
  };

  const sendRadio = (text: string) => {
    socket.emit('chat_message', { channel: 'team', text: `[RADIO] ${text}` });
  };

  if (snapshot.phase === 'operator_select') {
    return (
      <div className="fixed inset-0 bg-slate-950/95 backdrop-blur-md z-30 flex flex-col justify-between p-6 sm:p-8 overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-[0.3em] text-rose-400 font-bold">
              {map.name} • {room.settings.mode.toUpperCase()}
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">SELECT YOUR OPERATOR</h2>
          </div>
          <div className="bg-slate-900 border border-cyan-500/40 px-6 py-2.5 rounded-2xl text-center">
            <div className="text-[11px] uppercase text-slate-400">DEPLOYING IN</div>
            <div className="font-mono text-3xl font-bold text-cyan-300">{timeLeftSec}s</div>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-5 items-center flex-1 my-4">
          <div className="grid grid-cols-2 gap-2">
            {OPERATORS.map((op) => {
              const selected = localPlayer?.operatorId === op.id;
              return (
                <button
                  key={op.id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    socket.emit('select_operator', { operatorId: op.id });
                  }}
                  className={`p-3 rounded-xl border text-left transition ${
                    selected
                      ? 'bg-slate-800 border-cyan-400 shadow-lg shadow-cyan-500/20'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="font-display text-xl font-bold text-white">{op.name}</div>
                  <div className="text-[11px] uppercase tracking-wider text-cyan-300">{op.role}</div>
                </button>
              );
            })}
          </div>

          <div className="h-80 bg-slate-900/50 border border-slate-800 rounded-2xl overflow-hidden">
            <ThreePreview mode="operator" operatorId={localOp.id} />
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="text-xs uppercase tracking-widest text-rose-400">{localOp.role} • {localOp.codename}</div>
            <h3 className="font-display text-3xl font-bold text-white">{localOp.name}</h3>
            <p className="text-sm text-slate-300">{localOp.bio}</p>
            <div className="space-y-2 pt-2">
              {localOp.abilities.map((ab) => (
                <div key={ab.id} className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-cyan-300">[{ab.key}] {ab.name}</span>
                    <span className="text-xs font-mono text-amber-300 shrink-0">{ab.cost} CR</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{ab.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 pointer-events-none select-none z-20">
      {serverStatus !== 'online' && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 bg-amber-950/95 border border-amber-500/60 text-amber-200 px-5 py-2 rounded-xl text-xs font-bold z-50 animate-pulse shadow-lg">
          {serverStatus === 'restarting'
            ? 'SERVER RESTARTING — MATCH STATE SAVED. RECONNECTING AUTOMATICALLY...'
            : serverStatus === 'waking'
              ? 'WAKING SERVER FROM SLEEP (20-50s) — RECONNECTING AUTOMATICALLY...'
              : 'CONNECTION INTERRUPTED — ATTEMPTING TO RECONNECT TO MULTIPLAYER SERVER...'}
        </div>
      )}

      {flashOpacity > 0.02 && (
        <div className="fixed inset-0 bg-white z-50" style={{ opacity: flashOpacity }} />
      )}

      {showDamageVignette && (
        <div className="fixed inset-0 shadow-[inset_0_0_110px_rgba(239,68,68,0.85)] z-30" />
      )}

      {localPlayer?.alive && !buyOpen && !pauseOpen && (
        <div className="fixed inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <div
              className="rounded-full"
              style={{
                width: settings.crosshairSize,
                height: settings.crosshairSize,
                backgroundColor: settings.crosshairColor,
                boxShadow: `0 0 6px ${settings.crosshairColor}`,
              }}
            />
            <div className="absolute -top-2.5 w-0.5 h-1.5" style={{ backgroundColor: settings.crosshairColor }} />
            <div className="absolute -bottom-2.5 w-0.5 h-1.5" style={{ backgroundColor: settings.crosshairColor }} />
            <div className="absolute -left-2.5 h-0.5 w-1.5" style={{ backgroundColor: settings.crosshairColor }} />
            <div className="absolute -right-2.5 h-0.5 w-1.5" style={{ backgroundColor: settings.crosshairColor }} />
            {hitMarker && Date.now() - hitMarker.at < 240 && (
              <div
                className={`absolute w-5 h-5 border-2 rotate-45 ${
                  hitMarker.headshot ? 'border-rose-500 scale-125' : 'border-white'
                }`}
              />
            )}
          </div>
        </div>
      )}

      {/* TOP SCOREBOARD BAR */}
      <div className="fixed top-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-slate-950/90 border border-slate-800 px-5 py-2 rounded-2xl shadow-xl">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-rose-400">ATK</span>
          <span className="text-xs text-slate-400">({attackers.filter((p) => p.alive).length})</span>
          <span className="font-display text-3xl font-bold text-rose-400 px-2">{snapshot.attackerScore}</span>
        </div>

        <div className="px-4 py-1 rounded-xl bg-slate-900 border border-slate-700 text-center min-w-[104px]">
          {snapshot.bomb.planted ? (
            <div className="flex items-center justify-center gap-1.5 text-rose-400 font-mono text-lg font-bold animate-pulse">
              <Bomb className="w-4 h-4 shrink-0" /> {timeLeftSec}s
            </div>
          ) : (
            <div className="font-mono text-xl font-bold text-white">
              {mins}:{secs}
            </div>
          )}
          <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-semibold whitespace-nowrap">
            {snapshot.phase === 'buy'
              ? `BUY PHASE • R${snapshot.roundNumber}`
              : snapshot.bomb.planted
                ? `SITE ${snapshot.bomb.site} ARMED`
                : `ROUND ${snapshot.roundNumber}`}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-display text-3xl font-bold text-cyan-400 px-2">{snapshot.defenderScore}</span>
          <span className="text-xs text-slate-400">({defenders.filter((p) => p.alive).length})</span>
          <span className="text-xs font-bold text-cyan-400">DEF</span>
        </div>
      </div>

      {/* CLUTCH / STREAK BADGES */}
      {(isLastStanding || (localPlayer && localPlayer.streak >= 2)) && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 flex items-center gap-2">
          {isLastStanding && (
            <div className="bg-rose-950/90 border border-rose-500/60 px-4 py-1 rounded-xl text-xs font-display font-bold tracking-widest text-rose-200 animate-pulse">
              LAST AGENT STANDING
            </div>
          )}
          {localPlayer && localPlayer.streak >= 2 && (
            <div className="bg-amber-950/90 border border-amber-500/60 px-3 py-1 rounded-xl text-xs font-bold text-amber-300 flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" /> {localPlayer.streak}x SYNDICATE STREAK (+${localPlayer.bounty} BOUNTY)
            </div>
          )}
        </div>
      )}

      {/* MINIMAP TOP-LEFT */}
      <div className="fixed top-3 left-3 bg-slate-950/90 border border-slate-800 rounded-2xl p-2 shadow-xl">
        <canvas ref={minimapRef} width={168} height={184} className="rounded-xl" />
        <div className="text-[10px] text-center text-slate-400 mt-1 font-mono">{map.name}</div>
      </div>

      {/* KILL FEED TOP-RIGHT */}
      <div className="fixed top-3 right-3 space-y-1.5 w-72">
        {killFeed.slice(0, 5).map((kf) => (
          <div
            key={kf.id}
            className="bg-slate-950/90 border border-slate-800 px-3 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2"
          >
            <span className={`truncate ${kf.killerTeam === 'attackers' ? 'text-rose-400 font-bold' : 'text-cyan-400 font-bold'}`}>
              {kf.killerName}
            </span>
            <span className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0">
              [{WEAPONS[kf.weaponId]?.name || kf.weaponId}]
              {kf.headshot && <Crosshair className="w-3 h-3 text-rose-500" />}
            </span>
            <span className={`truncate ${kf.victimTeam === 'attackers' ? 'text-rose-300 font-bold' : 'text-cyan-300 font-bold'}`}>
              {kf.victimName}
            </span>
          </div>
        ))}
      </div>

      {/* PLANT / DEFUSE PROGRESS BAR WITH 50% HALF-DEFUSE MARKER */}
      {localPlayer && (localPlayer.plantingProgress > 0 || localPlayer.defusingProgress > 0) && (
        <div className="fixed bottom-36 left-1/2 -translate-x-1/2 w-80 bg-slate-950/95 border border-cyan-500/50 rounded-xl p-3">
          <div className="text-xs font-bold text-center text-white mb-1.5">
            {localPlayer.plantingProgress > 0
              ? 'PLANTING BOMB...'
              : snapshot.bomb.halfDefused
                ? 'DEFUSING BOMB (HALFWAY SAVED)...'
                : 'DEFUSING BOMB...'}
          </div>
          <div className="relative h-2.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 to-rose-500 transition-all duration-75"
              style={{
                width: `${Math.round(Math.max(localPlayer.plantingProgress, localPlayer.defusingProgress) * 100)}%`,
              }}
            />
            {localPlayer.defusingProgress > 0 && (
              <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-amber-300" />
            )}
          </div>
        </div>
      )}

      {localPlayer && !localPlayer.alive && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 bg-slate-950/90 border border-rose-500/40 px-5 py-2 rounded-xl text-xs text-rose-300 flex items-center gap-2">
          <Skull className="w-4 h-4 shrink-0" /> ELIMINATED — SPECTATING TEAMMATES (PRESS SPACE TO CYCLE)
        </div>
      )}

      {/* BOTTOM HUD */}
      {localPlayer && (
        <div className="fixed bottom-4 left-4 right-4 flex flex-wrap items-end justify-between gap-3">
          <div className="bg-slate-950/90 border border-slate-800 rounded-2xl px-4 py-2.5 flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Heart className="w-5 h-5 text-rose-500 shrink-0" />
              <div>
                <div className="text-[10px] text-slate-400 uppercase">HEALTH</div>
                <div className="font-display text-3xl font-bold text-white leading-none">{localPlayer.hp}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 border-l border-slate-800 pl-4">
              <Shield className="w-5 h-5 text-cyan-400 shrink-0" />
              <div>
                <div className="text-[10px] text-slate-400 uppercase">ARMOR</div>
                <div className="font-display text-3xl font-bold text-cyan-300 leading-none">
                  {localPlayer.armor + localPlayer.shieldHp}
                </div>
              </div>
            </div>
            <div className="border-l border-slate-800 pl-4">
              <div className="text-[10px] text-slate-400 uppercase">CREDITS</div>
              <div className="font-mono text-xl font-bold text-amber-300">${localPlayer.credits}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {localPlayer.hasBomb && (
              <div className="bg-rose-950/95 border border-rose-500/60 px-3.5 py-2 rounded-xl text-xs font-bold text-rose-200 flex items-center gap-2 whitespace-nowrap">
                <Bomb className="w-4 h-4 shrink-0 text-rose-400" /> CARRIER (Hold E on Site)
              </div>
            )}
            {localOp.abilities.map((ab) => {
              const charges = localPlayer.abilityCharges[ab.id] || 0;
              return (
                <div
                  key={ab.id}
                  className={`bg-slate-950/90 border px-3.5 py-2 rounded-xl text-center min-w-[128px] ${
                    charges > 0 ? 'border-cyan-500/50 text-white' : 'border-slate-800 text-slate-500'
                  }`}
                >
                  <div className="text-[10px] font-mono text-cyan-300">[{ab.key}] x{charges}</div>
                  <div className="text-xs font-semibold whitespace-nowrap">{ab.name}</div>
                </div>
              );
            })}
          </div>

          <div className="bg-slate-950/90 border border-slate-800 rounded-2xl px-4 py-2.5 text-right min-w-[210px]">
            <div className="text-xs font-semibold text-cyan-300 uppercase tracking-wider">
              {activeWeapon.name} {localPlayer.reloadingUntil > now ? '• RELOADING' : ''}
            </div>
            <div className="font-display text-3xl font-bold text-white leading-tight">
              {activeWeapon.slot === 'melee' ? 'MELEE' : `${activeAmmo?.mag ?? 0} / ${activeAmmo?.reserve ?? 0}`}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
              [B] BUY • [R] RELOAD • [Z] PING • [Y] INSPECT
            </div>
          </div>
        </div>
      )}

      {/* IN-GAME CHAT BOX */}
      <div className="fixed bottom-28 left-4 w-80 space-y-1.5">
        <div className="space-y-1 max-h-36 overflow-hidden">
          {chatMessages.slice(-6).map((m) => (
            <div key={m.id} className="bg-slate-950/80 px-2.5 py-1 rounded text-xs">
              <span className="text-slate-400 mr-1">[{m.channel.toUpperCase()}]</span>
              <span className={m.team === 'attackers' ? 'text-rose-400 font-semibold' : m.team === 'defenders' ? 'text-cyan-400 font-semibold' : 'text-amber-400 font-semibold'}>
                {m.senderName}:{' '}
              </span>
              <span className="text-slate-100">{m.text}</span>
            </div>
          ))}
        </div>
        {chatOpen && (
          <div className="pointer-events-auto bg-slate-950/95 border border-cyan-500/40 rounded-xl p-2 space-y-2">
            <div className="flex gap-1 text-[10px]">
              {['Need Backup!', 'Rush A!', 'Rush B!', 'Rotate!'].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendRadio(q)}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300"
                >
                  {q}
                </button>
              ))}
            </div>
            <form onSubmit={sendChat} className="flex gap-1.5">
              <input
                autoFocus
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={chatTeamOnly ? 'Team chat...' : 'All chat...'}
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white outline-none"
              />
              <button type="submit" className="px-2.5 py-1 rounded bg-cyan-600 text-white">
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* POINTER LOCK OR FALLBACK AIM INDICATOR */}
      {!pointerLocked && !buyOpen && !pauseOpen && !chatOpen && snapshot.phase !== 'round_end' && snapshot.phase !== 'match_end' && (
        fallbackLookActive ? (
          <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 bg-slate-950/85 border border-cyan-500/40 text-cyan-200 px-4 py-1.5 rounded-xl text-[11px]">
            Hold Right-Click + Move Mouse (or Arrow Keys) to aim • Left-Click to fire
          </div>
        ) : (
          <div
            onClick={onResumeLock}
            className="pointer-events-auto fixed top-20 left-1/2 -translate-x-1/2 bg-rose-600/90 hover:bg-rose-500 text-white px-5 py-2 rounded-xl font-display font-bold tracking-wider cursor-pointer shadow-lg"
          >
            CLICK ANYWHERE TO LOCK MOUSE & AIM
          </div>
        )
      )}

      {/* BUY MENU (B) — clean, spacious, zero overlapping labels or clipped lists */}
      {buyOpen && localPlayer && (
        <div className="pointer-events-auto fixed inset-0 bg-slate-950/80 backdrop-blur-md z-40 flex items-center justify-center p-4">
          <div className="max-w-6xl w-full bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <ShoppingBag className="w-6 h-6 text-cyan-400 shrink-0" />
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">TACTICAL ARMORY</h2>
                  <p className="text-xs text-slate-400">
                    {snapshot.phase === 'buy' ? 'Buy Phase Active — Purchase weapons, armor & abilities' : 'Buy Phase Closed'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <span className="font-mono text-2xl font-bold text-amber-300">${localPlayer.credits}</span>
                <button
                  onClick={() => {
                    setBuyOpen(false);
                    onResumeLock();
                  }}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white"
                >
                  CLOSE [B]
                </button>
              </div>
            </div>

            {buyError && (
              <div className="text-xs text-rose-400 bg-rose-950/60 border border-rose-500/40 px-3 py-2 rounded-lg">
                {buyError}
              </div>
            )}

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-start">
              {/* Sidearms */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">PISTOLS</h4>
                {WEAPON_LIST.filter((w) => w.category === 'pistol').map((w) => (
                  <button
                    key={w.id}
                    disabled={snapshot.phase !== 'buy' || localPlayer.credits < w.cost}
                    onClick={() => buyItem('weapon', w.id)}
                    className="w-full p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-left disabled:opacity-40"
                  >
                    <div className="flex items-center justify-between gap-2 font-bold text-xs sm:text-sm text-white">
                      <span className="truncate">{w.name}</span>
                      <span className="text-amber-300 shrink-0 font-mono">${w.cost}</span>
                    </div>
                    <div className="text-[10px] text-slate-400">{w.damageHead} HS • {w.magSize} rnds</div>
                  </button>
                ))}
              </div>

              {/* SMGs & Shotguns */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">SMGs & SHOTGUNS</h4>
                {WEAPON_LIST.filter((w) => w.category === 'smg' || w.category === 'shotgun').map((w) => (
                  <button
                    key={w.id}
                    disabled={snapshot.phase !== 'buy' || localPlayer.credits < w.cost}
                    onClick={() => buyItem('weapon', w.id)}
                    className="w-full p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-left disabled:opacity-40"
                  >
                    <div className="flex items-center justify-between gap-2 font-bold text-xs sm:text-sm text-white">
                      <span className="truncate">{w.name}</span>
                      <span className="text-amber-300 shrink-0 font-mono">${w.cost}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 uppercase">{w.category} • {w.rpm} RPM</div>
                  </button>
                ))}
              </div>

              {/* Rifles, Snipers & LMGs (full visible column, zero clipping) */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">RIFLES / SNIPERS / LMG</h4>
                <div className="space-y-1.5">
                  {WEAPON_LIST.filter((w) => w.category === 'rifle' || w.category === 'sniper' || w.category === 'lmg').map((w) => (
                    <button
                      key={w.id}
                      disabled={snapshot.phase !== 'buy' || localPlayer.credits < w.cost}
                      onClick={() => buyItem('weapon', w.id)}
                      className={`w-full p-2 rounded-xl border text-left disabled:opacity-40 ${
                        w.id === 'phantom' || w.id === 'vandal'
                          ? 'bg-slate-900 hover:bg-slate-800 border-cyan-500/40'
                          : 'bg-slate-900 hover:bg-slate-800 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold text-xs sm:text-sm text-white">
                        <span className="truncate">{w.name}</span>
                        <span className="text-amber-300 shrink-0 font-mono">${w.cost}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{w.damageHead} HS • {w.damageBody} Body</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Armor & Abilities */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">ARMOR & ABILITIES</h4>
                <button
                  disabled={snapshot.phase !== 'buy' || localPlayer.armor >= 25 || localPlayer.credits < 400}
                  onClick={() => buyItem('armor', 'light')}
                  className="w-full p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-left disabled:opacity-40"
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-xs sm:text-sm text-cyan-300">
                    <span className="truncate">Light Shields (+25)</span>
                    <span className="text-amber-300 shrink-0 font-mono">$400</span>
                  </div>
                </button>
                <button
                  disabled={snapshot.phase !== 'buy' || localPlayer.armor >= 50 || localPlayer.credits < (localPlayer.armor === 25 ? 600 : 1000)}
                  onClick={() => buyItem('armor', 'heavy')}
                  className="w-full p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-left disabled:opacity-40"
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-xs sm:text-sm text-cyan-300">
                    <span className="truncate">Heavy Shields (+50)</span>
                    <span className="text-amber-300 shrink-0 font-mono">${localPlayer.armor === 25 ? 600 : 1000}</span>
                  </div>
                </button>

                <div className="pt-1 space-y-2">
                  {localOp.abilities.map((ab) => {
                    const count = localPlayer.abilityCharges[ab.id] || 0;
                    return (
                      <button
                        key={ab.id}
                        disabled={snapshot.phase !== 'buy' || count >= ab.maxCharges || localPlayer.credits < ab.cost}
                        onClick={() => buyItem('ability', ab.id)}
                        className="w-full p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-left disabled:opacity-40"
                      >
                        <div className="flex items-center justify-between gap-2 font-bold text-xs sm:text-sm text-white">
                          <span className="truncate">[{ab.key}] {ab.name}</span>
                          <span className="text-amber-300 shrink-0 font-mono">${ab.cost}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">Charges: {count}/{ab.maxCharges}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SCOREBOARD (TAB) */}
      {scoreboardOpen && (
        <div className="pointer-events-auto fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-40 flex items-center justify-center p-6">
          <div className="max-w-4xl w-full bg-slate-950 border border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-bold text-white">
                SCOREBOARD • {map.name} (ATK {snapshot.attackerScore} — {snapshot.defenderScore} DEF)
              </h3>
              <span className="text-xs text-slate-400">Release TAB to close</span>
            </div>
            {(['attackers', 'defenders'] as const).map((team) => {
              const list = snapshot.players.filter((p) => p.team === team);
              return (
                <div key={team} className="bg-slate-900/70 rounded-xl overflow-hidden border border-slate-800">
                  <div className={`px-4 py-2 text-xs font-bold uppercase ${team === 'attackers' ? 'bg-rose-950/60 text-rose-300' : 'bg-cyan-950/60 text-cyan-300'}`}>
                    {team} ({list.length}/5)
                  </div>
                  <table className="w-full text-xs">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="text-left px-4 py-2">PLAYER</th>
                        <th>K</th>
                        <th>D</th>
                        <th>A</th>
                        <th>MVP</th>
                        <th>CREDITS</th>
                        <th>PING</th>
                        <th>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="text-center py-3 text-slate-500 italic">
                            No agents assigned to {team}
                          </td>
                        </tr>
                      ) : (
                        list.map((p: PlayerMatchState) => (
                          <tr key={p.userId} className="border-b border-slate-800/50 text-center">
                            <td className="text-left px-4 py-2 font-semibold text-white">
                              {p.username}{' '}
                              <span className="text-[10px] text-slate-400">({OPERATOR_MAP[p.operatorId]?.name})</span>
                              {!p.connected && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                                  DISCONNECTED
                                </span>
                              )}
                              {p.bounty > 0 && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                  ${p.bounty}
                                </span>
                              )}
                            </td>
                            <td className="font-mono text-emerald-400">{p.kills}</td>
                            <td className="font-mono text-rose-400">{p.deaths}</td>
                            <td className="font-mono text-slate-300">{p.assists}</td>
                            <td className="font-mono text-amber-300">{p.mvps}</td>
                            <td className="font-mono text-amber-200">${p.credits}</td>
                            <td className="font-mono text-cyan-300">{p.ping}ms</td>
                            <td className="py-1 flex items-center justify-center gap-1">
                              {p.userId === localUserId ? (
                                <span className="text-[10px] text-cyan-400 font-bold">YOU</span>
                              ) : (
                                <>
                                  <button
                                    onClick={() => {
                                      const next = new Set(mutedIds);
                                      if (next.has(p.userId)) next.delete(p.userId);
                                      else next.add(p.userId);
                                      setMutedIds(next);
                                    }}
                                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                                    title="Mute Player"
                                  >
                                    <VolumeX className={`w-3.5 h-3.5 ${mutedIds.has(p.userId) ? 'text-rose-400' : ''}`} />
                                  </button>
                                  <button
                                    onClick={() => socket.emit('chat_message', { channel: 'team', text: `Reported ${p.username}` })}
                                    className="p-1 rounded bg-slate-800 hover:bg-rose-900 text-slate-300"
                                    title="Report Player"
                                  >
                                    <Flag className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {snapshot.phase === 'round_end' && (
        <div className="fixed top-28 left-1/2 -translate-x-1/2 bg-slate-950/95 border border-amber-400/50 px-10 py-5 rounded-2xl text-center shadow-2xl">
          <div className="text-xs uppercase tracking-[0.3em] text-amber-300">ROUND {snapshot.roundNumber} COMPLETE</div>
          <div className={`font-display text-4xl font-bold mt-1 ${snapshot.roundWinner === 'attackers' ? 'text-rose-400' : 'text-cyan-400'}`}>
            {snapshot.roundWinner?.toUpperCase()} WIN
          </div>
          <div className="text-sm text-slate-300 mt-1">{snapshot.roundEndReason}</div>
        </div>
      )}

      {snapshot.phase === 'match_end' && (
        <div className="pointer-events-auto fixed inset-0 bg-slate-950/90 backdrop-blur-md z-50 flex items-center justify-center p-6">
          <div className="max-w-2xl w-full bg-slate-950 border border-amber-500/40 rounded-2xl p-8 text-center space-y-5">
            <Award className="w-12 h-12 text-amber-400 mx-auto" />
            <h2 className="font-display text-5xl font-bold text-white">
              {snapshot.matchWinner === localPlayer?.team ? 'VICTORY' : 'DEFEAT'}
            </h2>
            <div className="text-xl font-mono text-cyan-300">
              ATTACKERS {snapshot.attackerScore} — {snapshot.defenderScore} DEFENDERS
            </div>
            <div className="bg-slate-900 rounded-xl p-4 text-left space-y-2 max-h-60 overflow-y-auto">
              {snapshot.players
                .slice()
                .sort((a, b) => b.kills - a.kills)
                .map((p) => (
                  <div key={p.userId} className="flex justify-between text-sm border-b border-slate-800 pb-1.5">
                    <span className="font-semibold text-white">{p.username}</span>
                    <span className="font-mono text-slate-300">
                      {p.kills}K / {p.deaths}D / {p.assists}A • {p.mvps} MVP
                    </span>
                  </div>
                ))}
            </div>
            <button
              onClick={onLeaveMatch}
              className="px-8 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 font-display text-xl font-bold text-white"
            >
              RETURN TO MAIN MENU
            </button>
          </div>
        </div>
      )}

      {pauseOpen && (
        <div className="pointer-events-auto fixed inset-0 bg-slate-950/85 backdrop-blur-md z-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-950 border border-slate-800 rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-bold text-white">MATCH SETTINGS</h3>
            <label className="block text-xs text-slate-300">
              Mouse Sensitivity ({settings.sensitivity.toFixed(2)})
              <input
                type="range"
                min={0.2}
                max={3.0}
                step={0.05}
                value={settings.sensitivity}
                onChange={(e) => onUpdateSettings({ ...settings, sensitivity: Number(e.target.value) })}
                className="w-full accent-rose-500"
              />
            </label>
            <label className="block text-xs text-slate-300">
              Graphics Quality
              <select
                value={settings.quality}
                onChange={(e) => onUpdateSettings({ ...settings, quality: e.target.value as any })}
                className="w-full mt-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
              >
                <option value="low">Low (Max FPS)</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="ultra">Ultra</option>
              </select>
            </label>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => {
                  setPauseOpen(false);
                  onResumeLock();
                }}
                className="flex-1 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 font-bold text-white"
              >
                Resume Match
              </button>
              <button
                onClick={onLeaveMatch}
                className="px-4 py-2.5 rounded-xl bg-rose-950 hover:bg-rose-900 border border-rose-500/40 text-rose-300 font-bold flex items-center gap-1.5"
              >
                <LogOut className="w-4 h-4" /> Leave
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
