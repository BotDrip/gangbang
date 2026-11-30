import React, { useCallback, useEffect, useState } from 'react';
import {
  Crosshair,
  Loader2,
  LogIn,
  RefreshCw,
  Shield,
  Target,
  UserPlus,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { api, checkServerHealth, setStoredToken } from '../services/api.js';
import { soundEngine } from '../audio/SoundEngine.js';

interface AuthScreenProps {
  onAuthenticated: (data: {
    token: string;
    profile: any;
    inventory: { ownedSkins: string[]; equippedSkins: Record<string, string> };
    selectedOperator: string;
  }) => void;
  onPlayOfflinePractice: () => void;
}

type ServerProbeState = 'checking' | 'waking' | 'online' | 'offline';

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated, onPlayOfflinePractice }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverState, setServerState] = useState<ServerProbeState>('checking');
  const [latencyMs, setLatencyMs] = useState<number | undefined>();

  const runProbe = useCallback(async () => {
    setServerState((prev) => (prev === 'online' ? 'online' : 'checking'));
    let done = false;
    const wakeHintTimer = setTimeout(() => {
      if (!done) setServerState((prev) => (prev === 'online' ? 'online' : 'waking'));
    }, 2200);

    const h = await checkServerHealth(45000);
    done = true;
    clearTimeout(wakeHintTimer);

    if (h.ok) {
      setServerState('online');
      setLatencyMs(h.latencyMs);
    } else if (h.waking) {
      setServerState('waking');
      setLatencyMs(undefined);
    } else {
      setServerState('offline');
      setLatencyMs(undefined);
    }
  }, []);

  useEffect(() => {
    runProbe();
    const id = setInterval(() => {
      runProbe();
    }, 15000);
    return () => clearInterval(id);
  }, [runProbe]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    soundEngine.playUiClick();
    try {
      const res =
        mode === 'login'
          ? await api.login(username, password)
          : await api.register(username, password);
      setStoredToken(res.token);
      setServerState('online');
      onAuthenticated(res);
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    setError(null);
    setLoading(true);
    soundEngine.playUiClick(780);
    try {
      const res = await api.guest(username || undefined);
      setStoredToken(res.token);
      setServerState('online');
      onAuthenticated(res);
    } catch (err: any) {
      setError(err.message || 'Could not start guest session');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-slate-950/90 backdrop-blur-xl border border-rose-500/30 rounded-2xl p-7 shadow-2xl shadow-rose-950/30">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-400">
              <Crosshair className="w-7 h-7" />
            </div>
            <div>
              <h1 className="font-display text-4xl font-bold tracking-wider text-white leading-none">
                GANG BANG
              </h1>
              <p className="text-xs uppercase tracking-[0.22em] text-cyan-400 mt-1">
                5v5 Tactical Multiplayer FPS
              </p>
            </div>
          </div>
        </div>

        {/* Real Multiplayer Server Status with Render Free Sleep/Wake Explanation */}
        <div
          className={`mt-3 px-3 py-2.5 rounded-xl border text-xs space-y-1 ${
            serverState === 'offline'
              ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
              : serverState === 'waking' || serverState === 'checking'
                ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                : 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              {serverState === 'offline' ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : serverState === 'waking' || serverState === 'checking' ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <Wifi className="w-3.5 h-3.5 shrink-0" />
              )}
              {serverState === 'online'
                ? 'Multiplayer Server Online'
                : serverState === 'waking'
                  ? 'Waking Multiplayer Server...'
                  : serverState === 'checking'
                    ? 'Connecting to Server...'
                    : 'Multiplayer Server Offline'}
            </span>
            {serverState === 'online' && latencyMs !== undefined ? (
              <span className="font-mono text-[11px]">{latencyMs}ms</span>
            ) : serverState === 'offline' ? (
              <button
                type="button"
                onClick={runProbe}
                className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-[11px] text-white flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Retry
              </button>
            ) : null}
          </div>
          {(serverState === 'waking' || serverState === 'offline') && (
            <p className="text-[11px] opacity-85 leading-snug">
              {serverState === 'waking'
                ? 'Render free servers sleep when inactive and take ~20–50s to wake. You can warm up in Practice Range while it boots.'
                : 'Backend could not be reached. Click Retry to wake the server, or play Practice Range offline below.'}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 my-5 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              soundEngine.playUiClick();
            }}
            className={`py-2 rounded-lg text-sm font-semibold transition flex items-center justify-center gap-1.5 ${
              mode === 'login' ? 'bg-rose-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <LogIn className="w-4 h-4" /> Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              soundEngine.playUiClick();
            }}
            className={`py-2 rounded-lg text-sm font-semibold transition flex items-center justify-center gap-1.5 ${
              mode === 'register' ? 'bg-rose-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <UserPlus className="w-4 h-4" /> Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Callsign / Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. GhostOperator"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 outline-none text-white"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 4 characters"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 outline-none text-white"
              required
            />
          </div>

          {error && (
            <div className="text-sm text-rose-400 bg-rose-950/50 border border-rose-500/40 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || serverState === 'offline'}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 font-display text-lg font-bold tracking-wider uppercase text-white shadow-lg shadow-rose-600/25 transition disabled:opacity-45"
          >
            {loading
              ? serverState === 'waking'
                ? 'WAKING SERVER (20-50s)...'
                : 'CONNECTING...'
              : mode === 'login'
                ? 'DEPLOY TO LOBBY'
                : 'REGISTER & DEPLOY'}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-xs text-slate-500 uppercase tracking-wider">
          <div className="h-px flex-1 bg-slate-800" />
          OR PLAY NOW
          <div className="h-px flex-1 bg-slate-800" />
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleGuest}
            disabled={loading || serverState === 'offline'}
            className="w-full py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-cyan-500/30 text-cyan-300 font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-45"
          >
            <Zap className="w-4 h-4" /> Quick Play as Guest Agent
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              onPlayOfflinePractice();
            }}
            className="w-full py-2.5 rounded-xl bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-500/40 text-emerald-300 font-semibold text-sm flex items-center justify-center gap-2 transition"
          >
            <Target className="w-4 h-4" /> Offline Solo Practice Range (Works Without Server)
          </button>
        </div>

        <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-slate-500">
          <Shield className="w-3.5 h-3.5 text-emerald-400" />
          Server-Authoritative Combat • Real-Time 5v5 WebSockets
        </div>
      </div>
    </div>
  );
};
