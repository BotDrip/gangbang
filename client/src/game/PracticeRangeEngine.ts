import * as THREE from 'three';
import {
  AABB,
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_STAND,
  Vec3,
  WEAPONS,
  clamp,
  raycastPlayerHitbox,
  raycastWorld,
  stepPlayerMovement,
} from '@gang-bang/shared';
import { buildWeaponMesh } from './WeaponModels.js';
import { getCachedEnvironmentMaterial } from './ProceduralMaterials.js';
import { soundEngine } from '../audio/SoundEngine.js';

export type RangeDifficulty = 'easy' | 'medium' | 'hard';

export interface RangeStats {
  shotsFired: number;
  hits: number;
  headshots: number;
  targetsEliminated: number;
  lastDamage: number;
  lastZone: string;
  mag: number;
  maxMag: number;
}

interface TargetBot {
  id: string;
  group: THREE.Group;
  pos: Vec3;
  baseX: number;
  baseZ: number;
  phase: number;
  moving: boolean;
  hp: number;
  respawnAt: number;
}

export class PracticeRangeEngine {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private viewModelHolder = new THREE.Group();
  private viewmodelFillLight = new THREE.PointLight('#e2e8f0', 1.45, 2.8);
  private vmKey = '';
  private colliders: AABB[] = [];
  private bots: TargetBot[] = [];
  private decals: THREE.Mesh[] = [];
  private tracers: Array<{ line: THREE.Line; expiresAt: number }> = [];

