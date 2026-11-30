import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  LogOut,
  MapPin,
  Play,
  Send,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ChatMessage,
  FriendEntry,
  LobbyPlayer,
  MAP_LIST,
  OPERATORS,
  OPERATOR_MAP,
  RoomInfo,
  Team,
} from '@gang-bang/shared';
import { Socket } from 'socket.io-client';
import { soundEngine } from '../audio/SoundEngine.js';

interface LobbyViewProps {
  room: RoomInfo;
  localUserId: string;
  socket: Socket;
  friends: FriendEntry[];
  chatMessages: ChatMessage[];
  onLeave: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  room,
  localUserId,
  socket,
  friends,
  chatMessages,
  onLeave,
}) => {
  const [copied, setCopied] = useState(false);
  const [chatText, setChatText] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isHost = room.hostId === localUserId;
  const localPlayer = room.players.find((p) => p.userId === localUserId);
  const attackers = room.players.filter((p) => p.team === 'attackers');
  const defenders = room.players.filter((p) => p.team === 'defenders');

  const copyCode = () => {
    navigator.clipboard?.writeText(room.roomCode);
    setCopied(true);
    soundEngine.playUiClick(880);
    setTimeout(() => setCopied(false), 1800);
  };

  const switchTeam = (team: Team) => {
    soundEngine.playUiClick();
    socket.emit('switch_team', { team }, (res: any) => {
      if (!res?.ok) setErrorMsg(res?.error || 'Could not switch team');
      else setErrorMsg(null);
    });
  };

  const startMatch = () => {
    soundEngine.playUiClick(920);
    socket.emit('start_match', (res: any) => {
      if (!res?.ok) setErrorMsg(res?.error || 'Unable to start match');
    });
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    socket.emit('chat_message', { channel: 'lobby', text: chatText });
    setChatText('');
  };

  const renderSlotList = (team: Team, list: LobbyPlayer[]) => {
    const isAtk = team === 'attackers';
    const slots = Array.from({ length: 5 }, (_, idx) => list[idx] || null);
    return (
      <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <div>
            <h3
              className={`font-display text-xl font-bold tracking-wider ${
                isAtk ? 'text-rose-400' : 'text-cyan-400'
              }`}
            >
              {isAtk ? 'ATTACKERS' : 'DEFENDERS'} ({list.length}/5)
            </h3>
            <p className="text-[11px] text-slate-400">
              {isAtk ? 'Plant bomb & secure site' : 'Prevent plant & defuse'}
            </p>
          </div>
          {localPlayer?.team !== team && (
            <button
              onClick={() => switchTeam(team)}
              disabled={list.length >= 5}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-40 transition"
            >
              Join Team
            </button>
          )}
        </div>

        {slots.map((p, idx) =>
          p ? (
            <div
              key={p.userId}
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl border ${
                p.userId === localUserId
                  ? 'bg-slate-900 border-cyan-500/40'
                  : 'bg-slate-900/60 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: p.connected ? '#22c55e' : '#ef4444' }}
                  title={p.connected ? 'Connected' : 'Disconnected'}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-sm text-white truncate">{p.username}</span>
                    {p.isHost && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-2">
                    <span>LVL {p.level}</span>
                    <span>•</span>
                    <span className="text-cyan-300">{OPERATOR_MAP[p.operatorId]?.name || 'VORTEX'}</span>
                    <span>•</span>
                    <span>{p.rank}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!p.connected && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                    OFFLINE
                  </span>
                )}
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    p.ready ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {p.ready ? 'READY' : 'WAIT'}
                </span>
                {isHost && p.userId !== localUserId && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => socket.emit('transfer_host', { targetUserId: p.userId })}
                      title="Make Host"
                      className="p-1.5 rounded bg-slate-800 hover:bg-amber-500/20 text-amber-400"
                    >
                      <Crown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => socket.emit('kick_player', { targetUserId: p.userId })}
                      title="Kick Player"
                      className="p-1.5 rounded bg-slate-800 hover:bg-rose-500/20 text-rose-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              key={`empty_${team}_${idx}`}
              className="px-3 py-1.5 rounded-xl border border-dashed border-slate-800/80 text-xs text-slate-600 flex items-center justify-between"
            >
              <span>Open Slot {idx + 1}</span>
              <span>MAX 5</span>
            </div>
          )
        )}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto p-6 h-full overflow-y-auto space-y-5">
      {/* Top Room Header */}
      <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-widest text-rose-400 font-semibold">
            {room.settings.mode.toUpperCase()} MATCH LOBBY • {room.players.length}/10 PLAYERS
          </div>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-slate-400 text-sm">ROOM CODE:</span>
            <span className="font-mono text-2xl font-bold tracking-[0.25em] text-cyan-300 bg-slate-900 px-4 py-1 rounded-xl border border-cyan-500/40">
              {room.roomCode}
            </span>
            <button
              onClick={copyCode}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-semibold flex items-center gap-1.5 text-white transition"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied!' : 'Copy Code'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setInviteOpen(!inviteOpen)}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-semibold flex items-center gap-2 text-cyan-300 border border-cyan-500/30"
          >
            <UserPlus className="w-4 h-4" /> Invite Friends
          </button>
          <button
            onClick={() => {
              soundEngine.playUiClick();
              socket.emit('toggle_ready');
            }}
            className={`px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition ${
              localPlayer?.ready
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <UserCheck className="w-4 h-4" /> {localPlayer?.ready ? 'Ready' : 'Ready Up'}
          </button>
          {isHost && (
            <button
              onClick={startMatch}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 font-display text-lg font-bold tracking-wider uppercase text-white shadow-lg shadow-rose-600/30 flex items-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" /> Start Match
            </button>
          )}
          <button
            onClick={onLeave}
            className="px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 text-sm flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4" /> Leave
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-950/70 border border-rose-500/50 text-rose-200 px-4 py-2.5 rounded-xl text-sm flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" /> {errorMsg}
        </div>
      )}

      {inviteOpen && (
        <div className="bg-slate-950/90 border border-cyan-500/30 rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-display font-bold text-lg text-cyan-300 flex items-center gap-2">
              <Users className="w-4 h-4" /> INVITE ONLINE FRIENDS
            </h4>
            <button onClick={() => setInviteOpen(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          {friends.length === 0 ? (
            <p className="text-xs text-slate-400">Add friends from the Friends tab, or share room code {room.roomCode} directly.</p>
          ) : (
            <div className="grid sm:grid-cols-3 gap-2">
              {friends.map((f) => (
                <div key={f.userId} className="flex items-center justify-between bg-slate-900 px-3 py-2 rounded-xl border border-slate-800">
                  <div>
                    <div className="text-sm font-semibold text-white">{f.username}</div>
                    <div className="text-[11px] text-slate-400 capitalize">{f.status.replace('_', ' ')}</div>
                  </div>
                  <button
                    disabled={f.status === 'offline'}
                    onClick={() => socket.emit('invite_friend', { friendUserId: f.userId })}
                    className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Invite
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Teams Grid */}
      <div className="grid md:grid-cols-2 gap-4">
        {renderSlotList('attackers', attackers)}
        {renderSlotList('defenders', defenders)}
      </div>

      {/* Map Voting, Settings & Operator Quick Pick + Lobby Chat */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="font-display font-bold text-lg text-white flex items-center gap-2">
            <MapPin className="w-4 h-4 text-rose-400" /> MAP SELECTION & VOTING
          </h4>
          <div className="space-y-2">
            {MAP_LIST.map((m) => {
              const votes = room.mapVotes[m.id]?.length || 0;
              const active = room.settings.mapId === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    if (isHost) socket.emit('update_room_settings', { mapId: m.id });
                    else socket.emit('vote_map', { mapId: m.id });
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition flex items-center justify-between gap-3 ${
                    active
                      ? 'bg-slate-900 border-cyan-400 text-white'
                      : 'bg-slate-900/50 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-display font-bold text-base">{m.name}</div>
                    <div className="text-[11px] text-slate-400 truncate">{m.subtitle}</div>
                  </div>
                  <div className="text-xs font-mono text-cyan-300 shrink-0">{votes > 0 ? `${votes} votes` : active ? 'ACTIVE' : 'Vote'}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="font-display font-bold text-lg text-white">MATCH RULES & OPERATOR</h4>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <label className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block mb-1">Rounds To Win</span>
              <select
                disabled={!isHost}
                value={room.settings.roundsToWin}
                onChange={(e) => socket.emit('update_room_settings', { roundsToWin: Number(e.target.value) })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
              >
                <option value={5}>Swiftplay (5)</option>
                <option value={7}>Unrated (7)</option>
                <option value={13}>Competitive (13)</option>
              </select>
            </label>
            <label className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
              <span className="text-slate-400 block mb-1">Buy Phase (sec)</span>
              <select
                disabled={!isHost}
                value={room.settings.buyTimeSec}
                onChange={(e) => socket.emit('update_room_settings', { buyTimeSec: Number(e.target.value) })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
              >
                <option value={10}>10s Fast</option>
                <option value={20}>20s Standard</option>
                <option value={30}>30s Tactical</option>
              </select>
            </label>
          </div>
          <div>
            <span className="text-xs text-slate-400 block mb-1.5">Your Operator</span>
            <div className="grid grid-cols-4 gap-1.5">
              {OPERATORS.map((op) => (
                <button
                  key={op.id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    socket.emit('select_operator', { operatorId: op.id });
                  }}
                  className={`py-1.5 px-1 rounded-lg text-[11px] font-bold border transition ${
                    localPlayer?.operatorId === op.id
                      ? 'bg-slate-800 border-cyan-400 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {op.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex flex-col h-64">
          <h4 className="font-display font-bold text-lg text-white mb-2">LOBBY CHAT</h4>
          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 text-xs">
            {chatMessages.map((m) => (
              <div key={m.id} className="leading-snug">
                <span
                  className={
                    m.team === 'system'
                      ? 'text-amber-400 font-semibold'
                      : m.team === 'attackers'
                        ? 'text-rose-400 font-semibold'
                        : 'text-cyan-400 font-semibold'
                  }
                >
                  {m.senderName}:{' '}
                </span>
                <span className="text-slate-200">{m.text}</span>
              </div>
            ))}
          </div>
          <form onSubmit={sendChat} className="mt-2 flex gap-2">
            <input
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Message lobby..."
              className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
