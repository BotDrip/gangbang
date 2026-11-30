import * as THREE from 'three';
import { OPERATOR_MAP, SKIN_MAP, WEAPONS } from '@gang-bang/shared';
import { getSkinMaterials } from './ProceduralMaterials.js';

export function buildWeaponMesh(weaponId: string, skinId?: string, includeHands = false, operatorId = 'vortex'): THREE.Group {
  const def = WEAPONS[weaponId] || WEAPONS.classic;
  const { primary, secondary, accent } = getSkinMaterials(skinId);
  const group = new THREE.Group();

  const style = def.modelStyle;

  if (style === 'knife') {
    const meleeStyle = (skinId && SKIN_MAP[skinId]?.meleeStyle) || 'tactical';
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.038, 0.13), secondary);
    handle.position.set(0, -0.01, 0.06);
    const pommel = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.042, 0.02), accent);
    pommel.position.set(0, -0.01, 0.13);
    group.add(handle, pommel);

    if (meleeStyle === 'katana') {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.016), accent);
      guard.position.set(0, 0.005, -0.01);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.038, 0.42), primary);
      blade.position.set(0, 0.015, -0.22);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.009, 0.42), accent);
      edge.position.set(0, -0.003, -0.22);
      group.add(guard, blade, edge);
    } else if (meleeStyle === 'karambit') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.008, 10, 18), accent);
      ring.position.set(0, -0.01, 0.15);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.044, 0.19), primary);
      blade.position.set(0, 0.02, -0.09);
      blade.rotation.x = 0.38;
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.01, 0.18), accent);
      edge.position.set(0, 0.0, -0.09);
      edge.rotation.x = 0.38;
      group.add(ring, blade, edge);
    } else {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.058, 0.015), secondary);
      guard.position.set(0, 0.006, -0.005);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.038, 0.22), primary);
      blade.position.set(0, 0.01, -0.11);
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.01, 0.2), accent);
      spine.position.set(0, 0.028, -0.1);
      group.add(guard, blade, spine);
    }
  } else if (def.category === 'pistol') {
    const isHeavy = style === 'heavy_pistol';
    const slideLen = isHeavy ? 0.27 : 0.21;
    const slide = new THREE.Mesh(new THREE.BoxGeometry(isHeavy ? 0.046 : 0.04, isHeavy ? 0.056 : 0.046, slideLen), primary);
    slide.position.set(0, 0.032, -0.06);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.028, slideLen * 0.86), secondary);
    frame.position.set(0, -0.005, -0.04);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.115, 0.054), secondary);
    grip.position.set(0, -0.068, 0.038);
    grip.rotation.x = 0.26;
    const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.035, 0.05), secondary);
    triggerGuard.position.set(0, -0.034, -0.01);
    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.014), accent);
    frontSight.position.set(0, 0.062, -slideLen / 2 - 0.04);
    const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.014, 0.016), accent);
    rearSight.position.set(0, 0.062, 0.032);
    const railLaser = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, 0.065), accent);
    railLaser.position.set(0, -0.022, -0.11);
    group.add(slide, frame, grip, triggerGuard, frontSight, rearSight, railLaser);

    if (def.silenced) {
      const supp = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.15, 14), secondary);
      supp.rotation.x = Math.PI / 2;
      supp.position.set(0, 0.028, -0.23);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.018, 14), accent);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(0, 0.028, -0.3);
      group.add(supp, tip);
    }
  } else {
    // Primary firearms: Rifles, SMGs, Shotguns, Snipers, LMGs
    const isSniper = def.category === 'sniper';
    const isSmg = def.category === 'smg';
    const isShotgun = def.category === 'shotgun';
    const isLmg = def.category === 'lmg';

    const bodyLen = isSniper ? 0.44 : isSmg ? 0.28 : isLmg ? 0.42 : 0.36;
    const barrelLen = isSniper ? 0.48 : isSmg ? 0.16 : isShotgun ? 0.34 : 0.28;

    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(isLmg ? 0.075 : 0.056, isLmg ? 0.085 : 0.068, bodyLen),
      primary
    );
    receiver.position.set(0, 0.015, -0.05);

    const upperBevel = new THREE.Mesh(
      new THREE.BoxGeometry(isLmg ? 0.058 : 0.044, 0.018, bodyLen * 0.92),
      secondary
    );
    upperBevel.position.set(0, 0.052, -0.05);
    group.add(receiver, upperBevel);

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.015, barrelLen, 12),
      secondary
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.024, -bodyLen / 2 - barrelLen / 2 - 0.04);
    group.add(barrel);

    // Handguard shroud
    const handguard = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, 0.048, barrelLen * 0.55),
      primary
    );
    handguard.position.set(0, 0.02, -bodyLen / 2 - barrelLen * 0.25 - 0.02);
    group.add(handguard);

    // Distinct Phantom suppressor vs Vandal curved mag & brake
    if (style === 'phantom' || def.silenced) {
      const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.21, 14), secondary);
      suppressor.rotation.x = Math.PI / 2;
      suppressor.position.set(0, 0.024, -bodyLen / 2 - barrelLen - 0.08);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.022, 14), accent);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0.024, -bodyLen / 2 - barrelLen);
      group.add(suppressor, ring);
    } else if (style === 'vandal') {
      const handGrip = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.052, 0.18), accent);
      handGrip.position.set(0, 0.016, -0.26);
      const curvedMag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.16, 0.056), secondary);
      curvedMag.position.set(0, -0.09, -0.09);
      curvedMag.rotation.x = -0.34;
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.034, 0.048), accent);
      brake.position.set(0, 0.024, -bodyLen / 2 - barrelLen - 0.05);
      group.add(handGrip, curvedMag, brake);
    } else {
      const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.048, 10), accent);
      muzzleBrake.rotation.x = Math.PI / 2;
      muzzleBrake.position.set(0, 0.024, -bodyLen / 2 - barrelLen - 0.05);
      group.add(muzzleBrake);
    }

    if (style !== 'vandal') {
      const isDrum = style === 'auto_shotgun';
      const mag = isDrum
        ? new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 16), accent)
        : new THREE.Mesh(
            new THREE.BoxGeometry(isLmg ? 0.095 : 0.034, isLmg ? 0.1 : 0.145, isLmg ? 0.115 : 0.052),
            isLmg ? accent : secondary
          );
      if (isDrum) mag.rotation.z = Math.PI / 2;
      mag.position.set(isLmg ? -0.035 : 0, -0.08, -0.07);
      group.add(mag);
    }

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.068, 0.21), secondary);
    stock.position.set(0, 0.0, 0.19);
    const stockPad = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.082, 0.025), accent);
    stockPad.position.set(0, -0.005, 0.295);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.105, 0.048), secondary);
    grip.position.set(0, -0.065, 0.07);
    grip.rotation.x = 0.26;
    const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.032, 0.055), secondary);
    triggerGuard.position.set(0, -0.036, 0.02);
    group.add(stock, stockPad, grip, triggerGuard);

    // Rail accent stripe & charging handle
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, bodyLen * 0.85), accent);
    rail.position.set(0, 0.062, -0.05);
    const chargingHandle = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.012, 0.018), accent);
    chargingHandle.position.set(0.015, 0.045, 0.04);
    group.add(rail, chargingHandle);

    // Optics: Holographic reflex for rifles/SMGs, telescopic scope for snipers/DMR
    if (isSniper || style === 'precision_rifle' || style === 'burst_rifle') {
      const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.25, 14), secondary);
      scopeTube.rotation.x = Math.PI / 2;
      scopeTube.position.set(0, 0.092, -0.03);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 14), accent);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, 0.092, -0.155);
      group.add(scopeTube, lens);
    } else if (def.category === 'rifle' || def.category === 'smg') {
      const holoHousing = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.034, 0.068), secondary);
      holoHousing.position.set(0, 0.082, -0.02);
      const holoGlass = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.022, 0.008), accent);
      holoGlass.position.set(0, 0.084, -0.048);
      group.add(holoHousing, holoGlass);
    }

    // Shotgun pump grip
    if (isShotgun) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.046, 0.16), accent);
      pump.position.set(0, -0.01, -0.28);
      group.add(pump);
    }
  }

  // First-person stylized tactical arms/gloves
  if (includeHands) {
    const op = OPERATOR_MAP[operatorId] || OPERATOR_MAP.vortex;
    const sleeveMat = new THREE.MeshStandardMaterial({ color: op.secondaryColor, roughness: 0.55, metalness: 0.25 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.45, metalness: 0.2 });
    const trimMat = new THREE.MeshStandardMaterial({
      color: op.primaryColor,
      emissive: op.visorColor,
      emissiveIntensity: 0.5,
    });

    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.34), sleeveMat);
    rightArm.position.set(0.09, -0.12, 0.22);
    rightArm.rotation.set(0.18, -0.18, 0);
    const rightGlove = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.068, 0.1), gloveMat);
    rightGlove.position.set(0.02, -0.07, 0.07);
    const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.018, 0.05), trimMat);
    rightTrim.position.set(0.065, -0.095, 0.14);

    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.072, 0.36), sleeveMat);
    leftArm.position.set(-0.14, -0.13, 0.04);
    leftArm.rotation.set(0.22, 0.45, 0);
    const leftGlove = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.1), gloveMat);
    leftGlove.position.set(-0.025, -0.035, -0.14);

    group.add(rightArm, rightGlove, rightTrim, leftArm, leftGlove);
  }

  return group;
}