  private sharedDecalGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  private sharedDecalMat = new THREE.MeshBasicMaterial({ color: '#f43f5e' });
  private sharedTracerMat = new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.78 });

  private keys = new Set<string>();
  private pointerLocked = false;
  private fallbackLookActive = false;
  private paused = false;
  private mouseLeft = false;
  private mouseRight = false;
  private pos: Vec3 = { x: 0, y: 0, z: 12 };
  private vel: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private pitch = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private lastShotAt = 0;
  private reloadingUntil = 0;
  private inspectUntil = 0;

  private weaponId = 'phantom';
  private skinId: string | undefined;
  private difficulty: RangeDifficulty = 'medium';
  private mag = WEAPONS.phantom.magSize;
  private stats: RangeStats = {
    shotsFired: 0,
    hits: 0,
    headshots: 0,
    targetsEliminated: 0,
    lastDamage: 0,
    lastZone: '-',
    mag: WEAPONS.phantom.magSize,
    maxMag: WEAPONS.phantom.magSize,
  };

  private animId = 0;
  private lastTime = performance.now();

  constructor(
    private container: HTMLElement,
    private sensitivity: number,
    equippedSkins: Record<string, string>,
    private onUpdate: (stats: RangeStats, locked: boolean, fallbackActive: boolean) => void
  ) {
    this.skinId = equippedSkins[this.weaponId];
    this.camera = new THREE.PerspectiveCamera(75, container.clientWidth / Math.max(1, container.clientHeight), 0.08, 200);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.viewModelHolder.position.set(0.24, -0.22, -0.42);
    this.camera.add(this.viewModelHolder);
    this.viewmodelFillLight.position.set(-0.25, 0.35, -0.15);
    this.camera.add(this.viewmodelFillLight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.buildRangeArena();
    this.spawnTargets();
    this.bindEvents();
    this.loop();
  }

  public setPaused(p: boolean) {
    this.paused = p;
    if (p && document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
  }

  public setWeapon(weaponId: string, skinId?: string) {
    this.weaponId = weaponId;
    this.skinId = skinId;
    const def = WEAPONS[weaponId] || WEAPONS.phantom;
    this.mag = def.magSize;
    this.reloadingUntil = 0;
    this.stats.mag = this.mag;
    this.stats.maxMag = def.magSize;
    soundEngine.playEquip();
    this.emitStats();
  }

  public setDifficulty(diff: RangeDifficulty) {
    this.difficulty = diff;
    this.spawnTargets();
  }

  public resetStats() {
    this.stats.shotsFired = 0;
    this.stats.hits = 0;
    this.stats.headshots = 0;
    this.stats.targetsEliminated = 0;
    this.stats.lastDamage = 0;
    this.stats.lastZone = '-';
    for (const d of this.decals) this.scene.remove(d);
    this.decals = [];
    this.emitStats();
  }

  public requestLock() {
    this.paused = false;
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          this.fallbackLookActive = true;
          this.emitStats();
        });
      }
    } catch {
      this.fallbackLookActive = true;
      this.emitStats();
    }
  }

  private buildRangeArena() {
    this.scene.background = new THREE.Color('#0f172a');
    this.scene.fog = new THREE.FogExp2('#152038', 0.0085);

    this.scene.add(new THREE.HemisphereLight('#7dd3fc', '#1e293b', 1.25));
    const sun = new THREE.DirectionalLight('#ffffff', 1.45);
    sun.position.set(15, 30, 15);
    this.scene.add(sun);

    const addBox = (id: string, x: number, y: number, z: number, w: number, h: number, d: number, color: string, matType = 'concrete', emissive?: string) => {
      const b: AABB = {
        id,
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: y,
        maxY: y + h,
        minZ: z - d / 2,
        maxZ: z + d / 2,
      };
      this.colliders.push(b);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        getCachedEnvironmentMaterial(matType, color, emissive)
      );
      mesh.position.set(x, y + h / 2, z);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.scene.add(mesh);
    };

    addBox('floor', 0, -1, -10, 48, 1, 70, '#1e293b', 'floor');
    addBox('wall_n', 0, 0, -45, 48, 8, 2, '#334155');
    addBox('wall_s', 0, 0, 25, 48, 8, 2, '#334155');
    addBox('wall_w', -24, 0, -10, 2, 8, 70, '#334155');
    addBox('wall_e', 24, 0, -10, 2, 8, 70, '#334155');
    addBox('neon_n', 0, 5.5, -43.9, 44, 0.3, 0.2, '#00f5d4', 'neon', '#00f5d4');

    // Recoil practice board on the left side
    addBox('recoil_wall', -14, 0, -6, 6, 4.5, 0.6, '#475569', 'metal');
    addBox('cover_1', 6, 0, 4, 2.2, 1.5, 2.2, '#0284c7', 'crate');
    addBox('cover_2', -5, 0, 5, 2.2, 1.5, 2.2, '#64748b', 'crate');

    // Visual distance lane lines (10m, 20m, 30m)
    [-2, -12, -22, -32].forEach((zPos, i) => {
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(36, 0.14),
        new THREE.MeshBasicMaterial({ color: i === 0 ? '#00f5d4' : '#38bdf8', transparent: true, opacity: 0.45 })
      );
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.02, zPos);
      this.scene.add(strip);
    });
  }

  private spawnTargets() {
    for (const b of this.bots) this.scene.remove(b.group);
    this.bots = [];

    const positions = [
      { x: -3, z: -6, moving: false },
      { x: 3, z: -8, moving: false },
      { x: -6, z: -15, moving: this.difficulty !== 'easy' },
      { x: 0, z: -18, moving: true },
      { x: 7, z: -15, moving: this.difficulty !== 'easy' },
      { x: -2, z: -28, moving: this.difficulty === 'hard' },
      { x: 5, z: -34, moving: true },
    ];

    positions.forEach((p, idx) => {
      const group = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 1.25, 0.3),
        new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.35, metalness: 0.35 })
      );
      body.position.y = 0.72;
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.36, 0.34),
        new THREE.MeshStandardMaterial({ color: '#f43f5e', emissive: '#ef4444', emissiveIntensity: 0.65 })
      );
      head.position.y = 1.62;
      group.add(body, head);
      group.position.set(p.x, 0, p.z);
      this.scene.add(group);
      this.bots.push({
        id: `bot_${idx}`,
        group,
        pos: { x: p.x, y: 0, z: p.z },
        baseX: p.x,
        baseZ: p.z,
        phase: idx * 1.3,
        moving: p.moving,
        hp: 100,
        respawnAt: 0,
      });
    });
  }

  private emitStats() {
    this.onUpdate({ ...this.stats }, this.pointerLocked, this.fallbackLookActive);
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
  }

  private onContextMenu = (e: MouseEvent) => e.preventDefault();
  private onLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (this.pointerLocked) this.fallbackLookActive = false;
    this.emitStats();
  };
  private onLockError = () => {
    this.fallbackLookActive = true;
    this.emitStats();
  };
  private onResize = () => {
    this.camera.aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
  };
  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (e.code === 'KeyR') {
      const def = WEAPONS[this.weaponId];
      if (def && def.slot !== 'melee' && this.mag < def.magSize) {
        this.reloadingUntil = performance.now() + def.reloadTimeMs;
        soundEngine.playReload();
      }
    } else if (e.code === 'KeyY') {
      this.inspectUntil = performance.now() + 1800;
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onMouseMove = (e: MouseEvent) => {
    if (this.paused) return;
    if (!this.pointerLocked && !(this.fallbackLookActive && this.mouseRight)) return;
    const sens = 0.0022 * this.sensitivity * (this.mouseRight ? 0.65 : 1);
    this.yaw -= e.movementX * sens;
    this.pitch = clamp(this.pitch - e.movementY * sens, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
  };
  private onMouseDown = (e: MouseEvent) => {
    if (this.paused) return;
    if (!this.pointerLocked && !this.fallbackLookActive) {
      if (e.target === this.renderer.domElement) this.requestLock();
      return;
    }
    if (e.button === 0) {
      this.mouseLeft = true;
      this.tryShoot();
    } else if (e.button === 2) {
      this.mouseRight = true;
    }
  };
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeft = false;
    else if (e.button === 2) this.mouseRight = false;
  };

  private tryShoot() {
    if (this.paused) return;
    const def = WEAPONS[this.weaponId] || WEAPONS.phantom;
    const now = performance.now();
    if (now - this.lastShotAt < 60000 / def.rpm) return;
    if (this.reloadingUntil > now) return;
    if (def.slot !== 'melee') {
      if (this.mag <= 0) {
        this.reloadingUntil = now + def.reloadTimeMs;
        soundEngine.playReload();
        return;
      }
      this.mag--;
      this.stats.mag = this.mag;
    }

    this.lastShotAt = now;
    this.stats.shotsFired++;
    soundEngine.playGunshot(def.audioPitch, Boolean(def.silenced));

    const eyeY = this.pos.y + (this.keys.has('ControlLeft') ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND);
    const origin: Vec3 = { x: this.pos.x, y: eyeY, z: this.pos.z };
    const pellets = def.pellets || 1;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const spread = (def.baseSpread + (speed > 1.2 ? def.moveSpread : 0)) * (this.mouseRight ? def.adsSpreadMultiplier : 1);

    for (let i = 0; i < pellets; i++) {
      const yAngle = this.yaw + this.recoilYaw + (Math.random() - 0.5) * 2 * spread;
      const pAngle = clamp(this.pitch + this.recoilPitch + (Math.random() - 0.5) * 2 * spread, -1.55, 1.55);
      const dir: Vec3 = {
        x: -Math.sin(yAngle) * Math.cos(pAngle),
        y: Math.sin(pAngle),
        z: -Math.cos(yAngle) * Math.cos(pAngle),
      };

      const worldHit = raycastWorld(origin, dir, def.range, this.colliders);
      let bestBot: TargetBot | null = null;
      let bestHit: { zone: 'head' | 'body' | 'leg'; dist: number; point: Vec3 } | null = null;

      for (const b of this.bots) {
        if (b.hp <= 0) continue;
        const h = raycastPlayerHitbox(origin, dir, worldHit ? worldHit.dist : def.range, b.pos, false);
        if (h && (!bestHit || h.dist < bestHit.dist)) {
          bestHit = h;
          bestBot = b;
        }
      }

      const endPt = bestHit
        ? bestHit.point
        : worldHit
          ? worldHit.point
          : { x: origin.x + dir.x * 60, y: origin.y + dir.y * 60, z: origin.z + dir.z * 60 };

      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(origin.x, origin.y - 0.08, origin.z),
          new THREE.Vector3(endPt.x, endPt.y, endPt.z),
        ]),
        this.sharedTracerMat
      );
      this.scene.add(line);
      this.tracers.push({ line, expiresAt: now + 75 });

      if (bestBot && bestHit) {
        const dmg = bestHit.zone === 'head' ? def.damageHead : bestHit.zone === 'body' ? def.damageBody : def.damageLeg;
        bestBot.hp -= dmg;
        this.stats.hits++;
        if (bestHit.zone === 'head') this.stats.headshots++;
        this.stats.lastDamage = dmg;
        this.stats.lastZone = bestHit.zone.toUpperCase();
        const killed = bestBot.hp <= 0;
        soundEngine.playHitmarker(bestHit.zone === 'head', killed);
        if (killed) {
          this.stats.targetsEliminated++;
          bestBot.group.visible = false;
          bestBot.respawnAt = now + (this.difficulty === 'hard' ? 750 : 1200);
        }
      } else if (worldHit) {
        const decal = new THREE.Mesh(this.sharedDecalGeo, this.sharedDecalMat);
        decal.position.set(worldHit.point.x, worldHit.point.y, worldHit.point.z);
        this.scene.add(decal);
        this.decals.push(decal);
        if (this.decals.length > 80) {
          const old = this.decals.shift()!;
          this.scene.remove(old);
        }
      }
    }

    this.recoilPitch = clamp(this.recoilPitch + def.recoilVertical * (this.mouseRight ? 0.72 : 1), 0, 0.25);
    this.recoilYaw += (Math.random() - 0.5) * 2 * def.recoilHorizontal;
    this.emitStats();

    if (def.fireMode === 'semi' || def.fireMode === 'melee') this.mouseLeft = false;
  }

  private loop = () => {
    this.animId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = clamp((now - this.lastTime) / 1000, 0.001, 0.05);
    this.lastTime = now;

    if (this.reloadingUntil > 0 && now >= this.reloadingUntil) {
      this.reloadingUntil = 0;
      this.mag = WEAPONS[this.weaponId]?.magSize || 30;
      this.stats.mag = this.mag;
      this.emitStats();
    }

    if (this.mouseLeft && (this.pointerLocked || this.fallbackLookActive) && !this.paused) {
      this.tryShoot();
    }

    if (this.fallbackLookActive && !this.paused) {
      if (this.keys.has('ArrowLeft')) this.yaw += 1.8 * dt;
      if (this.keys.has('ArrowRight')) this.yaw -= 1.8 * dt;
      if (this.keys.has('ArrowUp')) this.pitch = clamp(this.pitch + 1.4 * dt, -1.5, 1.5);
      if (this.keys.has('ArrowDown')) this.pitch = clamp(this.pitch - 1.4 * dt, -1.5, 1.5);
    }

    const forward = this.paused ? 0 : (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const strafe = this.paused ? 0 : (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const crouch = !this.paused && this.keys.has('ControlLeft');
    const walk = !this.paused && this.keys.has('ShiftLeft');
    const def = WEAPONS[this.weaponId] || WEAPONS.phantom;

    const stepped = stepPlayerMovement(
      this.pos,
      this.vel,
      { seq: 0, forward, strafe, yaw: this.yaw, pitch: this.pitch, jump: !this.paused && this.keys.has('Space'), crouch, walk, ads: this.mouseRight, dt },
      this.colliders,
      def.moveSpeedMultiplier
    );
    this.pos = stepped.pos;
    this.vel = stepped.vel;

    this.recoilPitch = Math.max(0, this.recoilPitch - def.recoilRecovery * dt * 0.25);
    this.recoilYaw *= Math.max(0, 1 - def.recoilRecovery * dt);

    const eyeH = crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND;
    this.camera.position.set(this.pos.x, this.pos.y + eyeH, this.pos.z);
    this.camera.rotation.y = this.yaw + this.recoilYaw;
    this.camera.rotation.x = clamp(this.pitch + this.recoilPitch, -1.55, 1.55);

    const targetFov = this.mouseRight ? def.adsFov : 75;
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
      this.camera.updateProjectionMatrix();
    }

    const key = `${this.weaponId}_${this.skinId || 'default'}`;
    if (this.vmKey !== key) {
      this.vmKey = key;
      while (this.viewModelHolder.children.length > 0) {
        this.viewModelHolder.remove(this.viewModelHolder.children[0]);
      }
      this.viewModelHolder.add(buildWeaponMesh(this.weaponId, this.skinId, true));
    }

    this.viewModelHolder.position.set(this.mouseRight ? 0 : 0.24, this.mouseRight ? -0.15 : -0.22, this.mouseRight ? -0.34 : -0.44);
    this.viewModelHolder.rotation.set(
      this.reloadingUntil > now ? -0.45 : this.recoilPitch * 0.6,
      now < this.inspectUntil ? Math.sin((this.inspectUntil - now) * 0.005) * 0.7 : 0,
      0
    );

    const moveSpeed = this.difficulty === 'hard' ? 2.6 : 1.45;
    const moveRange = this.difficulty === 'hard' ? 4.2 : 2.6;
    for (const b of this.bots) {
      if (b.hp <= 0 && now >= b.respawnAt) {
        b.hp = 100;
        b.group.visible = true;
      }
      if (b.moving && b.hp > 0) {
        b.phase += dt * moveSpeed;
        b.pos.x = b.baseX + Math.sin(b.phase) * moveRange;
        b.group.position.set(b.pos.x, b.pos.y, b.pos.z);
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      if (now >= this.tracers[i].expiresAt) {
        this.scene.remove(this.tracers[i].line);
        this.tracers[i].line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    cancelAnimationFrame(this.animId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
    this.sharedDecalGeo.dispose();
    this.sharedDecalMat.dispose();
    this.sharedTracerMat.dispose();
    this.renderer.dispose();
  }
}
