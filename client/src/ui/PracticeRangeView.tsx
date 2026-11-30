import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Crosshair, RotateCcw, SlidersHorizontal, Target } from 'lucide-react';
import { WEAPON_LIST } from '@gang-bang/shared';
import { PracticeRangeEngine, RangeDifficulty, RangeStats } from '../game/PracticeRangeEngine.js';
import { soundEngine } from '../audio/SoundEngine.js';

interface PracticeRangeViewProps {
  sensitivity: number;
  equippedSkins: Record<string, string>;
  onExit: () => void;
}

export const PracticeRangeView: React.FC<PracticeRangeViewProps> = ({
  sensitivity,
  equippedSkins,
  onExit,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PracticeRangeEngine | null>(null);
  const [weaponId, setWeaponId] = useState('phantom');
  const [difficulty, setDifficulty] = useState<RangeDifficulty>('medium');
  const [arsenalOpen, setArsenalOpen] = useState(true);
  const [locked, setLocked] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [stats, setStats] = useState<RangeStats>({
    shotsFired: 0,
    hits: 0,
    headshots: 0,
    targetsEliminated: 0,
    lastDamage: 0,
    lastZone: '-',
    mag: 30,
    maxMag: 30,
  });

  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new PracticeRangeEngine(mountRef.current, sensitivity, equippedSkins, (st, isLocked, fb) => {
      setStats(st);
      setLocked(isLocked);
      setFallbackMode(fb);
      if (isLocked) setArsenalOpen(false);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [sensitivity, equippedSkins]);

  useEffect(() => {
    engineRef.current?.setPaused(arsenalOpen);
  }, [arsenalOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyB') {
        e.preventDefault();
        setArsenalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selectWeapon = (id: string) => {
    soundEngine.playUiClick();
    setWeaponId(id);
    engineRef.current?.setWeapon(id, equippedSkins[id]);
  };

  const changeDiff = (d: RangeDifficulty) => {
    soundEngine.playUiClick();
    setDifficulty(d);
    engineRef.current?.setDifficulty(d);
  };

  const handleResumeAiming = () => {
    soundEngine.playUiClick(840);
    setArsenalOpen(false);
    engineRef.current?.requestLock();
  };

  const accuracy = stats.shotsFired > 0 ? Math.round((stats.hits / stats.shotsFired) * 100) : 0;
  const hsRate = stats.hits > 0 ? Math.round((stats.headshots / stats.hits) * 100) : 0;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-black">
      <div ref={mountRef} className="w-full h-full" />

      {/* Center Crosshair */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
        <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />
      </div>

      {/* Top HUD */}
      <div className="fixed top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-20">
        <div className="pointer-events-auto flex items-center gap-2 bg-slate-950/90 border border-slate-800 px-3.5 py-2 rounded-xl">
          <button
            onClick={onExit}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Exit Range
          </button>
          <button
            onClick={() => setArsenalOpen((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-xs font-semibold text-cyan-300 flex items-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Arsenal [B]
          </button>
          <div className="hidden sm:flex text-sm font-display font-bold tracking-wider text-cyan-300 items-center gap-1.5 pl-1">
            <Target className="w-4 h-4" /> PRACTICE RANGE
          </div>
        </div>

        <div className="flex items-center gap-4 bg-slate-950/90 border border-slate-800 px-4 py-2 rounded-xl text-xs font-mono">
          <div>
            KILLS <span className="text-emerald-400 font-bold text-sm">{stats.targetsEliminated}</span>
          </div>
          <div>
            ACC <span className="text-cyan-300 font-bold text-sm">{accuracy}%</span>
          </div>
          <div>
            HS% <span className="text-rose-400 font-bold text-sm">{hsRate}%</span>
          </div>
          <div>
            LAST HIT{' '}
            <span className="text-amber-300 font-bold text-sm">
              {stats.lastDamage} ({stats.lastZone})
            </span>
          </div>
          <button
            onClick={() => engineRef.current?.resetStats()}
            className="pointer-events-auto p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            title="Reset Stats"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {fallbackMode && !arsenalOpen && !locked && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 bg-slate-950/85 border border-cyan-500/40 px-4 py-1.5 rounded-xl text-[11px] text-cyan-200">
          Fallback Aim Active: Hold Right-Click + Move Mouse (or Arrow Keys) to aim, Left-Click to fire
        </div>
      )}

      {/* Bottom Ammo */}
      <div className="fixed bottom-6 right-8 bg-slate-950/90 border border-slate-800 px-5 py-3 rounded-xl pointer-events-none">
        <div className="text-[11px] text-slate-400 uppercase tracking-wider">MAGAZINE</div>
        <div className="font-display text-3xl font-bold text-white">
          {stats.mag} <span className="text-slate-500 text-xl">/ ∞</span>
        </div>
      </div>

      {/* Arsenal Selection Modal (never softlocks, always has Exit Range + Resume Aiming) */}
      {arsenalOpen && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 z-30">
          <div className="max-w-4xl w-full bg-slate-950 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">PRACTICE RANGE ARSENAL</h2>
                <p className="text-xs text-slate-400">
                  Select weapon & bot difficulty, then click Resume Aiming. Press B or ESC anytime to reopen.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onExit}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" /> EXIT RANGE
                </button>
                <button
                  onClick={handleResumeAiming}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-bold tracking-wider flex items-center gap-2"
                >
                  <Crosshair className="w-4 h-4" /> RESUME AIMING
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 mr-2">TARGET DIFFICULTY:</span>
              {(['easy', 'medium', 'hard'] as RangeDifficulty[]).map((d) => (
                <button
                  key={d}
                  onClick={() => changeDiff(d)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase ${
                    difficulty === d ? 'bg-cyan-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 overflow-y-auto pr-1 py-1">
              {WEAPON_LIST.map((w) => (
                <button
                  key={w.id}
                  onClick={() => selectWeapon(w.id)}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    weaponId === w.id
                      ? 'bg-slate-800 border-cyan-400 text-white'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="font-display font-bold text-sm truncate">{w.name}</div>
                  <div className="text-[10px] uppercase text-slate-400">
                    {w.category} • {w.damageHead} HS
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
