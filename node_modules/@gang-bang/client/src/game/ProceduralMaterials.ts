import * as THREE from 'three';
import { SKIN_MAP, SkinDefinition } from '@gang-bang/shared';

const textureCache = new Map<string, THREE.CanvasTexture>();
const envMaterialCache = new Map<string, THREE.MeshStandardMaterial>();

export function getSkinMaterials(skinId?: string): {
  primary: THREE.MeshStandardMaterial;
  secondary: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
} {
  const skin: SkinDefinition = (skinId && SKIN_MAP[skinId]) || {
    id: 'default',
    name: 'Standard Issue',
    tier: 'common',
    weaponIds: ['all'],
    primaryColor: '#273244',
    secondaryColor: '#3f4c63',
    accentColor: '#94a3b8',
    metalness: 0.65,
    roughness: 0.35,
    pattern: 'solid',
    priceCredits: 0,
    description: '',
  };

  const tex = getOrBuildSkinTexture(skin);

  const primary = new THREE.MeshStandardMaterial({
    map: tex,
    color: '#ffffff',
    metalness: skin.metalness,
    roughness: skin.roughness,
    emissive: skin.emissiveColor ? new THREE.Color(skin.emissiveColor) : new THREE.Color(0x000000),
    emissiveIntensity: skin.emissiveColor ? 0.32 : 0,
  });

  const secondary = new THREE.MeshStandardMaterial({
    color: skin.secondaryColor,
    metalness: Math.min(1, skin.metalness + 0.1),
    roughness: skin.roughness,
  });

  const accent = new THREE.MeshStandardMaterial({
    color: skin.accentColor,
    metalness: 0.8,
    roughness: 0.2,
    emissive: skin.emissiveColor ? new THREE.Color(skin.emissiveColor) : new THREE.Color(0x000000),
    emissiveIntensity: skin.emissiveColor ? 0.85 : 0,
  });

  return { primary, secondary, accent };
}

function getOrBuildSkinTexture(skin: SkinDefinition): THREE.CanvasTexture {
  const key = `skin_${skin.id}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = skin.primaryColor;
  ctx.fillRect(0, 0, 256, 256);

  if (skin.pattern === 'dragon' || skin.pattern === 'flame') {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, skin.primaryColor);
    grad.addColorStop(0.55, skin.secondaryColor);
    grad.addColorStop(1, skin.accentColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = skin.accentColor;
    ctx.lineWidth = 4;
    for (let i = -40; i < 280; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.bezierCurveTo(i + 40, 90, i - 40, 170, i + 20, 256);
      ctx.stroke();
    }
  } else if (skin.pattern === 'digital' || skin.pattern === 'glitch') {
    ctx.fillStyle = skin.secondaryColor;
    for (let i = 0; i < 36; i++) {
      const x = (i * 53) % 240;
      const y = (i * 89) % 240;
      const w = 16 + (i % 4) * 14;
      const h = 6 + (i % 3) * 6;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(x, y, w, h);
    }
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = skin.accentColor;
    for (let i = 0; i < 16; i++) {
      ctx.fillRect((i * 71) % 240, (i * 37) % 240, 28, 3);
    }
    ctx.globalAlpha = 1;
  } else if (skin.pattern === 'galaxy') {
    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 160);
    grad.addColorStop(0, skin.accentColor);
    grad.addColorStop(0.5, skin.secondaryColor);
    grad.addColorStop(1, skin.primaryColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 85; i++) {
      const x = (i * 97) % 256;
      const y = (i * 61) % 256;
      ctx.fillRect(x, y, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1);
    }
  } else if (skin.pattern === 'crystal') {
    ctx.fillStyle = skin.secondaryColor;
    for (let i = 0; i < 18; i++) {
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      const cx = (i * 67) % 256;
      const cy = (i * 43) % 256;
      ctx.moveTo(cx, cy - 30);
      ctx.lineTo(cx + 28, cy + 15);
      ctx.lineTo(cx - 28, cy + 15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (skin.pattern === 'venom') {
    ctx.strokeStyle = skin.secondaryColor;
    ctx.lineWidth = 6;
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.arc((i * 45) % 256, (i * 75) % 256, 18 + (i % 3) * 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (skin.pattern === 'carbon') {
    ctx.fillStyle = skin.secondaryColor;
    for (let y = 0; y < 256; y += 8) {
      for (let x = y % 16 === 0 ? 0 : 4; x < 256; x += 8) {
        ctx.fillRect(x, y, 4, 4);
      }
    }
  } else if (skin.pattern === 'gold') {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, skin.primaryColor);
    grad.addColorStop(0.5, skin.accentColor);
    grad.addColorStop(1, skin.secondaryColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

export function getEnvironmentTexture(kind: string, baseColor: string): THREE.CanvasTexture {
  const key = `env_${kind}_${baseColor}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  if (kind === 'floor' || kind === 'concrete') {
    // Panel seams + subtle surface speckling for depth
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i = 0; i < 140; i++) {
      ctx.fillRect((i * 73) % 256, (i * 41) % 256, 3, 3);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  } else if (kind === 'crate') {
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, 244, 244);
    ctx.beginPath();
    ctx.moveTo(12, 12);
    ctx.lineTo(244, 244);
    ctx.moveTo(244, 12);
    ctx.lineTo(12, 244);
    ctx.stroke();
    // Hazard corner accent
    ctx.fillStyle = 'rgba(250,204,21,0.35)';
    ctx.fillRect(10, 10, 28, 8);
  } else if (kind === 'sandstone') {
    ctx.strokeStyle = 'rgba(120,70,20,0.22)';
    ctx.lineWidth = 3;
    for (let y = 0; y < 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
      const offset = (y / 32) % 2 === 0 ? 0 : 32;
      for (let x = offset; x < 256; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 32);
        ctx.stroke();
      }
    }
  } else if (kind === 'metal') {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < 256; x += 24) {
      ctx.fillRect(x, 0, 10, 256);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 252, 252);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

export function getCachedEnvironmentMaterial(
  kind: string | undefined,
  baseColor: string,
  emissive?: string
): THREE.MeshStandardMaterial {
  const key = `${kind || 'solid'}_${baseColor}_${emissive || ''}`;
  const cached = envMaterialCache.get(key);
  if (cached) return cached;

  const tex = kind && kind !== 'neon' ? getEnvironmentTexture(kind, baseColor) : undefined;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: tex ? '#ffffff' : baseColor,
    roughness: kind === 'metal' ? 0.35 : 0.78,
    metalness: kind === 'metal' ? 0.65 : 0.12,
    emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
    emissiveIntensity: emissive ? 1.2 : 0,
  });
  envMaterialCache.set(key, mat);
  return mat;
}
