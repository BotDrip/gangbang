import * as THREE from 'three';
import {
  AABB,
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_STAND,
  GraphicsQuality,
  MAPS,
  MatchSnapshot,
  PlayerInputPacket,
  PlayerMatchState,
  Vec3,
  WEAPONS,
  clamp,
  stepPlayerMovement,
} from '@gang-bang/shared';
import { Socket } from 'socket.io-client';
import { getCachedEnvironmentMaterial } from './ProceduralMaterials.js';
import { buildWeaponMesh } from './WeaponModels.js';
import { OperatorRig, createOperatorRig, updateOperatorRigAnimation } from './OperatorModels.js';
import { soundEngine } from '../audio/SoundEngine.js';

export interface GameSettings {
  sensitivity: number;
  adsSensitivity: number;
  fov: number;
  quality: GraphicsQuality;
  crosshairColor: string;
  crosshairSize: number;
}

interface TracerFX {
  line: THREE.Line;
  expiresAt: number;
}

interface ParticleFX {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  expiresAt: number;
}

export class FPSGameEngine {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private container: HTMLElement;

  private mapId: keyof typeof MAPS;
  private buyBarrierMeshes: THREE.Mesh[] = [];
  private remoteRigs = new Map<string, { rig: OperatorRig; targetPos: THREE.Vector3; targetYaw: number; targetPitch: number; state: PlayerMatchState }>();
  private abilityMeshes = new Map<string, THREE.Object3D>();
  private droppedMeshes = new Map<string, THREE.Object3D>();
  private pingMeshes = new Map<string, THREE.Group>();
  private bombMesh: THREE.Group | null = null;
  private bombLed: THREE.Mesh | null = null;

  private viewModelHolder = new THREE.Group();
  private viewModelKey = '';
  private muzzleLight = new THREE.PointLight('#fbbf24', 0, 7);
  private viewmodelFillLight = new THREE.PointLight('#e2e8f0', 1.45, 2.8);
  private muzzleFlashMesh: THREE.Mesh;

