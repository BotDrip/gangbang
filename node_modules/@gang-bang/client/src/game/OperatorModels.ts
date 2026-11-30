import * as THREE from 'three';
import { OPERATOR_MAP, Team } from '@gang-bang/shared';
import { buildWeaponMesh } from './WeaponModels.js';

export interface OperatorRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  weaponMount: THREE.Group;
  currentWeaponKey: string;
  shieldBubble: THREE.Mesh;
  teamRing: THREE.Mesh;
}

export function createOperatorRig(operatorId: string, team: Team, isLocalTeam: boolean): OperatorRig {
  const op = OPERATOR_MAP[operatorId] || OPERATOR_MAP.vortex;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const armorMat = new THREE.MeshStandardMaterial({
    color: op.primaryColor,
    roughness: 0.42,
    metalness: 0.4,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: op.secondaryColor,
    roughness: 0.6,
    metalness: 0.25,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: op.visorColor,
    emissive: op.visorColor,
    emissiveIntensity: 0.95,
    roughness: 0.15,
  });

  // Torso + Tactical Chest Rig + Utility Belt
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.68, 0.3), armorMat);
  torso.position.y = 1.06;
  torso.castShadow = true;
  bodyGroup.add(torso);

  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.33), suitMat);
  chestPlate.position.y = 1.13;
  const chestCore = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.35), visorMat);
  chestCore.position.y = 1.15;
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 0.32), suitMat);
  belt.position.y = 0.74;
  bodyGroup.add(chestPlate, chestCore, belt);

  // Role-distinct Shoulder Pauldrons & Silhouette Details
  const leftPauldron = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.26), armorMat);
  leftPauldron.position.set(-0.36, 1.33, 0);
  const rightPauldron = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.26), armorMat);
  rightPauldron.position.set(0.36, 1.33, 0);
  bodyGroup.add(leftPauldron, rightPauldron);

  // Head + Glowing tactical visor + role helmet hardware
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.34), suitMat);
  head.position.y = 1.6;
  head.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.11, 0.08), visorMat);
  visor.position.set(0, 0.02, -0.16);
  head.add(visor);

  if (op.role === 'Initiator') {
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 8), visorMat);
    antenna.position.set(0.16, 0.2, 0.06);
    head.add(antenna);
  } else if (op.role === 'Sentinel') {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.36), armorMat);
    collar.position.set(0, 1.41, 0.02);
    bodyGroup.add(collar);
  } else if (op.role === 'Duelist') {
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.32), visorMat);
    crest.position.set(0, 0.2, 0);
    head.add(crest);
  }
  bodyGroup.add(head);

  // Legs + Knee pads
  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.72, 0.22), suitMat);
  leftLeg.position.set(-0.14, 0.36, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.72, 0.22), suitMat);
  rightLeg.position.set(0.14, 0.36, 0);
  rightLeg.castShadow = true;
  bodyGroup.add(leftLeg, rightLeg);

  // Arms
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.18), armorMat);
  leftArm.position.set(-0.36, 1.08, -0.05);
  leftArm.rotation.x = 0.65;
  leftArm.castShadow = true;
  bodyGroup.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.36, 1.24, -0.05);
  const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.18), armorMat);
  rArmMesh.position.set(0, -0.22, -0.14);
  rArmMesh.rotation.x = Math.PI / 2;
  rArmMesh.castShadow = true;
  rightArm.add(rArmMesh);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.08, -0.2, -0.36);
  rightArm.add(weaponMount);
  bodyGroup.add(rightArm);

  // Shield visual bubble when operator ability shield is active
  const shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(0.85, 14, 12),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.22,
      wireframe: true,
    })
  );
  shieldBubble.position.y = 1.05;
  shieldBubble.visible = false;
  root.add(shieldBubble);

  // Subtle team base indicator ring for clarity
  const ringColor = isLocalTeam ? '#22c55e' : team === 'attackers' ? '#f43f5e' : '#38bdf8';
  const teamRing = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.52, 24),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isLocalTeam ? 0.55 : 0.2,
    })
  );
  teamRing.rotation.x = -Math.PI / 2;
  teamRing.position.y = 0.02;
  root.add(teamRing);

  return {
    root,
    bodyGroup,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponMount,
    currentWeaponKey: '',
    shieldBubble,
    teamRing,
  };
}

export function updateOperatorRigAnimation(
  rig: OperatorRig,
  params: {
    alive: boolean;
    crouching: boolean;
    speed: number;
    pitch: number;
    weaponId: string;
    skinId?: string;
    reloading: boolean;
    shieldActive: boolean;
    time: number;
  }
) {
  const wKey = `${params.weaponId}_${params.skinId || 'default'}`;
  if (rig.currentWeaponKey !== wKey) {
    rig.currentWeaponKey = wKey;
    while (rig.weaponMount.children.length > 0) {
      rig.weaponMount.remove(rig.weaponMount.children[0]);
    }
    const wMesh = buildWeaponMesh(params.weaponId, params.skinId, false);
    wMesh.scale.setScalar(1.08);
    rig.weaponMount.add(wMesh);
  }

  rig.shieldBubble.visible = params.shieldActive && params.alive;

  if (!params.alive) {
    rig.bodyGroup.rotation.x = -Math.PI / 2;
    rig.bodyGroup.position.y = 0.24;
    rig.teamRing.visible = false;
    return;
  }

  rig.teamRing.visible = true;
  const stride = Math.min(1, params.speed / 5.5);
  const breath = Math.sin(params.time * 2.5) * 0.015;
  rig.bodyGroup.rotation.x = -stride * 0.08;
  rig.bodyGroup.position.y = (params.crouching ? -0.35 : 0) + breath;
  rig.bodyGroup.scale.y = params.crouching ? 0.72 : 1.0;

  const swing = Math.sin(params.time * 11) * 0.55 * stride;
  rig.leftLeg.rotation.x = swing;
  rig.rightLeg.rotation.x = -swing;

  rig.head.rotation.x = params.pitch * 0.6;
  rig.rightArm.rotation.x = params.pitch * 0.75 + (params.reloading ? Math.sin(params.time * 12) * 0.35 : 0);
}
