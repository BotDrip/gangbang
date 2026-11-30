import { Vec3 } from '@gang-bang/shared';

class SoundEngineImpl {
  private ctx: AudioContext | null = null;
  private masterVolume = 0.7;
  private sfxVolume = 0.85;
  private musicVolume = 0.35;
  private uiVolume = 0.65;
  private noiseBuffer: AudioBuffer | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 1.5, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public setVolumes(master: number, sfx: number, music: number, ui: number) {
    this.masterVolume = master;
    this.sfxVolume = sfx;
    this.musicVolume = music;
    this.uiVolume = ui;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(
        this.masterVolume * this.musicVolume * 0.14,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  public startAmbientMusic() {
    if (this.musicTimer !== null) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.masterVolume * this.musicVolume * 0.14;
    this.musicGain.connect(ctx.destination);

    // Subtle dark tactical synthwave progression (D minor -> Bb -> C -> A)
    const roots = [73.42, 58.27, 65.41, 55.0];
    const playPad = () => {
      if (!this.ctx || !this.musicGain) return;
      const vol = this.masterVolume * this.musicVolume;
      if (vol <= 0.01) return;
      const now = this.ctx.currentTime;
      const root = roots[this.musicStep % roots.length];
      this.musicStep++;

      [root, root * 1.5, root * 2.0].forEach((freq, idx) => {
        if (!this.ctx || !this.musicGain) return;
        const osc = this.ctx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 340;

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.55 : 0.25, now + 0.6);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.8);

        osc.connect(filter);
        filter.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 2.85);
      });
    };

    playPad();
    this.musicTimer = window.setInterval(playPad, 2800);
  }

  public stopAmbientMusic() {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private getSpatialPan(listenerPos?: Vec3, listenerYaw = 0, sourcePos?: Vec3): { pan: number; distGain: number } {
    if (!listenerPos || !sourcePos) return { pan: 0, distGain: 1 };
    const dx = sourcePos.x - listenerPos.x;
    const dy = sourcePos.y - listenerPos.y;
    const dz = sourcePos.z - listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.8) return { pan: 0, distGain: 1 };
    const rightX = Math.cos(listenerYaw);
    const rightZ = -Math.sin(listenerYaw);
    const pan = Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / Math.max(1, dist)));
    const distGain = Math.max(0.04, 1 / (1 + dist * 0.085));
    return { pan, distGain };
  }

  public playGunshot(
    pitch = 1.0,
    silenced = false,
    listenerPos?: Vec3,
    listenerYaw = 0,
    sourcePos?: Vec3
  ) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const { pan, distGain } = this.getSpatialPan(listenerPos, listenerYaw, sourcePos);
    const vol = this.masterVolume * this.sfxVolume * distGain * (silenced ? 0.34 : 0.58);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(ctx.destination);

    // Crack noise burst
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = silenced ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime((silenced ? 2400 : 3900) * pitch, now);
    filter.frequency.exponentialRampToValueAtTime(300, now + (silenced ? 0.08 : 0.17));

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (silenced ? 0.09 : 0.2));

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(panner);
    noise.start(now);
    noise.stop(now + 0.22);

    // Punch sub body
    const osc = ctx.createOscillator();
    osc.type = silenced ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime((silenced ? 210 : 170) * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(vol * 0.85, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(oGain);
    oGain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playDryFire() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1400, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playEquip() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playBuySound() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [740, 1110].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(this.masterVolume * this.uiVolume * 0.18, now + idx * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.09);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.1);
    });
  }

  public playPing() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playRoundBanner(win?: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = win === undefined ? [330, 440] : win ? [440, 554.37, 659.25] : [330, 293.66, 246.94];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.22, now + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.35);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.36);
    });
  }

  public playReload() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.masterVolume * this.sfxVolume * 0.28;
    [0, 0.28, 0.72].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 1 ? 620 : 880, now + offset);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.045);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.05);
    });
  }

  public playFootstep(listenerPos?: Vec3, listenerYaw = 0, sourcePos?: Vec3) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const { pan, distGain } = this.getSpatialPan(listenerPos, listenerYaw, sourcePos);
    const vol = this.masterVolume * this.sfxVolume * distGain * 0.14;
    if (vol < 0.01) return;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(ctx.destination);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    noise.connect(filter);
    filter.connect(g);
    g.connect(panner);
    noise.start(now);
    noise.stop(now + 0.08);
  }

  public playLand() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playHitmarker(headshot: boolean, killed: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.masterVolume * this.sfxVolume * 0.4;

    const osc = ctx.createOscillator();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1750 : 950, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 1100 : 520, now + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);

    if (killed) {
      const kOsc = ctx.createOscillator();
      kOsc.type = 'sine';
      kOsc.frequency.setValueAtTime(587.33, now + 0.03);
      kOsc.frequency.setValueAtTime(880, now + 0.09);
      const kg = ctx.createGain();
      kg.gain.setValueAtTime(vol * 0.85, now + 0.03);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      kOsc.connect(kg);
      kg.connect(ctx.destination);
      kOsc.start(now + 0.03);
      kOsc.stop(now + 0.3);
    }
  }

  public playBombBeep(urgent = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = urgent ? 1980 : 1480;
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playExplosion() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const vol = this.masterVolume * this.sfxVolume * 0.8;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.3);

    noise.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 1.35);
  }

  public playAbility() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.sfxVolume * 0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playUiClick(freq = 640) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * this.uiVolume * 0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }
}

export const soundEngine = new SoundEngineImpl();