  // Shared pooled geometries/materials (prevents per-shot allocations & leaks)
  private sharedImpactGeo = new THREE.BoxGeometry(0.065, 0.065, 0.065);
  private sharedImpactMat = new THREE.MeshBasicMaterial({ color: '#fbbf24' });
  private sharedKillImpactMat = new THREE.MeshBasicMaterial({ color: '#f43f5e' });
  private sharedTracerMat = new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.8 });
  private sharedSilencedTracerMat = new THREE.LineBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.72 });

  private tracers: TracerFX[] = [];
  private particles: ParticleFX[] = [];

  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private pointerLocked = false;
  private fallbackLookActive = false;
  private paused = false;

  // Local prediction & feel state
  private localPos: Vec3 = { x: 0, y: 0, z: 38 };
  private localVel: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private pitch = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private swayX = 0;
  private swayY = 0;
  private landDip = 0;
  private wasGrounded = true;
  private currentEyeHeight = EYE_HEIGHT_STAND;
  private inputSeq = 0;
  private lastShotAt = 0;
  private lastFootstepAt = 0;
  private lastBombBeepAt = 0;
  private inspectUntil = 0;
  private reloadAnimUntil = 0;
  private equipAnimUntil = 0;
  private muzzleFlashUntil = 0;
  private spectateIndex = 0;
  private wasAlive = true;

  private latestSnapshot: MatchSnapshot | null = null;
  private animFrameId = 0;
  private lastFrameTime = performance.now();
  private netAccum = 0;

  constructor(
    container: HTMLElement,
    private socket: Socket,
    private localUserId: string,
    mapId: keyof typeof MAPS,
    private settings: GameSettings,
    private callbacks: {
      onPointerLockChange: (locked: boolean, fallbackActive: boolean) => void;
      onToggleBuyMenu: () => void;
      onToggleScoreboard: (open: boolean) => void;
      onTogglePause: () => void;
      onOpenChat: (teamOnly: boolean) => void;
      onSnapshot: (snap: MatchSnapshot, localYaw: number) => void;
    }
  ) {
    this.container = container;
    this.mapId = mapId;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      settings.fov,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.08,
      280
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Viewmodel + camera fill lighting so guns never appear black in shadows
    this.viewModelHolder.position.set(0.24, -0.22, -0.42);
    this.camera.add(this.viewModelHolder);
    this.viewmodelFillLight.position.set(-0.25, 0.35, -0.15);
    this.camera.add(this.viewmodelFillLight);
    this.muzzleLight.position.set(0.2, -0.1, -0.8);
    this.camera.add(this.muzzleLight);

    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.06, 0),
      new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.9 })
    );
    this.muzzleFlashMesh.position.set(0.22, -0.16, -0.95);
    this.muzzleFlashMesh.visible = false;
    this.camera.add(this.muzzleFlashMesh);

    this.renderer = new THREE.WebGLRenderer({
      antialias: settings.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.applyQualitySettings(settings);
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.buildMapGeometry(mapId);
    this.bindEvents();
    this.lastFrameTime = performance.now();
    this.loop();
  }

  public applyQualitySettings(settings: GameSettings) {
    this.settings = settings;
    const dpr =
      settings.quality === 'low'
        ? 0.75
        : settings.quality === 'medium'
          ? 1.0
          : Math.min(window.devicePixelRatio || 1, settings.quality === 'ultra' ? 2 : 1.5);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = settings.quality !== 'low';
    this.renderer.shadowMap.type =
      settings.quality === 'ultra' ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (paused && document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
  }

  public requestPointerLock() {
    if (this.paused) return;
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // Graceful fallback when running inside restricted webviews/iframes
          this.fallbackLookActive = true;
          this.callbacks.onPointerLockChange(false, true);
        });
      }
    } catch {
      this.fallbackLookActive = true;
      this.callbacks.onPointerLockChange(false, true);
    }
  }

  private buildMapGeometry(mapId: keyof typeof MAPS) {
    const map = MAPS[mapId];
    this.scene.background = new THREE.Color(map.skyColor);
    this.scene.fog = new THREE.FogExp2(map.fogColor, mapId === 'neon_city' ? 0.0085 : 0.0075);

    const hemi = new THREE.HemisphereLight(map.ambientColor, '#1e293b', 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(map.sunColor, 1.55);
    sun.position.set(28, 48, 22);
    sun.castShadow = this.settings.quality !== 'low';
    sun.shadow.mapSize.set(
      this.settings.quality === 'ultra' ? 2048 : 1024,
      this.settings.quality === 'ultra' ? 2048 : 1024
    );
    sun.shadow.camera.left = -55;
    sun.shadow.camera.right = 55;
    sun.shadow.camera.top = 55;
    sun.shadow.camera.bottom = -55;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight('#60a5fa', 0.45);
    fill.position.set(-25, 22, -30);
    this.scene.add(fill);

    for (const box of map.geometry) {
      const w = box.maxX - box.minX;
      const h = box.maxY - box.minY;
      const d = box.maxZ - box.minZ;
      const geo = new THREE.BoxGeometry(w, h, d);
      const baseColor = box.color || '#334155';
      const mat = getCachedEnvironmentMaterial(box.material, baseColor, box.emissive);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, (box.minZ + box.maxZ) / 2);
      mesh.receiveShadow = true;
      mesh.castShadow = box.material !== 'floor' && box.material !== 'neon';
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.scene.add(mesh);
    }

    // Buy barriers
    for (const b of map.buyBarriers) {
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const d = b.maxZ - b.minZ;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({
          color: b.color || '#00f5d4',
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.scene.add(mesh);
      this.buyBarrierMeshes.push(mesh);
    }

    // Bomb site holographic rings & beacon signs
    for (const site of map.bombSites) {
      const color = site.id === 'A' ? '#f43f5e' : '#38bdf8';
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(site.radius - 0.28, site.radius, 48),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(site.center.x, 0.03, site.center.z);
      this.scene.add(ring);

      const innerRing = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.28, 32),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
      );
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.set(site.center.x, 0.03, site.center.z);
      this.scene.add(innerRing);

      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 6, 12),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22 })
      );
      beacon.position.set(site.center.x, 3, site.center.z);
      this.scene.add(beacon);
    }

    // Planted bomb mesh
    const bombGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.18, 0.28),
      new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.75, roughness: 0.28 })
    );
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ef4444' })
    );
    led.position.set(0, 0.12, 0);
    bombGroup.add(body, led);
    bombGroup.visible = false;
    this.scene.add(bombGroup);
    this.bombMesh = bombGroup;
    this.bombLed = led;
  }

  public onSnapshot(snap: MatchSnapshot) {
    this.latestSnapshot = snap;
    const local = snap.players.find((p) => p.userId === this.localUserId);
    if (local) {
      if (this.wasAlive !== local.alive || snap.phase === 'buy') {
        if (snap.phase === 'buy' || (!this.wasAlive && local.alive)) {
          this.localPos = { ...local.pos };
          this.localVel = { ...local.vel };
          this.yaw = local.yaw;
          this.pitch = local.pitch;
        }
        this.wasAlive = local.alive;
      } else if (local.alive) {
        const err = Math.hypot(local.pos.x - this.localPos.x, local.pos.z - this.localPos.z);
        if (err > 2.4) {
          this.localPos = { ...local.pos };
          this.localVel = { ...local.vel };
        } else if (err > 0.22) {
          this.localPos.x += (local.pos.x - this.localPos.x) * 0.22;
          this.localPos.y += (local.pos.y - this.localPos.y) * 0.35;
          this.localPos.z += (local.pos.z - this.localPos.z) * 0.22;
        }
      }
    }

    const showBarriers = snap.phase === 'buy';
    for (const m of this.buyBarrierMeshes) m.visible = showBarriers;

    const seenIds = new Set<string>();
    const localTeam = local?.team || 'attackers';
    for (const p of snap.players) {
      if (p.userId === this.localUserId) continue;
      seenIds.add(p.userId);
      let entry = this.remoteRigs.get(p.userId);
      if (!entry) {
        const rig = createOperatorRig(p.operatorId, p.team, p.team === localTeam);
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z),
          targetYaw: p.yaw,
          targetPitch: p.pitch,
          state: p,
        };
        this.remoteRigs.set(p.userId, entry);
      } else {
        entry.targetPos.set(p.pos.x, p.pos.y, p.pos.z);
        entry.targetYaw = p.yaw;
        entry.targetPitch = p.pitch;
        entry.state = p;
      }
    }
    for (const [uid, entry] of this.remoteRigs.entries()) {
      if (!seenIds.has(uid)) {
        this.scene.remove(entry.rig.root);
        this.remoteRigs.delete(uid);
      }
    }

    // Sync active abilities
    const activeAbIds = new Set<string>();
    for (const ab of snap.activeAbilities) {
      activeAbIds.add(ab.id);
      if (!this.abilityMeshes.has(ab.id)) {
        let obj: THREE.Object3D;
        if (ab.type === 'smoke') {
          obj = new THREE.Mesh(
            new THREE.SphereGeometry(ab.radius, 18, 14),
            new THREE.MeshStandardMaterial({ color: '#94a3b8', transparent: true, opacity: 0.88, roughness: 1 })
          );
          obj.position.set(ab.pos.x, 1.8, ab.pos.z);
        } else if (ab.type === 'barrier' && ab.collider) {
          const w = ab.collider.maxX - ab.collider.minX;
          const h = ab.collider.maxY - ab.collider.minY;
          const d = ab.collider.maxZ - ab.collider.minZ;
          obj = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshStandardMaterial({
              color: '#38bdf8',
              emissive: '#0284c7',
              emissiveIntensity: 0.7,
              transparent: true,
              opacity: 0.72,
            })
          );
          obj.position.set(
            (ab.collider.minX + ab.collider.maxX) / 2,
            (ab.collider.minY + ab.collider.maxY) / 2,
            (ab.collider.minZ + ab.collider.maxZ) / 2
          );
        } else if (ab.type === 'molly') {
          obj = new THREE.Mesh(
            new THREE.CylinderGeometry(ab.radius, ab.radius, 0.16, 24),
            new THREE.MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.55 })
          );
          obj.position.set(ab.pos.x, 0.08, ab.pos.z);
        } else if (ab.type === 'heal') {
          obj = new THREE.Mesh(
            new THREE.RingGeometry(ab.radius - 0.3, ab.radius, 32),
            new THREE.MeshBasicMaterial({ color: '#10b981', side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
          );
          obj.rotation.x = -Math.PI / 2;
          obj.position.set(ab.pos.x, 0.06, ab.pos.z);
        } else {
          obj = new THREE.Mesh(
            new THREE.SphereGeometry(0.28, 12, 10),
            new THREE.MeshBasicMaterial({ color: '#ec4899', wireframe: true })
          );
          obj.position.set(ab.pos.x, 0.4, ab.pos.z);
        }
        this.scene.add(obj);
        this.abilityMeshes.set(ab.id, obj);
      }
    }
    for (const [id, mesh] of this.abilityMeshes.entries()) {
      if (!activeAbIds.has(id)) {
        this.scene.remove(mesh);
        this.abilityMeshes.delete(id);
      }
    }

    // Sync teammate 3D tactical pings
    const activePingIds = new Set<string>();
    for (const pg of snap.pings || []) {
      if (pg.team !== localTeam) continue;
      activePingIds.add(pg.id);
      if (!this.pingMeshes.has(pg.id)) {
        const g = new THREE.Group();
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 4.5, 8),
          new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.65 })
        );
        beam.position.y = 2.25;
        const diamond = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.22, 0),
          new THREE.MeshBasicMaterial({ color: '#facc15' })
        );
        diamond.position.y = 1.2;
        g.add(beam, diamond);
        g.position.set(pg.pos.x, pg.pos.y, pg.pos.z);
        this.scene.add(g);
        this.pingMeshes.set(pg.id, g);
        soundEngine.playPing();
      }
    }
    for (const [id, mesh] of this.pingMeshes.entries()) {
      if (!activePingIds.has(id)) {
        this.scene.remove(mesh);
        this.pingMeshes.delete(id);
      }
    }

    // Sync dropped items
    const dropIds = new Set<string>();
    for (const item of snap.droppedItems) {
      dropIds.add(item.id);
      if (!this.droppedMeshes.has(item.id)) {
        let obj: THREE.Object3D;
        if (item.kind === 'bomb') {
          obj = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 0.22, 0.3),
            new THREE.MeshStandardMaterial({ color: '#f43f5e', emissive: '#ef4444', emissiveIntensity: 0.7 })
          );
        } else {
          obj = buildWeaponMesh(item.weaponId || 'phantom', item.skinId, false);
        }
        obj.position.set(item.pos.x, 0.16, item.pos.z);
        this.scene.add(obj);
        this.droppedMeshes.set(item.id, obj);
      }
    }
    for (const [id, obj] of this.droppedMeshes.entries()) {
      if (!dropIds.has(id)) {
        this.scene.remove(obj);
        this.droppedMeshes.delete(id);
      }
    }

    if (this.bombMesh) {
      if (snap.bomb.planted && snap.bomb.pos) {
        this.bombMesh.visible = true;
        this.bombMesh.position.set(snap.bomb.pos.x, snap.bomb.pos.y + 0.1, snap.bomb.pos.z);
      } else {
        this.bombMesh.visible = false;
      }
    }

    this.callbacks.onSnapshot(snap, this.yaw);
  }

  public onShotFired(data: { shooterId: string; weaponId: string; silenced: boolean; tracers: Array<{ from: Vec3; to: Vec3; impact: boolean }> }) {
    const wDef = WEAPONS[data.weaponId] || WEAPONS.classic;
    const shooter = this.latestSnapshot?.players.find((p) => p.userId === data.shooterId);
    soundEngine.playGunshot(
      wDef.audioPitch,
      data.silenced,
      this.localPos,
      this.yaw,
      shooter?.pos
    );

    const now = performance.now();
    if (data.shooterId === this.localUserId) {
      this.muzzleLight.intensity = data.silenced ? 2.2 : 5.0;
      if (!data.silenced) {
        this.muzzleFlashUntil = now + 48;
      }
    }

    const tracerMat = data.silenced ? this.sharedSilencedTracerMat : this.sharedTracerMat;
    for (const tr of data.tracers) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(tr.from.x, tr.from.y - (data.shooterId === this.localUserId ? 0.08 : 0), tr.from.z),
        new THREE.Vector3(tr.to.x, tr.to.y, tr.to.z),
      ]);
      const line = new THREE.Line(geo, tracerMat);
      this.scene.add(line);
      this.tracers.push({ line, expiresAt: now + 85 });

      if (tr.impact) {
        this.spawnImpactParticles(tr.to, false, 4);
      }
    }
  }

  public spawnKillEffect(pos: Vec3) {
    this.spawnImpactParticles({ x: pos.x, y: pos.y + 1.1, z: pos.z }, true, 14);
  }

  private spawnImpactParticles(pos: Vec3, killEffect: boolean, count: number) {
    const now = performance.now();
    const mat = killEffect ? this.sharedKillImpactMat : this.sharedImpactMat;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sharedImpactGeo, mat);
      mesh.position.set(pos.x, pos.y, pos.z);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6),
        expiresAt: now + 360,
      });
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
  }

  private onContextMenu = (e: MouseEvent) => e.preventDefault();

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (this.pointerLocked) this.fallbackLookActive = false;
    this.callbacks.onPointerLockChange(this.pointerLocked, this.fallbackLookActive);
  };

  private onPointerLockError = () => {
    this.fallbackLookActive = true;
    this.callbacks.onPointerLockChange(false, true);
  };

  private onResize = () => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const code = e.code;
    if (code === 'Tab') {
      e.preventDefault();
      this.callbacks.onToggleScoreboard(true);
      return;
    }
    if (code === 'Escape') {
      this.callbacks.onTogglePause();
      return;
    }
    if (code === 'KeyB') {
      this.callbacks.onToggleBuyMenu();
      return;
    }
    if (code === 'Enter') {
      e.preventDefault();
      this.callbacks.onOpenChat(e.shiftKey);
      return;
    }
    if (this.paused) return;

    this.keys.add(code);

    if (code === 'KeyR') {
      this.socket.emit('player_reload');
      soundEngine.playReload();
      this.reloadAnimUntil = performance.now() + 1400;
    } else if (code === 'Digit1') {
      this.socket.emit('switch_weapon', { slot: 'primary' });
      soundEngine.playEquip();
      this.equipAnimUntil = performance.now() + 320;
    } else if (code === 'Digit2') {
      this.socket.emit('switch_weapon', { slot: 'secondary' });
      soundEngine.playEquip();
      this.equipAnimUntil = performance.now() + 260;
    } else if (code === 'Digit3') {
      this.socket.emit('switch_weapon', { slot: 'melee' });
      soundEngine.playEquip();
      this.equipAnimUntil = performance.now() + 220;
    } else if (code === 'KeyG') {
      this.socket.emit('drop_weapon');
    } else if (code === 'KeyQ') {
      this.socket.emit('use_ability', { key: 'Q' });
      soundEngine.playAbility();
    } else if (code === 'KeyC') {
      this.socket.emit('use_ability', { key: 'C' });
      soundEngine.playAbility();
    } else if (code === 'KeyY') {
      this.inspectUntil = performance.now() + 1800;
    } else if (code === 'KeyZ') {
      this.socket.emit('tactical_ping', { yaw: this.yaw, pitch: this.pitch, kind: 'danger' });
    } else if (code === 'KeyE') {
      this.socket.emit('player_interact', { active: true });
    } else if (code === 'Space' && !this.wasAlive) {
      this.spectateIndex++;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === 'Tab') {
      this.callbacks.onToggleScoreboard(false);
    } else if (e.code === 'KeyE') {
      this.socket.emit('player_interact', { active: false });
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.paused) return;
    if (!this.pointerLocked && !(this.fallbackLookActive && this.mouseDownRight)) return;
    const adsFactor = this.mouseDownRight ? this.settings.adsSensitivity : 1.0;
    const sens = 0.0022 * this.settings.sensitivity * adsFactor;
    this.yaw -= e.movementX * sens;
    this.pitch = clamp(this.pitch - e.movementY * sens, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    this.swayX = clamp(this.swayX - e.movementX * 0.0005, -0.025, 0.025);
    this.swayY = clamp(this.swayY + e.movementY * 0.0005, -0.025, 0.025);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.paused) return;
    if (!this.pointerLocked && !this.fallbackLookActive) {
      if ((e.target as HTMLElement) === this.renderer.domElement) {
        this.requestPointerLock();
      }
      return;
    }
    if (e.button === 0) {
      this.mouseDownLeft = true;
      this.tryShoot();
    } else if (e.button === 1) {
      e.preventDefault();
      this.socket.emit('tactical_ping', { yaw: this.yaw, pitch: this.pitch, kind: 'danger' });
    } else if (e.button === 2) {
      this.mouseDownRight = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseDownLeft = false;
    else if (e.button === 2) this.mouseDownRight = false;
  };

  private getActiveLocalWeaponId(local?: PlayerMatchState): string {
    if (!local) return 'classic';
    if (local.activeSlot === 'primary' && local.primaryWeapon) return local.primaryWeapon;
    if (local.activeSlot === 'secondary' && local.secondaryWeapon) return local.secondaryWeapon;
    return local.meleeWeapon || 'knife';
  }

  private tryShoot() {
    const local = this.latestSnapshot?.players.find((p) => p.userId === this.localUserId);
    if (!local || !local.alive || this.paused) return;
    if (this.latestSnapshot?.phase === 'buy') return;

    const wId = this.getActiveLocalWeaponId(local);
    const wDef = WEAPONS[wId] || WEAPONS.classic;
    const now = performance.now();
    const minInterval = 60000 / wDef.rpm;
    if (now - this.lastShotAt < minInterval) return;

    if (wDef.slot !== 'melee') {
      const ammo = local.ammo[wId];
      if (!ammo || ammo.mag <= 0) {
        soundEngine.playDryFire();
        this.mouseDownLeft = false;
        return;
      }
    }

    this.lastShotAt = now;
    this.socket.emit('player_shoot', {
      yaw: this.yaw + this.recoilYaw,
      pitch: clamp(this.pitch + this.recoilPitch, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02),
      ads: this.mouseDownRight,
    });

    const adsRecoilScale = this.mouseDownRight ? 0.72 : 1.0;
    this.recoilPitch = clamp(this.recoilPitch + wDef.recoilVertical * adsRecoilScale, 0, 0.28);
    this.recoilYaw += (Math.random() - 0.5) * 2 * wDef.recoilHorizontal * adsRecoilScale;

    if (wDef.fireMode === 'semi' || wDef.fireMode === 'melee') {
      this.mouseDownLeft = false;
    }
  }

  private getLocalColliders(): AABB[] {
    const map = MAPS[this.mapId];
    const list: AABB[] = [...map.geometry];
    if (this.latestSnapshot?.phase === 'buy') {
      list.push(...map.buyBarriers);
    }
    if (this.latestSnapshot) {
      for (const ab of this.latestSnapshot.activeAbilities) {
        if (ab.type === 'barrier' && ab.collider) list.push(ab.collider);
      }
    }
    return list;
  }

  private loop = () => {
    this.animFrameId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = clamp((now - this.lastFrameTime) / 1000, 0.001, 0.05);
    this.lastFrameTime = now;

    const local = this.latestSnapshot?.players.find((p) => p.userId === this.localUserId);

    if (local && local.alive) {
      if (this.mouseDownLeft && (this.pointerLocked || this.fallbackLookActive) && !this.paused) {
        this.tryShoot();
      }

      // Keyboard look support when running in fallback mode
      if (this.fallbackLookActive && !this.paused) {
        if (this.keys.has('ArrowLeft')) this.yaw += 1.8 * dt;
        if (this.keys.has('ArrowRight')) this.yaw -= 1.8 * dt;
        if (this.keys.has('ArrowUp')) this.pitch = clamp(this.pitch + 1.4 * dt, -1.5, 1.5);
        if (this.keys.has('ArrowDown')) this.pitch = clamp(this.pitch - 1.4 * dt, -1.5, 1.5);
      }

      const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
      const strafe = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
      const jump = this.keys.has('Space');
      const crouch = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
      const walk = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

      const wId = this.getActiveLocalWeaponId(local);
      const wDef = WEAPONS[wId] || WEAPONS.classic;

      if (!this.paused) {
        const inp: PlayerInputPacket = {
          seq: ++this.inputSeq,
          forward,
          strafe,
          yaw: this.yaw,
          pitch: this.pitch,
          jump,
          crouch,
          walk,
          ads: this.mouseDownRight,
          dt,
        };
        const stepped = stepPlayerMovement(
          this.localPos,
          this.localVel,
          inp,
          this.getLocalColliders(),
          wDef.moveSpeedMultiplier
        );
        if (!this.wasGrounded && stepped.grounded && this.localVel.y < -3.2) {
          this.landDip = 0.14;
          soundEngine.playLand();
        }
        this.wasGrounded = stepped.grounded;
        this.localPos = stepped.pos;
        this.localVel = stepped.vel;

        const spd = Math.hypot(this.localVel.x, this.localVel.z);
        if (stepped.grounded && spd > 2.8 && !walk && !crouch && now - this.lastFootstepAt > 360) {
          this.lastFootstepAt = now;
          soundEngine.playFootstep();
        }

        this.netAccum += dt;
        if (this.netAccum >= 0.032) {
          this.netAccum = 0;
          this.socket.emit('player_input', { ...inp, dt: 0.033 });
        }
      }

      const recRate = wDef.recoilRecovery * dt;
      this.recoilPitch = Math.max(0, this.recoilPitch - recRate * 0.25);
      this.recoilYaw *= Math.max(0, 1 - recRate);
      this.swayX *= Math.max(0, 1 - dt * 10);
      this.swayY *= Math.max(0, 1 - dt * 10);
      this.landDip = Math.max(0, this.landDip - dt * 0.65);

      const targetEye = crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT_STAND;
      this.currentEyeHeight += (targetEye - this.currentEyeHeight) * Math.min(1, dt * 14);
      this.camera.position.set(this.localPos.x, this.localPos.y + this.currentEyeHeight - this.landDip, this.localPos.z);
      this.camera.rotation.y = this.yaw + this.recoilYaw;
      this.camera.rotation.x = clamp(this.pitch + this.recoilPitch, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);

      const targetFov = this.mouseDownRight ? wDef.adsFov : this.settings.fov;
      if (Math.abs(this.camera.fov - targetFov) > 0.2) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
        this.camera.updateProjectionMatrix();
      }

      this.viewModelHolder.visible = true;
      const skinId = local.equippedSkins[wId];
      const vmKey = `${wId}_${skinId || 'default'}_${local.operatorId}`;
      if (this.viewModelKey !== vmKey) {
        this.viewModelKey = vmKey;
        while (this.viewModelHolder.children.length > 0) {
          this.viewModelHolder.remove(this.viewModelHolder.children[0]);
        }
        this.viewModelHolder.add(buildWeaponMesh(wId, skinId, true, local.operatorId));
      }

      const spd = Math.hypot(this.localVel.x, this.localVel.z);
      const bob = spd > 0.5 ? Math.sin(now * 0.012) * 0.012 : Math.sin(now * 0.0025) * 0.003;
      const adsX = this.mouseDownRight ? 0.0 : 0.24;
      const adsY = this.mouseDownRight ? -0.15 : -0.22;
      const adsZ = this.mouseDownRight ? -0.34 : -0.44;
      const kickZ = Math.max(0, 1 - (now - this.lastShotAt) / 110) * 0.05;
      const equipDip = now < this.equipAnimUntil ? ((this.equipAnimUntil - now) / 320) * 0.14 : 0;

      this.viewModelHolder.position.set(adsX + this.swayX, adsY + bob - equipDip + this.swayY, adsZ + kickZ);
      if (now < this.inspectUntil) {
        this.viewModelHolder.rotation.set(0.15, Math.sin((this.inspectUntil - now) * 0.005) * 0.7, 0.35);
      } else if (now < this.reloadAnimUntil || local.reloadingUntil > Date.now()) {
        this.viewModelHolder.rotation.set(-0.45, 0.2, 0.35);
      } else {
        this.viewModelHolder.rotation.set(this.recoilPitch * 0.6, 0, 0);
      }
    } else if (this.latestSnapshot) {
      this.viewModelHolder.visible = false;
      const localTeam = local?.team || 'attackers';
      const teammates = this.latestSnapshot.players.filter((p) => p.alive && p.team === localTeam);
      const spec =
        teammates.length > 0
          ? teammates[this.spectateIndex % teammates.length]
          : this.latestSnapshot.players.find((p) => p.alive);
      if (spec) {
        const backX = Math.sin(spec.yaw) * 3.2;
        const backZ = Math.cos(spec.yaw) * 3.2;
        this.camera.position.set(spec.pos.x + backX, spec.pos.y + 2.3, spec.pos.z + backZ);
        this.camera.lookAt(spec.pos.x, spec.pos.y + 1.4, spec.pos.z);
      }
    }

    const timeSec = now * 0.001;
    for (const entry of this.remoteRigs.values()) {
      entry.rig.root.position.lerp(entry.targetPos, Math.min(1, dt * 16));
      entry.rig.root.rotation.y = entry.targetYaw;
      const p = entry.state;
      const wId =
        p.activeSlot === 'primary' && p.primaryWeapon
          ? p.primaryWeapon
          : p.activeSlot === 'secondary' && p.secondaryWeapon
            ? p.secondaryWeapon
            : 'knife';
      updateOperatorRigAnimation(entry.rig, {
        alive: p.alive,
        crouching: p.crouching,
        speed: Math.hypot(p.vel.x, p.vel.z),
        pitch: p.pitch,
        weaponId: wId,
        skinId: p.equippedSkins[wId],
        reloading: p.reloadingUntil > Date.now(),
        shieldActive: p.shieldHp > 0,
        time: timeSec,
      });
    }

    // Rotate 3D ping diamonds
    for (const pm of this.pingMeshes.values()) {
      pm.children[1].rotation.y = timeSec * 3.0;
    }

    if (this.latestSnapshot?.bomb.planted && this.bombLed) {
      const timeLeft = Math.max(0, (this.latestSnapshot.bomb.detonateAt - Date.now()) / 1000);
      const interval = timeLeft < 5 ? 180 : timeLeft < 15 ? 420 : 850;
      if (now - this.lastBombBeepAt >= interval) {
        this.lastBombBeepAt = now;
        soundEngine.playBombBeep(timeLeft < 10);
        this.bombLed.visible = true;
      } else if (now - this.lastBombBeepAt > 110) {
        this.bombLed.visible = false;
      }
    }

    if (this.muzzleLight.intensity > 0) {
      this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 60);
    }
    this.muzzleFlashMesh.visible = now < this.muzzleFlashUntil;
    if (this.muzzleFlashMesh.visible) {
      this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      if (now >= this.tracers[i].expiresAt) {
        this.scene.remove(this.tracers[i].line);
        this.tracers[i].line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      if (now >= pt.expiresAt) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      } else {
        pt.vel.y -= 15 * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
    this.sharedImpactGeo.dispose();
    this.sharedImpactMat.dispose();
    this.sharedKillImpactMat.dispose();
    this.sharedTracerMat.dispose();
    this.sharedSilencedTracerMat.dispose();
    this.muzzleFlashMesh.geometry.dispose();
    this.renderer.dispose();
  }
}
