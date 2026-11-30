import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

export const MenuBackground3D: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060913');
    scene.fog = new THREE.FogExp2('#070b18', 0.024);

    const camera = new THREE.PerspectiveCamera(52, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 140);
    camera.position.set(0, 6, 12);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight('#38bdf8', '#090d16', 0.7));
    const key = new THREE.DirectionalLight('#f43f5e', 1.6);
    key.position.set(12, 18, 10);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#06b6d4', 1.2);
    rim.position.set(-14, 10, -12);
    scene.add(rim);

    const grid = new THREE.GridHelper(110, 55, '#f43f5e', '#172033');
    scene.add(grid);

    // Center tactical hologram ring
    const ringGeo = new THREE.RingGeometry(4.6, 4.85, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#00f5d4', side: THREE.DoubleSide, transparent: true, opacity: 0.45 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    scene.add(ring);

    const outerRingGeo = new THREE.RingGeometry(7.2, 7.35, 64);
    const outerRingMat = new THREE.MeshBasicMaterial({ color: '#f43f5e', side: THREE.DoubleSide, transparent: true, opacity: 0.35 });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.02;
    scene.add(outerRing);

    // Outer skyline monoliths placed well outside camera orbit (r = 22..34) so they never block viewport
    const geo = new THREE.BoxGeometry(2.0, 1, 2.0);
    const stripGeo = new THREE.BoxGeometry(2.08, 0.14, 2.08);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.75,
      roughness: 0.28,
    });
    const cyanNeonMat = new THREE.MeshBasicMaterial({ color: '#00f5d4' });
    const roseNeonMat = new THREE.MeshBasicMaterial({ color: '#f43f5e' });

    for (let i = 0; i < 24; i++) {
      const h = 5 + ((i * 7) % 14);
      const isCyan = i % 2 === 0;
      const mesh = new THREE.Mesh(geo, bodyMat);
      mesh.scale.y = h;
      const angle = (i / 24) * Math.PI * 2;
      const rad = 23 + (i % 3) * 4.5;
      mesh.position.set(Math.cos(angle) * rad, h / 2, Math.sin(angle) * rad);
      scene.add(mesh);

      const strip = new THREE.Mesh(stripGeo, isCyan ? cyanNeonMat : roseNeonMat);
      strip.position.set(mesh.position.x, h - 0.8, mesh.position.z);
      scene.add(strip);
    }

    // Floating atmospheric ember particles
    const partCount = 90;
    const positions = new Float32Array(partCount * 3);
    for (let i = 0; i < partCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 40;
      positions[i * 3 + 1] = Math.random() * 14 + 0.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 40;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({ color: '#38bdf8', size: 0.12, transparent: true, opacity: 0.65 });
    const points = new THREE.Points(pGeo, pMat);
    scene.add(points);

    let animId = 0;
    const onResize = () => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener('resize', onResize);

    const tick = (t: number) => {
      animId = requestAnimationFrame(tick);
      const sec = t * 0.00014;
      // Smooth orbit strictly inside the skyline ring (radius 11.5)
      camera.position.x = Math.sin(sec) * 11.5;
      camera.position.z = Math.cos(sec) * 11.5;
      camera.position.y = 5.2 + Math.sin(sec * 2) * 0.9;
      camera.lookAt(0, 2.2, 0);
      points.rotation.y = sec * 0.4;
      renderer.render(scene, camera);
    };
    animId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      geo.dispose();
      stripGeo.dispose();
      ringGeo.dispose();
      outerRingGeo.dispose();
      pGeo.dispose();
      bodyMat.dispose();
      cyanNeonMat.dispose();
      roseNeonMat.dispose();
      ringMat.dispose();
      outerRingMat.dispose();
      pMat.dispose();
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} className="fixed inset-0 -z-10 pointer-events-none" />;
};
