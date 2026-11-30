import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildWeaponMesh } from '../game/WeaponModels.js';
import { createOperatorRig, updateOperatorRigAnimation } from '../game/OperatorModels.js';

interface ThreePreviewProps {
  mode: 'weapon' | 'operator';
  weaponId?: string;
  skinId?: string;
  operatorId?: string;
  className?: string;
}

export const ThreePreview: React.FC<ThreePreviewProps> = ({
  mode,
  weaponId = 'phantom',
  skinId,
  operatorId = 'vortex',
  className = '',
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const scene = new THREE.Scene();
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    const camera = new THREE.PerspectiveCamera(36, w / h, 0.05, 50);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    // 3-point tactical showcase lighting so dark skins and operators pop clearly
    scene.add(new THREE.HemisphereLight('#e0f2fe', '#1e293b', 1.55));
    const key = new THREE.DirectionalLight('#ffffff', 2.2);
    key.position.set(3, 4, 5);
    scene.add(key);
    const rimCyan = new THREE.DirectionalLight('#38bdf8', 1.4);
    rimCyan.position.set(-4, 2.5, -3);
    scene.add(rimCyan);
    const rimWarm = new THREE.DirectionalLight('#fb7185', 0.85);
    rimWarm.position.set(3, -1.5, -3);
    scene.add(rimWarm);

    const holder = new THREE.Group();
    scene.add(holder);

    let rig: ReturnType<typeof createOperatorRig> | null = null;
    if (mode === 'weapon') {
      const wMesh = buildWeaponMesh(weaponId, skinId, false);
      wMesh.rotation.y = Math.PI / 2;
      wMesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(wMesh);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      wMesh.position.sub(center);
      holder.add(wMesh);

      const maxDim = Math.max(size.x, size.y, size.z, 0.25);
      const dist = maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 1.48;
      camera.position.set(0, maxDim * 0.14, dist);
      camera.lookAt(0, 0, 0);
      holder.rotation.set(0.08, -0.35, 0);
    } else {
      rig = createOperatorRig(operatorId, 'attackers', true);
      // Slight angled stance for dynamic showcase
      rig.root.rotation.y = -0.35;
      holder.add(rig.root);

      // Subtle holographic pedestal disc
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.74, 0.04, 32),
        new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.8, roughness: 0.25 })
      );
      disc.position.y = -0.02;
      holder.add(disc);

      holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);

      const maxDim = Math.max(size.x * 1.15, size.y, size.z);
      const dist = maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 1.28;
      camera.position.set(0, center.y + 0.08, dist);
      camera.lookAt(0, center.y, 0);
    }

    // Allow manual mouse drag spin on the 3D preview
    let dragging = false;
    let lastX = 0;
    let manualYawOffset = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      manualYawOffset += (e.clientX - lastX) * 0.012;
      lastX = e.clientX;
    };
    const onUp = () => {
      dragging = false;
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    const onResize = () => {
      if (!el) return;
      const rw = Math.max(1, el.clientWidth);
      const rh = Math.max(1, el.clientHeight);
      camera.aspect = rw / rh;
      camera.updateProjectionMatrix();
      renderer.setSize(rw, rh);
    };
    window.addEventListener('resize', onResize);

    let animId = 0;
    const tick = (t: number) => {
      animId = requestAnimationFrame(tick);
      holder.rotation.y = (dragging ? 0 : t * 0.00048) + manualYawOffset;
      if (rig) {
        updateOperatorRigAnimation(rig, {
          alive: true,
          crouching: false,
          speed: 0.2,
          pitch: 0,
          weaponId: 'phantom',
          reloading: false,
          shieldActive: false,
          time: t * 0.001,
        });
      }
      renderer.render(scene, camera);
    };
    animId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animId);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, [mode, weaponId, skinId, operatorId]);

  return <div ref={ref} className={`w-full h-full cursor-grab active:cursor-grabbing ${className}`} title="Drag to inspect 360°" />;
};
