import React, { useState } from 'react';
import {
  Award,
  Check,
  Coins,
  Crosshair,
  Keyboard,
  RotateCcw,
  Shield,
  ShoppingCart,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import {
  FriendEntry,
  FriendRequestEntry,
  MatchHistoryEntry,
  OPERATORS,
  SKINS,
  SKIN_TIER_COLORS,
  UserProfile,
  WEAPONS,
  WEAPON_LIST,
  WeaponCategory,
  getLevelFromXp,
  getRankInfo,
} from '@gang-bang/shared';
import { ThreePreview } from '../components/ThreePreview.js';
import { GameSettings } from '../game/FPSGameEngine.js';
import { soundEngine } from '../audio/SoundEngine.js';

// --- INVENTORY & SKIN COLLECTION ---
export const CollectionScreen: React.FC<{
  profile: UserProfile;
  ownedSkins: string[];
  equippedSkins: Record<string, string>;
  onBuySkin: (skinId: string) => Promise<void>;
  onEquipSkin: (weaponId: string, skinId: string | null) => Promise<void>;
}> = ({ profile, ownedSkins, equippedSkins, onBuySkin, onEquipSkin }) => {
  const [selectedWeaponId, setSelectedWeaponId] = useState('phantom');
  const [weaponCat, setWeaponCat] = useState<WeaponCategory | 'all'>('all');
  const [inspectSkinId, setInspectSkinId] = useState<string | undefined>(equippedSkins.phantom || 'neon_dragon');
  const [tab, setTab] = useState<'armory' | 'featured'>('armory');
  const [busy, setBusy] = useState(false);

  const filteredWeapons =
    weaponCat === 'all' ? WEAPON_LIST : WEAPON_LIST.filter((w) => w.category === weaponCat);

  const compatibleSkins = SKINS.filter(
    (s) => s.weaponIds.includes('all') || s.weaponIds.includes(selectedWeaponId)
  );
  const featuredSkins = SKINS.filter((s) => s.featured);
  const activeInspect = SKINS.find((s) => s.id === inspectSkinId);

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-4 h-full overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">COLLECTION & COSMETIC STORE</h2>
          <p className="text-xs text-slate-400">
            18 Original Tactical Skins • 6 Rarity Tiers • Drag 3D Preview to Inspect 360°
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-slate-900 border border-amber-500/40 px-3.5 py-2 rounded-xl flex items-center gap-2 text-amber-300 font-mono text-xs sm:text-sm font-bold">
            <Coins className="w-4 h-4" /> {profile.currency.toLocaleString()} GB
          </div>
          <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800">
            <button
              onClick={() => setTab('armory')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold ${
                tab === 'armory' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Weapon Armory
            </button>
            <button
              onClick={() => setTab('featured')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 ${
                tab === 'featured' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Featured Store
            </button>
          </div>
        </div>
      </div>

      {tab === 'featured' ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {featuredSkins.map((skin) => {
            const owned = ownedSkins.includes(skin.id);
            const previewWeapon = skin.weaponIds.includes('all') ? 'phantom' : skin.weaponIds[0];
            return (
              <div
                key={skin.id}
                className="bg-slate-950/90 border border-slate-800 rounded-2xl overflow-hidden flex flex-col"
              >
                <div className="h-44 bg-gradient-to-b from-slate-800/50 to-slate-950 relative">
                  <ThreePreview mode="weapon" weaponId={previewWeapon} skinId={skin.id} />
                  <span
                    className="absolute top-3 left-3 text-[10px] font-bold uppercase px-2 py-0.5 rounded"
                    style={{ backgroundColor: `${SKIN_TIER_COLORS[skin.tier]}33`, color: SKIN_TIER_COLORS[skin.tier] }}
                  >
                    {skin.tier}
                  </span>
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <h4 className="font-display text-xl font-bold text-white">{skin.name}</h4>
                    <p className="text-xs text-slate-400 mt-1">{skin.description}</p>
                    <div className="text-[11px] text-cyan-300 mt-2">
                      Weapons: {skin.weaponIds.map((id) => WEAPONS[id]?.name || id).join(', ')}
                    </div>
                  </div>
                  <button
                    disabled={owned || busy || profile.currency < skin.priceCredits}
                    onClick={async () => {
                      setBusy(true);
                      soundEngine.playBuySound();
                      await onBuySkin(skin.id);
                      setBusy(false);
                    }}
                    className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 ${
                      owned
                        ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40'
                    }`}
                  >
                    {owned ? (
                      <>
                        <Check className="w-4 h-4" /> OWNED IN COLLECTION
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="w-4 h-4" /> UNLOCK FOR {skin.priceCredits} GB
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-4 items-start">
          {/* Compact Categorized Weapon Selector */}
          <div className="lg:col-span-4 bg-slate-950/85 border border-slate-800 rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-wrap gap-1">
              {(['all', 'rifle', 'pistol', 'smg', 'shotgun', 'sniper', 'lmg', 'melee'] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setWeaponCat(cat)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase ${
                    weaponCat === cat ? 'bg-cyan-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5 max-h-[380px] overflow-y-auto pr-1">
              {filteredWeapons.map((w) => (
                <button
                  key={w.id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    setSelectedWeaponId(w.id);
                    setInspectSkinId(equippedSkins[w.id]);
                  }}
                  className={`text-left px-2.5 py-2 rounded-xl border text-xs transition ${
                    selectedWeaponId === w.id
                      ? 'bg-slate-800 border-cyan-400 text-white'
                      : 'bg-slate-900/50 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="font-semibold truncate">{w.name}</div>
                  <div className="text-[10px] uppercase text-slate-400">{w.category}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 3D Inspection Stage (always prioritized near top on smaller viewports) */}
          <div className="lg:col-span-4 order-first lg:order-none bg-slate-950/85 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-2xl font-bold text-white truncate">
                  {WEAPONS[selectedWeaponId]?.name}
                </h3>
                {activeInspect && (
                  <span
                    className="text-[11px] font-bold uppercase px-2 py-0.5 rounded shrink-0"
                    style={{
                      backgroundColor: `${SKIN_TIER_COLORS[activeInspect.tier]}25`,
                      color: SKIN_TIER_COLORS[activeInspect.tier],
                    }}
                  >
                    {activeInspect.name}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1 line-clamp-2">{WEAPONS[selectedWeaponId]?.description}</p>
            </div>

            <div className="h-56 sm:h-64 my-2.5 bg-gradient-to-b from-slate-800/45 to-slate-950 rounded-2xl border border-slate-800/80">
              <ThreePreview mode="weapon" weaponId={selectedWeaponId} skinId={inspectSkinId} />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs bg-slate-900 p-2.5 rounded-xl">
              <div>
                <div className="text-slate-400 text-[10px]">HEAD DMG</div>
                <div className="font-mono font-bold text-rose-400">{WEAPONS[selectedWeaponId]?.damageHead}</div>
              </div>
              <div>
                <div className="text-slate-400 text-[10px]">FIRE RATE</div>
                <div className="font-mono font-bold text-cyan-300">{WEAPONS[selectedWeaponId]?.rpm} RPM</div>
              </div>
              <div>
                <div className="text-slate-400 text-[10px]">MAGAZINE</div>
                <div className="font-mono font-bold text-white">{WEAPONS[selectedWeaponId]?.magSize}</div>
              </div>
            </div>
          </div>

          {/* Compatible Skins List */}
          <div className="lg:col-span-4 bg-slate-950/85 border border-slate-800 rounded-2xl p-3.5 space-y-2 max-h-[450px] overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                COMPATIBLE SKINS ({compatibleSkins.length})
              </span>
              {equippedSkins[selectedWeaponId] && (
                <button
                  onClick={() => onEquipSkin(selectedWeaponId, null)}
                  className="text-[11px] text-rose-400 hover:underline"
                >
                  Unequip
                </button>
              )}
            </div>
            {compatibleSkins.map((skin) => {
              const owned = ownedSkins.includes(skin.id);
              const equipped = equippedSkins[selectedWeaponId] === skin.id;
              return (
                <div
                  key={skin.id}
                  onClick={() => setInspectSkinId(skin.id)}
                  className={`p-2.5 rounded-xl border cursor-pointer transition ${
                    inspectSkinId === skin.id
                      ? 'bg-slate-800 border-cyan-400'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-white flex items-center gap-2 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: SKIN_TIER_COLORS[skin.tier] }}
                        />
                        {skin.name}
                      </div>
                      <div className="text-[11px] text-slate-400 capitalize">
                        {skin.tier} {skin.killEffect ? `• ${skin.killEffect} kill FX` : ''}
                      </div>
                    </div>
                    {owned ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          soundEngine.playUiClick(820);
                          onEquipSkin(selectedWeaponId, equipped ? null : skin.id);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-bold shrink-0 ${
                          equipped
                            ? 'bg-emerald-600 text-white'
                            : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                        }`}
                      >
                        {equipped ? 'EQUIPPED' : 'EQUIP'}
                      </button>
                    ) : (
                      <button
                        disabled={busy || profile.currency < skin.priceCredits}
                        onClick={async (e) => {
                          e.stopPropagation();
                          setBusy(true);
                          soundEngine.playBuySound();
                          await onBuySkin(skin.id);
                          setBusy(false);
                        }}
                        className="px-3 py-1 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 shrink-0"
                      >
                        {skin.priceCredits} GB
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// --- OPERATORS GALLERY ---
export const OperatorsScreen: React.FC<{
  selectedOperator: string;
  onSelectOperator: (id: string) => void;
}> = ({ selectedOperator, onSelectOperator }) => {
  const active = OPERATORS.find((o) => o.id === selectedOperator) || OPERATORS[0];

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 h-full overflow-y-auto">
      <div className="mb-4">
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">TACTICAL OPERATORS (8)</h2>
        <p className="text-xs text-slate-400">
          All operators are unlocked for competitive fairness — drag the 3D showcase to inspect armor & silhouettes.
        </p>
      </div>

      <div className="grid md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-4 grid grid-cols-2 gap-2">
          {OPERATORS.map((op) => (
            <button
              key={op.id}
              onClick={() => {
                soundEngine.playUiClick();
                onSelectOperator(op.id);
              }}
              className={`p-3 rounded-2xl border text-left transition ${
                active.id === op.id
                  ? 'bg-slate-800 border-cyan-400 shadow-lg shadow-cyan-500/15'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="font-display text-lg sm:text-xl font-bold text-white">{op.name}</div>
              <div className="text-[11px] uppercase tracking-wider" style={{ color: op.visorColor }}>
                {op.role}
              </div>
            </button>
          ))}
        </div>

        <div className="md:col-span-4 h-72 md:h-96 bg-gradient-to-b from-slate-900/70 to-slate-950/90 border border-slate-800 rounded-2xl">
          <ThreePreview mode="operator" operatorId={active.id} />
        </div>

        <div className="md:col-span-4 bg-slate-950/85 border border-slate-800 rounded-2xl p-5 space-y-3.5">
          <div>
            <div className="text-xs font-mono uppercase tracking-widest" style={{ color: active.visorColor }}>
              {active.role} • {active.codename}
            </div>
            <h3 className="font-display text-3xl font-bold text-white">{active.name}</h3>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5">{active.bio}</p>
          </div>
          <div className="space-y-2">
            {active.abilities.map((ab) => (
              <div key={ab.id} className="bg-slate-900 border border-slate-800 p-3 rounded-xl">
                <div className="flex justify-between text-xs sm:text-sm font-bold text-cyan-300">
                  <span>[{ab.key}] {ab.name}</span>
                  <span className="text-amber-300 font-mono">${ab.cost}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1">{ab.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// --- FRIENDS & SOCIAL ---
export const FriendsScreen: React.FC<{
  friends: FriendEntry[];
  requests: FriendRequestEntry[];
  onSendRequest: (username: string) => Promise<string | null>;
  onAccept: (id: string) => Promise<void>;
  onDecline: (id: string) => Promise<void>;
  onJoinFriendRoom: (roomCode: string) => void;
}> = ({ friends, requests, onSendRequest, onAccept, onDecline, onJoinFriendRoom }) => {
  const [username, setUsername] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = await onSendRequest(username);
    setMsg(err || `Friend request sent to ${username}`);
    if (!err) setUsername('');
  };

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6 h-full overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-bold text-white flex items-center gap-2">
            <Users className="w-7 h-7 text-cyan-400" /> FRIENDS & SQUAD SOCIAL
          </h2>
          <p className="text-xs text-slate-400">Persistent server-backed friends list & direct lobby joining</p>
        </div>

        <form onSubmit={submit} className="flex gap-2">
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Add friend by username..."
            className="bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold flex items-center gap-1.5"
          >
            <UserPlus className="w-4 h-4" /> Add
          </button>
        </form>
      </div>

      {msg && <div className="text-xs bg-slate-900 border border-cyan-500/40 text-cyan-200 px-4 py-2 rounded-xl">{msg}</div>}

      {requests.length > 0 && (
        <div className="bg-slate-950/85 border border-slate-800 rounded-2xl p-4 space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
            INCOMING FRIEND REQUESTS ({requests.length})
          </h4>
          {requests.map((r) => (
            <div key={r.id} className="flex items-center justify-between bg-slate-900 px-4 py-2.5 rounded-xl">
              <span className="font-semibold text-white text-sm">{r.fromUsername}</span>
              <div className="flex gap-2">
                <button
                  onClick={() => onAccept(r.id)}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
                >
                  Accept
                </button>
                <button
                  onClick={() => onDecline(r.id)}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-3">
        {friends.length === 0 ? (
          <div className="col-span-2 bg-slate-950/70 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 text-sm">
            No friends added yet. Search a teammate&apos;s username above to add them!
          </div>
        ) : (
          friends.map((f) => (
            <div
              key={f.userId}
              className="bg-slate-950/85 border border-slate-800 rounded-2xl p-4 flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <span
                  className="w-3 h-3 rounded-full"
                  style={{
                    backgroundColor:
                      f.status === 'offline' ? '#475569' : f.status === 'in_match' ? '#f43f5e' : '#22c55e',
                  }}
                />
                <div>
                  <div className="font-bold text-white">{f.username}</div>
                  <div className="text-xs text-slate-400">
                    LVL {f.level} • {f.rank} • <span className="capitalize">{f.status.replace('_', ' ')}</span>
                  </div>
                </div>
              </div>
              {f.roomCode && f.status === 'in_lobby' && (
                <button
                  onClick={() => onJoinFriendRoom(f.roomCode!)}
                  className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white flex items-center gap-1"
                >
                  <UserCheck className="w-3.5 h-3.5" /> Join Lobby
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

// --- PROFILE & CAREER PROGRESSION ---
export const ProfileScreen: React.FC<{
  profile: UserProfile;
  matches: MatchHistoryEntry[];
}> = ({ profile, matches }) => {
  const lvl = getLevelFromXp(profile.xp);
  const rank = getRankInfo(profile.mmr);
  const kd = profile.deaths > 0 ? (profile.kills / profile.deaths).toFixed(2) : profile.kills.toFixed(2);
  const winRate =
    profile.matchesPlayed > 0 ? Math.round((profile.matchesWon / profile.matchesPlayed) * 100) : 0;
  const hsRate = profile.kills > 0 ? Math.round((profile.headshots / profile.kills) * 100) : 0;

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6 h-full overflow-y-auto">
      <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center border-2"
            style={{ borderColor: rank.color, backgroundColor: `${rank.color}22` }}
          >
            <Award className="w-8 h-8" style={{ color: rank.color }} />
          </div>
          <div>
            <div className="text-xs font-mono text-slate-400">ID: {profile.id}</div>
            <h2 className="font-display text-3xl font-bold text-white">{profile.username}</h2>
            <div className="text-sm font-bold" style={{ color: rank.color }}>
              {rank.name.toUpperCase()} ({profile.mmr} MMR)
            </div>
          </div>
        </div>

        <div className="w-72">
          <div className="flex justify-between text-xs mb-1">
            <span className="font-bold text-cyan-300">LEVEL {lvl.level}</span>
            <span className="font-mono text-slate-400">
              {lvl.currentXp} / {lvl.nextLevelXp} XP
            </span>
          </div>
          <div className="h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 to-rose-500"
              style={{ width: `${Math.min(100, Math.round((lvl.currentXp / lvl.nextLevelXp) * 100))}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'K/D RATIO', val: kd },
          { label: 'WIN RATE', val: `${winRate}%` },
          { label: 'HEADSHOT %', val: `${hsRate}%` },
          { label: 'TOTAL KILLS', val: profile.kills },
          { label: 'FAV WEAPON', val: WEAPONS[profile.favoriteWeapon]?.name || profile.favoriteWeapon },
        ].map((st) => (
          <div key={st.label} className="bg-slate-950/85 border border-slate-800 rounded-2xl p-4 text-center">
            <div className="text-[11px] text-slate-400">{st.label}</div>
            <div className="font-display text-2xl font-bold text-white mt-1">{st.val}</div>
          </div>
        ))}
      </div>

      <div className="bg-slate-950/85 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="font-display text-xl font-bold text-white">RECENT MATCH HISTORY</h3>
        {matches.length === 0 ? (
          <p className="text-xs text-slate-400">Complete a match to record your competitive career history.</p>
        ) : (
          <div className="space-y-2">
            {matches.map((m) => {
              const won = m.playerTeam === m.winnerTeam;
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between bg-slate-900 px-4 py-3 rounded-xl border border-slate-800 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className={`font-bold px-2 py-0.5 rounded ${won ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                      {won ? 'VICTORY' : 'DEFEAT'}
                    </span>
                    <span className="font-bold text-white uppercase">{m.mapId.replace('_', ' ')}</span>
                    <span className="text-slate-400 uppercase">{m.mode}</span>
                  </div>
                  <div className="font-mono text-slate-200">
                    SCORE {m.attackerScore}–{m.defenderScore} • {m.kills}K/{m.deaths}D/{m.assists}A • +{m.xpEarned} XP
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// --- SETTINGS SCREEN ---
export const SettingsScreen: React.FC<{
  settings: GameSettings;
  volumes: { master: number; sfx: number; music: number; ui: number };
  onUpdateSettings: (s: GameSettings) => void;
  onUpdateVolumes: (v: { master: number; sfx: number; music: number; ui: number }) => void;
  onResetDefaults: () => void;
}> = ({ settings, volumes, onUpdateSettings, onUpdateVolumes, onResetDefaults }) => (
  <div className="max-w-4xl mx-auto p-6 space-y-5 h-full overflow-y-auto">
    <div className="flex items-center justify-between">
      <h2 className="font-display text-3xl font-bold text-white">GAME SETTINGS</h2>
      <button
        onClick={() => {
          soundEngine.playUiClick();
          onResetDefaults();
        }}
        className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 flex items-center gap-1.5"
      >
        <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
      </button>
    </div>

    <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-6 space-y-4 text-sm">
      <h4 className="font-display text-lg font-bold text-cyan-300 flex items-center gap-2">
        <Crosshair className="w-4 h-4" /> MOUSE, CAMERA & CROSSHAIR
      </h4>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="text-xs text-slate-400">Sensitivity ({settings.sensitivity.toFixed(2)})</span>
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
        <label className="block">
          <span className="text-xs text-slate-400">ADS Sensitivity Multiplier ({settings.adsSensitivity.toFixed(2)})</span>
          <input
            type="range"
            min={0.3}
            max={1.2}
            step={0.05}
            value={settings.adsSensitivity}
            onChange={(e) => onUpdateSettings({ ...settings, adsSensitivity: Number(e.target.value) })}
            className="w-full accent-rose-500"
          />
        </label>
        <label className="block">
          <span className="text-xs text-slate-400">Field of View ({settings.fov}°)</span>
          <input
            type="range"
            min={65}
            max={105}
            step={1}
            value={settings.fov}
            onChange={(e) => onUpdateSettings({ ...settings, fov: Number(e.target.value) })}
            className="w-full accent-cyan-500"
          />
        </label>
        <label className="block">
          <span className="text-xs text-slate-400">Crosshair Color</span>
          <select
            value={settings.crosshairColor}
            onChange={(e) => onUpdateSettings({ ...settings, crosshairColor: e.target.value })}
            className="w-full mt-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
          >
            <option value="#00f5d4">Cyber Cyan</option>
            <option value="#22c55e">Tactical Green</option>
            <option value="#f43f5e">Crimson Red</option>
            <option value="#ffffff">Pure White</option>
          </select>
        </label>
      </div>
    </div>

    <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-6 space-y-4 text-sm">
      <h4 className="font-display text-lg font-bold text-rose-400 flex items-center gap-2">
        <Volume2 className="w-4 h-4" /> GRAPHICS & AUDIO MIXER
      </h4>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="text-xs text-slate-400">Graphics Quality</span>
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
        <label className="block">
          <span className="text-xs text-slate-400">Master Volume ({Math.round(volumes.master * 100)}%)</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volumes.master}
            onChange={(e) => {
              const next = { ...volumes, master: Number(e.target.value) };
              onUpdateVolumes(next);
              soundEngine.setVolumes(next.master, next.sfx, next.music, next.ui);
            }}
            className="w-full accent-cyan-500"
          />
        </label>
        <label className="block">
          <span className="text-xs text-slate-400">Combat SFX Volume ({Math.round(volumes.sfx * 100)}%)</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volumes.sfx}
            onChange={(e) => {
              const next = { ...volumes, sfx: Number(e.target.value) };
              onUpdateVolumes(next);
              soundEngine.setVolumes(next.master, next.sfx, next.music, next.ui);
            }}
            className="w-full accent-rose-500"
          />
        </label>
        <label className="block">
          <span className="text-xs text-slate-400">Ambient Music Volume ({Math.round(volumes.music * 100)}%)</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volumes.music}
            onChange={(e) => {
              const next = { ...volumes, music: Number(e.target.value) };
              onUpdateVolumes(next);
              soundEngine.setVolumes(next.master, next.sfx, next.music, next.ui);
            }}
            className="w-full accent-cyan-500"
          />
        </label>
      </div>
    </div>

    <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-6 space-y-3 text-xs">
      <h4 className="font-display text-lg font-bold text-amber-300 flex items-center gap-2">
        <Keyboard className="w-4 h-4" /> TACTICAL CONTROLS REFERENCE
      </h4>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-slate-300">
        <div><strong className="text-white">WASD</strong> — Move</div>
        <div><strong className="text-white">Shift / Ctrl</strong> — Walk / Crouch</div>
        <div><strong className="text-white">Space</strong> — Jump / Spectate</div>
        <div><strong className="text-white">LMB / RMB</strong> — Fire / ADS</div>
        <div><strong className="text-white">R / Y</strong> — Reload / Inspect</div>
        <div><strong className="text-white">1 / 2 / 3</strong> — Switch Weapon</div>
        <div><strong className="text-white">Q / C</strong> — Operator Abilities</div>
        <div><strong className="text-white">E / G</strong> — Plant-Defuse / Drop</div>
        <div><strong className="text-white">Z / MMB</strong> — Tactical 3D Ping</div>
        <div><strong className="text-white">B / Tab</strong> — Buy Menu / Scoreboard</div>
        <div><strong className="text-white">Enter / Shift+Enter</strong> — All / Team Chat</div>
        <div><strong className="text-white">Esc</strong> — Settings & Pause</div>
      </div>
    </div>
  </div>
);
