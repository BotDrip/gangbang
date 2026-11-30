import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Coins,
  Crosshair,
  Hash,
  LogOut,
  Play,
  PlusSquare,
  Settings,
  Shield,
  Sparkles,
  Swords,
  Target,
  User,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  ChatMessage,
  FriendEntry,
  FriendRequestEntry,
  KillFeedEvent,
  MatchHistoryEntry,
  MatchSnapshot,
  RoomInfo,
  UserProfile,
} from '@gang-bang/shared';
import { Socket } from 'socket.io-client';
import { api, checkServerHealth, getStoredToken, setStoredToken } from './services/api.js';
import { connectSocket, disconnectSocket } from './services/socket.js';
import { MenuBackground3D } from './components/MenuBackground3D.js';
import { AuthScreen } from './ui/AuthScreen.js';
import { LobbyView } from './ui/LobbyView.js';
import { MatchHUD } from './ui/MatchHUD.js';
import { PracticeRangeView } from './ui/PracticeRangeView.js';
import {
  CollectionScreen,
  FriendsScreen,
  OperatorsScreen,
  ProfileScreen,
  SettingsScreen,
} from './ui/MetaScreens.js';
import { FPSGameEngine, GameSettings } from './game/FPSGameEngine.js';
import { soundEngine } from './audio/SoundEngine.js';

type ActiveTab = 'play' | 'collection' | 'operators' | 'friends' | 'profile' | 'settings';

const DEFAULT_SETTINGS: GameSettings = {
  sensitivity: 1.0,
  adsSensitivity: 0.65,
  fov: 80,
  quality: 'high',
  crosshairColor: '#00f5d4',
  crosshairSize: 4,
};

const DEFAULT_VOLUMES = { master: 0.7, sfx: 0.85, music: 0.35, ui: 0.65 };

export function App() {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [inventory, setInventory] = useState<{ ownedSkins: string[]; equippedSkins: Record<string, string> }>({
    ownedSkins: [],
    equippedSkins: {},
  });
  const [selectedOperator, setSelectedOperator] = useState('vortex');
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestEntry[]>([]);
  const [matchHistory, setMatchHistory] = useState<MatchHistoryEntry[]>([]);

  const [activeTab, setActiveTab] = useState<ActiveTab>('play');
  const [practiceOpen, setPracticeOpen] = useState(false);

  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [menuError, setMenuError] = useState<string | null>(null);
  const [reconnectCode, setReconnectCode] = useState<string | null>(null);
  const [pendingInvite, setPendingInvite] = useState<{ roomCode: string; fromUsername: string } | null>(null);

  // In-Match state
  const [inMatch, setInMatch] = useState(false);
  const [snapshot, setSnapshot] = useState<MatchSnapshot | null>(null);
  const [localYaw, setLocalYaw] = useState(0);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [fallbackLookActive, setFallbackLookActive] = useState(false);
  const [buyOpen, setBuyOpen] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatTeamOnly, setChatTeamOnly] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [killFeed, setKillFeed] = useState<KillFeedEvent[]>([]);
  const [hitMarker, setHitMarker] = useState<{ headshot: boolean; killed: boolean; at: number } | null>(null);
  const [damageFlashAt, setDamageFlashAt] = useState(0);

  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [volumes, setVolumes] = useState(DEFAULT_VOLUMES);
  const [serverStatus, setServerStatus] = useState<'online' | 'waking' | 'reconnecting' | 'restarting' | 'offline'>('online');
  const [serverLatencyMs, setServerLatencyMs] = useState<number | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const roomRef = useRef<RoomInfo | null>(null);
  roomRef.current = room;
  const wasInterruptedRef = useRef(false);
  const gameMountRef = useRef<HTMLDivElement>(null);
  const gameEngineRef = useRef<FPSGameEngine | null>(null);

  const refreshSocialAndProfile = useCallback(async () => {
    if (!getStoredToken()) return;
    setServerStatus((prev) => (prev === 'online' ? 'online' : 'waking'));
    try {
      const [profRes, frRes, mRes] = await Promise.all([
        api.getProfile(),
        api.getFriends(),
        api.getMatches(),
      ]);
      setProfile(profRes.profile);
      setInventory(profRes.inventory);
      setSelectedOperator(profRes.selectedOperator);
      setFriends(frRes.friends);
      setFriendRequests(frRes.incomingRequests);
      setMatchHistory(mRes.matches);
      setServerStatus('online');
    } catch (err: any) {
      if (err?.status === 401) {
        setStoredToken(null);
        setToken(null);
        setProfile(null);
      } else {
        setServerStatus('waking');
      }
    }
  }, []);

  useEffect(() => {
    if (token && !profile) {
      refreshSocialAndProfile();
      const retryId = setInterval(() => {
        if (!profile) refreshSocialAndProfile();
      }, 6000);
      return () => clearInterval(retryId);
    }
  }, [token, profile, refreshSocialAndProfile]);

  // Ambient menu music lifecycle
  useEffect(() => {
    if (profile && !inMatch && !practiceOpen) {
      soundEngine.setVolumes(volumes.master, volumes.sfx, volumes.music, volumes.ui);
      const onFirstClick = () => {
        soundEngine.startAmbientMusic();
        window.removeEventListener('pointerdown', onFirstClick);
      };
      window.addEventListener('pointerdown', onFirstClick);
      return () => {
        window.removeEventListener('pointerdown', onFirstClick);
      };
    } else {
      soundEngine.stopAmbientMusic();
    }
  }, [profile, inMatch, practiceOpen]);

  // Connect WebSocket once authenticated
  useEffect(() => {
    if (!token || !profile) return;
    const sock = connectSocket(token);
    socketRef.current = sock;

    sock.on('connect', () => {
      setServerStatus('online');
      setMenuError(null);
      // Automatically rejoin active room after a server restart or connection drop
      if (wasInterruptedRef.current && roomRef.current?.roomCode) {
        wasInterruptedRef.current = false;
        sock.emit('join_room', { roomCode: roomRef.current.roomCode }, (res: any) => {
          if (res?.ok && res.room) {
            setRoom(res.room);
          } else {
            setRoom(null);
            setInMatch(false);
            setMenuError(res?.error || 'Match ended while disconnected.');
          }
        });
      }
    });
    sock.on('disconnect', () => {
      wasInterruptedRef.current = true;
      setServerStatus((prev) => (prev === 'restarting' ? 'restarting' : 'reconnecting'));
    });
    sock.on('connect_error', () => {
      wasInterruptedRef.current = true;
      setServerStatus((prev) => (prev === 'restarting' ? 'restarting' : 'waking'));
    });
    sock.on('server_restarting', () => {
      wasInterruptedRef.current = true;
      setServerStatus('restarting');
    });

    sock.on('room_updated', (info: RoomInfo) => {
      setRoom(info);
    });
    sock.on('active_room_available', (data: { roomCode: string }) => {
      setReconnectCode(data.roomCode);
    });
    sock.on('lobby_invite', (inv: { roomCode: string; fromUsername: string }) => {
      setPendingInvite(inv);
    });
    sock.on('kicked_from_room', (data: { reason: string }) => {
      setRoom(null);
      setInMatch(false);
      setMenuError(data.reason || 'Removed from room');
    });
    sock.on('match_started', () => {
      setInMatch(true);
      setKillFeed([]);
      setChatMessages([]);
      setBuyOpen(false);
      setPauseOpen(false);
      soundEngine.stopAmbientMusic();
    });
    sock.on('round_started', () => {
      soundEngine.playRoundBanner();
    });
    sock.on('round_ended', (data: { winner: string }) => {
      const localTeam = snapshot?.players.find((p) => p.userId === profile.id)?.team;
      soundEngine.playRoundBanner(localTeam ? data.winner === localTeam : undefined);
    });
    sock.on('match_snapshot', (snap: MatchSnapshot) => {
      gameEngineRef.current?.onSnapshot(snap);
      setSnapshot(snap);
    });
    sock.on('shot_fired', (data) => {
      gameEngineRef.current?.onShotFired(data);
    });
    sock.on('hit_confirm', (data: { headshot: boolean; killed: boolean }) => {
      soundEngine.playHitmarker(data.headshot, data.killed);
      setHitMarker({ headshot: data.headshot, killed: data.killed, at: Date.now() });
    });
    sock.on('damage_taken', () => {
      setDamageFlashAt(Date.now());
    });
    sock.on('kill_feed', (kf: KillFeedEvent) => {
      setKillFeed((prev) => [kf, ...prev].slice(0, 8));
    });
    sock.on('bomb_event', (ev: { type: string }) => {
      if (ev.type === 'exploded') soundEngine.playExplosion();
      else if (ev.type === 'planted') soundEngine.playBombBeep(true);
    });
    sock.on('chat_message', (msg: ChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-40), msg]);
    });
    sock.on('match_ended', () => {
      refreshSocialAndProfile();
    });

    const pingInterval = setInterval(() => {
      if (sock.connected) {
        const t0 = Date.now();
        sock.emit('ping_check', t0, () => {
          setServerLatencyMs(Math.max(1, Date.now() - t0));
        });
      } else {
        checkServerHealth(15000).then((h) => {
          if (h.ok) setServerStatus('online');
          else if (h.waking) setServerStatus('waking');
          else setServerStatus((prev) => (prev === 'restarting' ? 'restarting' : 'offline'));
        });
      }
    }, 4000);

    return () => {
      clearInterval(pingInterval);
      disconnectSocket();
      socketRef.current = null;
    };
  }, [token, profile?.id, refreshSocialAndProfile]);

  useEffect(() => {
    if (!inMatch || !room || !profile || !socketRef.current || !gameMountRef.current) return;

    const engine = new FPSGameEngine(
      gameMountRef.current,
      socketRef.current,
      profile.id,
      room.settings.mapId,
      settings,
      {
        onPointerLockChange: (locked, fallback) => {
          setPointerLocked(locked);
          setFallbackLookActive(fallback);
        },
        onToggleBuyMenu: () => setBuyOpen((prev) => !prev),
        onToggleScoreboard: (open) => setScoreboardOpen(open),
        onTogglePause: () => {
          setBuyOpen((b) => {
            if (b) return false;
            setPauseOpen((p) => !p);
            return false;
          });
        },
        onOpenChat: (teamOnly) => {
          setChatTeamOnly(teamOnly);
          setChatOpen(true);
        },
        onSnapshot: (snap, yaw) => {
          setSnapshot(snap);
          setLocalYaw(yaw);
        },
      }
    );
    gameEngineRef.current = engine;

    return () => {
      engine.dispose();
      gameEngineRef.current = null;
    };
  }, [inMatch, room?.roomCode, room?.settings.mapId, profile?.id]);

  useEffect(() => {
    gameEngineRef.current?.applyQualitySettings(settings);
  }, [settings]);

  useEffect(() => {
    gameEngineRef.current?.setPaused(buyOpen || pauseOpen || chatOpen);
  }, [buyOpen, pauseOpen, chatOpen]);

  const handleCreatePrivateMatch = (mapId: 'neon_city' | 'desert_fortress' | 'industrial_complex' = 'neon_city') => {
    setMenuError(null);
    soundEngine.playUiClick(820);
    socketRef.current?.emit('create_room', { mode: 'custom', mapId, roundsToWin: 13 }, (res: any) => {
      if (!res?.ok) setMenuError(res?.error || 'Could not create room');
      else {
        setChatMessages([]);
        setRoom(res.room);
      }
    });
  };

  const handleQueueMatch = (mode: 'competitive' | 'unrated') => {
    setMenuError(null);
    soundEngine.playUiClick(860);
    socketRef.current?.emit('queue_match', { mode }, (res: any) => {
      if (!res?.ok) setMenuError(res?.error || 'Matchmaking failed');
      else {
        setChatMessages([]);
        setRoom(res.room);
      }
    });
  };

  const handleJoinCode = (codeOverride?: string) => {
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    setMenuError(null);
    soundEngine.playUiClick();
    socketRef.current?.emit('join_room', { roomCode: code }, (res: any) => {
      if (!res?.ok) setMenuError(res?.error || 'Invalid room code');
      else {
        setChatMessages([]);
        setReconnectCode(null);
        setPendingInvite(null);
        setRoom(res.room);
      }
    });
  };

  const handleLeaveRoom = () => {
    socketRef.current?.emit('leave_room');
    setRoom(null);
    setInMatch(false);
    setSnapshot(null);
    refreshSocialAndProfile();
  };

  if (practiceOpen) {
    return (
      <PracticeRangeView
        sensitivity={settings.sensitivity}
        equippedSkins={inventory.equippedSkins}
        onExit={() => setPracticeOpen(false)}
      />
    );
  }

  if (!token || !profile) {
    return (
      <>
        <MenuBackground3D />
        <AuthScreen
          onAuthenticated={(data) => {
            setToken(data.token);
            setProfile(data.profile);
            setInventory(data.inventory);
            setSelectedOperator(data.selectedOperator);
          }}
          onPlayOfflinePractice={() => setPracticeOpen(true)}
        />
      </>
    );
  }

  if (inMatch && room) {
    return (
      <div className="relative w-screen h-screen overflow-hidden bg-black">
        <div ref={gameMountRef} className="w-full h-full" />
        <MatchHUD
          room={room}
          snapshot={snapshot}
          localYaw={localYaw}
          localUserId={profile.id}
          socket={socketRef.current!}
          pointerLocked={pointerLocked}
          fallbackLookActive={fallbackLookActive}
          serverStatus={serverStatus}
          buyOpen={buyOpen}
          setBuyOpen={setBuyOpen}
          scoreboardOpen={scoreboardOpen}
          pauseOpen={pauseOpen}
          setPauseOpen={setPauseOpen}
          chatOpen={chatOpen}
          chatTeamOnly={chatTeamOnly}
          setChatOpen={setChatOpen}
          chatMessages={chatMessages}
          killFeed={killFeed}
          hitMarker={hitMarker}
          damageFlashAt={damageFlashAt}
          settings={settings}
          onUpdateSettings={setSettings}
          onResumeLock={() => gameEngineRef.current?.requestPointerLock()}
          onLeaveMatch={handleLeaveRoom}
        />
      </div>
    );
  }

  const navItems = [
    { id: 'play', label: 'PLAY', icon: Play },
    { id: 'operators', label: 'OPERATORS', icon: Shield },
    { id: 'collection', label: 'COLLECTION', icon: Sparkles },
    { id: 'friends', label: 'FRIENDS', icon: Users },
    { id: 'profile', label: 'PROFILE', icon: User },
    { id: 'settings', label: 'SETTINGS', icon: Settings },
  ] as const;

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      <MenuBackground3D />

      {/* Top Navigation Bar — compact, zero overflow at 860px & 1280px+ */}
      <header className="bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80 px-3 sm:px-5 py-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 max-w-[1440px] mx-auto">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 cursor-pointer shrink-0" onClick={() => setActiveTab('play')}>
              <div className="p-1.5 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-400">
                <Crosshair className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <span className="font-display text-xl sm:text-2xl font-bold tracking-wider text-white whitespace-nowrap">
                GANG BANG
              </span>
            </div>

            {!room && (
              <nav className="hidden lg:flex items-center gap-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        soundEngine.playUiClick();
                        setActiveTab(item.id);
                        if (item.id === 'friends' || item.id === 'profile') refreshSocialAndProfile();
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-display font-bold tracking-wider flex items-center gap-1 whitespace-nowrap transition ${
                        activeTab === item.id
                          ? 'bg-rose-600 text-white shadow'
                          : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" /> {item.label}
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-mono whitespace-nowrap ${
                serverStatus === 'online'
                  ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-950/60 border-amber-500/40 text-amber-200 animate-pulse'
              }`}
              title="Live Multiplayer Server Status"
            >
              {serverStatus === 'online' ? (
                <>
                  <Wifi className="w-3 h-3 shrink-0" />
                  <span>{serverLatencyMs !== null ? `${serverLatencyMs}ms` : 'ONLINE'}</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3 h-3 shrink-0" />
                  <span>
                    {serverStatus === 'restarting'
                      ? 'RESTARTING'
                      : serverStatus === 'waking'
                        ? 'WAKING (20-50s)'
                        : serverStatus === 'reconnecting'
                          ? 'RECONNECTING'
                          : 'OFFLINE'}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 bg-slate-900 border border-amber-500/30 px-2.5 py-1 rounded-xl text-[11px] font-mono text-amber-300 whitespace-nowrap">
              <Coins className="w-3.5 h-3.5 shrink-0" /> {profile.currency.toLocaleString()} GB
            </div>
            <div className="bg-slate-900 border border-slate-800 px-2.5 py-1 rounded-xl text-[11px] flex items-center gap-1.5 whitespace-nowrap">
              <Award className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="font-bold text-white max-w-[100px] truncate">{profile.username}</span>
              <span className="text-slate-400">L{profile.level}</span>
            </div>
            <button
              onClick={() => {
                soundEngine.stopAmbientMusic();
                disconnectSocket();
                setStoredToken(null);
                setToken(null);
                setProfile(null);
                setRoom(null);
              }}
              title="Sign Out"
              className="p-1.5 sm:p-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-800 text-slate-300 hover:text-rose-300 shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Responsive Sub-Nav for narrow viewports (<1024px) */}
        {!room && (
          <nav className="flex lg:hidden items-center gap-1 mt-2 overflow-x-auto pb-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    setActiveTab(item.id);
                    if (item.id === 'friends' || item.id === 'profile') refreshSocialAndProfile();
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-bold tracking-wider flex items-center gap-1 whitespace-nowrap transition ${
                    activeTab === item.id
                      ? 'bg-rose-600 text-white shadow'
                      : 'text-slate-300 bg-slate-900/70 hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" /> {item.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {serverStatus !== 'online' && !room && (
        <div className="bg-amber-950/90 border-b border-amber-500/50 px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-amber-200 font-semibold">
            {serverStatus === 'restarting'
              ? 'Multiplayer server is restarting. Reconnecting automatically...'
              : serverStatus === 'waking'
                ? 'Multiplayer server is waking from Render free sleep (~20–50s). Solo Practice Range is ready anytime.'
                : 'Multiplayer server is currently unreachable. Solo Practice Range remains playable offline.'}
          </span>
          <button
            onClick={() => setPracticeOpen(true)}
            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
          >
            Launch Offline Practice Range
          </button>
        </div>
      )}

      {pendingInvite && !room && (
        <div className="bg-cyan-950/90 border-b border-cyan-500/50 px-6 py-2 flex items-center justify-between text-xs shrink-0">
          <span className="text-cyan-200 font-semibold">
            {pendingInvite.fromUsername} invited you to join Lobby <strong className="font-mono">{pendingInvite.roomCode}</strong>
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => handleJoinCode(pendingInvite.roomCode)}
              className="px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-bold"
            >
              Accept & Join
            </button>
            <button onClick={() => setPendingInvite(null)} className="px-2 py-1 text-slate-300">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-hidden">
        {room ? (
          <LobbyView
            room={room}
            localUserId={profile.id}
            socket={socketRef.current!}
            friends={friends}
            chatMessages={chatMessages}
            onLeave={handleLeaveRoom}
          />
        ) : activeTab === 'play' ? (
          <div className="max-w-7xl mx-auto p-4 sm:p-6 h-full overflow-y-auto flex flex-col justify-start lg:justify-center gap-5">
            {reconnectCode && (
              <div className="bg-amber-950/70 border border-amber-500/50 rounded-2xl p-4 flex items-center justify-between">
                <div className="text-sm text-amber-200">
                  Active match slot detected for room <strong className="font-mono">{reconnectCode}</strong>
                </div>
                <button
                  onClick={() => handleJoinCode(reconnectCode)}
                  className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs"
                >
                  RECONNECT TO MATCH
                </button>
              </div>
            )}

            {menuError && (
              <div className="bg-rose-950/75 border border-rose-500/50 text-rose-200 px-4 py-3 rounded-xl text-sm">
                {menuError}
              </div>
            )}

            <div className="grid lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-slate-950/80 backdrop-blur-md border border-rose-500/30 rounded-2xl p-6 space-y-4">
                  <div className="text-xs font-mono uppercase tracking-[0.25em] text-cyan-400">
                    COMPETITIVE TACTICAL SHOOTER • 5v5
                  </div>
                  <h1 className="font-display text-4xl sm:text-5xl font-bold text-white leading-none">
                    ENTER THE ARENA
                  </h1>
                  <p className="text-sm text-slate-300 max-w-xl">
                    Server-authoritative 5v5 bomb defusal across Neon City, Desert Fortress, and Industrial Complex.
                    Create a private lobby with a 6-character code or queue competitive matchmaking.
                  </p>

                  <div className="grid sm:grid-cols-2 gap-3 pt-1">
                    <button
                      onClick={() => handleQueueMatch('competitive')}
                      className="p-4 rounded-2xl bg-gradient-to-br from-rose-600 to-rose-700 hover:from-rose-500 hover:to-rose-600 text-left shadow-lg shadow-rose-600/25 transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-2xl font-bold text-white">COMPETITIVE</span>
                        <Swords className="w-5 h-5 text-rose-200" />
                      </div>
                      <div className="text-xs text-rose-100/80 mt-1">5v5 Ranked • First to 13 • MMR Active</div>
                    </button>

                    <button
                      onClick={() => handleQueueMatch('unrated')}
                      className="p-4 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-left transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-2xl font-bold text-cyan-300">UNRATED 5v5</span>
                        <Play className="w-5 h-5 text-cyan-300" />
                      </div>
                      <div className="text-xs text-slate-400 mt-1">5v5 Casual • First to 7 • Full Economy</div>
                    </button>
                  </div>
                </div>

                <button
                  onClick={() => {
                    soundEngine.playUiClick();
                    setPracticeOpen(true);
                  }}
                  className="w-full bg-slate-950/80 hover:bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-5 flex items-center justify-between gap-4 transition text-left"
                >
                  <div className="flex items-center gap-4">
                    <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-400 shrink-0">
                      <Target className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="font-display text-xl sm:text-2xl font-bold text-white">PRACTICE RANGE & AIM TRAINING</div>
                      <div className="text-xs text-slate-400">
                        Solo 3D shooting range with moving bots, recoil board & all 18 weapons
                      </div>
                    </div>
                  </div>
                  <span className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shrink-0">LAUNCH</span>
                </button>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="bg-slate-950/85 backdrop-blur-md border border-slate-800 rounded-2xl p-6 space-y-4">
                  <h3 className="font-display text-2xl font-bold text-white flex items-center gap-2">
                    <PlusSquare className="w-5 h-5 text-rose-400" /> CREATE PRIVATE MATCH
                  </h3>
                  <p className="text-xs text-slate-400">
                    Generate an instant 6-character room code to invite up to 9 friends (5v5 max).
                  </p>
                  <button
                    onClick={() => handleCreatePrivateMatch('neon_city')}
                    className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 font-display text-lg font-bold tracking-wider text-white shadow-lg shadow-rose-600/20"
                  >
                    CREATE PRIVATE LOBBY
                  </button>
                </div>

                <div className="bg-slate-950/85 backdrop-blur-md border border-slate-800 rounded-2xl p-6 space-y-4">
                  <h3 className="font-display text-2xl font-bold text-white flex items-center gap-2">
                    <Hash className="w-5 h-5 text-cyan-400" /> JOIN MATCH BY CODE
                  </h3>
                  <p className="text-xs text-slate-400">
                    Paste or type a 6-character room code shared by your lobby host.
                  </p>
                  <div className="flex gap-2">
                    <input
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                      placeholder="e.g. X7K9P2"
                      maxLength={6}
                      className="flex-1 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-xl px-4 py-2.5 font-mono text-lg tracking-[0.25em] uppercase text-white outline-none"
                    />
                    <button
                      onClick={() => handleJoinCode()}
                      className="px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 font-display text-lg font-bold text-white"
                    >
                      JOIN
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'collection' ? (
          <CollectionScreen
            profile={profile}
            ownedSkins={inventory.ownedSkins}
            equippedSkins={inventory.equippedSkins}
            onBuySkin={async (skinId) => {
              const res = await api.buySkin(skinId);
              setInventory(res.inventory);
              setProfile((p) => (p ? { ...p, currency: res.currency } : p));
            }}
            onEquipSkin={async (weaponId, skinId) => {
              const res = await api.equipSkin(weaponId, skinId);
              setInventory(res.inventory);
            }}
          />
        ) : activeTab === 'operators' ? (
          <OperatorsScreen
            selectedOperator={selectedOperator}
            onSelectOperator={async (id) => {
              setSelectedOperator(id);
              await api.setOperator(id);
            }}
          />
        ) : activeTab === 'friends' ? (
          <FriendsScreen
            friends={friends}
            requests={friendRequests}
            onSendRequest={async (uname) => {
              try {
                await api.sendFriendRequest(uname);
                await refreshSocialAndProfile();
                return null;
              } catch (err: any) {
                return err.message;
              }
            }}
            onAccept={async (id) => {
              await api.acceptFriendRequest(id);
              await refreshSocialAndProfile();
            }}
            onDecline={async (id) => {
              await api.declineFriendRequest(id);
              await refreshSocialAndProfile();
            }}
            onJoinFriendRoom={(code) => handleJoinCode(code)}
          />
        ) : activeTab === 'profile' ? (
          <ProfileScreen profile={profile} matches={matchHistory} />
        ) : (
          <SettingsScreen
            settings={settings}
            volumes={volumes}
            onUpdateSettings={setSettings}
            onUpdateVolumes={setVolumes}
            onResetDefaults={() => {
              setSettings(DEFAULT_SETTINGS);
              setVolumes(DEFAULT_VOLUMES);
              soundEngine.setVolumes(
                DEFAULT_VOLUMES.master,
                DEFAULT_VOLUMES.sfx,
                DEFAULT_VOLUMES.music,
                DEFAULT_VOLUMES.ui
              );
            }}
          />
        )}
      </main>
    </div>
  );
}

export default App;
