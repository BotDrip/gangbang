import { AABB, MapDefinition } from './types.js';

function box(
  id: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: AABB['material'] = 'concrete',
  color?: string,
  emissive?: string,
  penetrable = false
): AABB {
  return {
    id,
    minX: x - w / 2,
    minY: y,
    minZ: z - d / 2,
    maxX: x + w / 2,
    maxY: y + h,
    maxZ: z + d / 2,
    material,
    color,
    emissive,
    penetrable,
  };
}

function perimeterWalls(prefix: string, halfW: number, halfD: number, height: number, color: string): AABB[] {
  return [
    box(`${prefix}_wall_n`, 0, 0, -halfD - 1, halfW * 2 + 4, height, 2, 'concrete', color),
    box(`${prefix}_wall_s`, 0, 0, halfD + 1, halfW * 2 + 4, height, 2, 'concrete', color),
    box(`${prefix}_wall_w`, -halfW - 1, 0, 0, 2, height, halfD * 2 + 4, 'concrete', color),
    box(`${prefix}_wall_e`, halfW + 1, 0, 0, 2, height, halfD * 2 + 4, 'concrete', color),
  ];
}

export const MAPS: Record<MapDefinition['id'], MapDefinition> = {
  neon_city: {
    id: 'neon_city',
    name: 'NEON CITY',
    subtitle: 'Cybernetic Downtown District • 3-Lane Tactical Arena',
    themeColor: '#00f5d4',
    skyColor: '#0f172a',
    fogColor: '#162038',
    ambientColor: '#7dd3fc',
    sunColor: '#e0f2fe',
    bounds: { minX: -40, maxX: 40, minZ: -45, maxZ: 45 },
    attackerSpawns: [
      { x: -4, y: 0, z: 38 },
      { x: -2, y: 0, z: 40 },
      { x: 0, y: 0, z: 38 },
      { x: 2, y: 0, z: 40 },
      { x: 4, y: 0, z: 38 },
    ],
    defenderSpawns: [
      { x: -4, y: 0, z: -38 },
      { x: -2, y: 0, z: -40 },
      { x: 0, y: 0, z: -38 },
      { x: 2, y: 0, z: -40 },
      { x: 4, y: 0, z: -38 },
    ],
    buyBarriers: [
      box('nc_barrier_atk_a', -22, 0, 20, 24, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('nc_barrier_atk_mid', 0, 0, 18, 18, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('nc_barrier_atk_b', 22, 0, 20, 24, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('nc_barrier_def_a', -22, 0, -18, 24, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
      box('nc_barrier_def_mid', 0, 0, -16, 18, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
      box('nc_barrier_def_b', 22, 0, -18, 24, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
    ],
    bombSites: [
      { id: 'A', name: 'A PLAZA', center: { x: -25, y: 0, z: -12 }, radius: 5.8 },
      { id: 'B', name: 'B ARCADE', center: { x: 25, y: 0, z: -12 }, radius: 5.8 },
    ],
    callouts: [
      { name: 'ATK SPAWN', x: 0, z: 38 },
      { name: 'DEF SPAWN', x: 0, z: -38 },
      { name: 'MID PLAZA', x: 0, z: 0 },
      { name: 'A SITE', x: -25, z: -12 },
      { name: 'A MAIN', x: -25, z: 14 },
      { name: 'B SITE', x: 25, z: -12 },
      { name: 'B MAIN', x: 25, z: 14 },
    ],
    geometry: [
      box('nc_floor', 0, -1, 0, 82, 1, 92, 'floor', '#1e293b'),
      ...perimeterWalls('nc', 40, 45, 9, '#334155'),

      // Skyscraper outer towers & lane dividers (creating A, Mid, B lanes)
      box('nc_bld_mid_l1', -11, 0, 10, 6, 8, 22, 'concrete', '#283548'),
      box('nc_bld_mid_l2', -11, 0, -20, 6, 8, 16, 'concrete', '#283548'),
      box('nc_bld_mid_r1', 11, 0, 10, 6, 8, 22, 'concrete', '#283548'),
      box('nc_bld_mid_r2', 11, 0, -20, 6, 8, 16, 'concrete', '#283548'),

      // Skyline upper architectural tiers & cyber skybridge
      box('nc_skybridge', 0, 6.2, 14, 16, 1.2, 2.5, 'metal', '#334155'),
      box('nc_skybridge_trim', 0, 5.55, 14, 15.8, 0.2, 2.7, 'neon', '#38bdf8', '#38bdf8'),
      box('nc_tower_nw', -35, 8, -38, 10, 12, 10, 'concrete', '#1e293b'),
      box('nc_tower_ne', 35, 8, -38, 10, 12, 10, 'concrete', '#1e293b'),
      box('nc_tower_nw_neon', -35, 14, -33, 8, 0.4, 0.4, 'neon', '#f43f5e', '#f43f5e'),
      box('nc_tower_ne_neon', 35, 14, -33, 8, 0.4, 0.4, 'neon', '#00f5d4', '#00f5d4'),

      // Neon trim strips on buildings
      box('nc_neon_1', -7.9, 4.5, 10, 0.25, 0.35, 20, 'neon', '#00f5d4', '#00f5d4'),
      box('nc_neon_2', 7.9, 4.5, 10, 0.25, 0.35, 20, 'neon', '#ec4899', '#ec4899'),
      box('nc_neon_3', -7.9, 4.5, -20, 0.25, 0.35, 14, 'neon', '#38bdf8', '#38bdf8'),
      box('nc_neon_4', 7.9, 4.5, -20, 0.25, 0.35, 14, 'neon', '#f59e0b', '#f59e0b'),
      box('nc_neon_base_l', -14.1, 0.2, 10, 0.2, 0.3, 21, 'neon', '#0ea5e9', '#0ea5e9'),
      box('nc_neon_base_r', 14.1, 0.2, 10, 0.2, 0.3, 21, 'neon', '#f43f5e', '#f43f5e'),

      // Mid tactical cover & center kiosk
      box('nc_mid_kiosk', 0, 0, 0, 5, 3.2, 5, 'metal', '#334155'),
      box('nc_mid_neon_top', 0, 3.2, 0, 5.4, 0.3, 5.4, 'neon', '#a855f7', '#a855f7'),
      box('nc_mid_box_s', -4.5, 0, 10, 2.2, 1.5, 2.2, 'crate', '#475569', undefined, true),
      box('nc_mid_box_n', 4.5, 0, -10, 2.2, 1.5, 2.2, 'crate', '#475569', undefined, true),

      // A Site (West) cover & sniper heaven/catwalk platform
      box('nc_a_pillar', -25, 0, -12, 2.8, 5, 2.8, 'concrete', '#334155'),
      box('nc_a_crate_1', -30, 0, -15, 2.5, 1.8, 2.5, 'crate', '#0284c7', undefined, true),
      box('nc_a_crate_2', -20, 0, -8, 2.2, 1.5, 2.2, 'crate', '#475569', undefined, true),
      box('nc_a_back_wall', -33, 0, -24, 12, 4.5, 2, 'concrete', '#1e293b'),
      box('nc_a_entry_cover', -27, 0, 6, 4, 2.2, 2, 'concrete', '#334155'),
      // Elevated rooftop walkway overlooking A
      box('nc_a_roof', -36, 0, -4, 6, 2.0, 14, 'metal', '#1e293b'),
      box('nc_a_ramp_1', -36, 0, 4.5, 4, 0.7, 3, 'metal', '#334155'),
      box('nc_a_ramp_2', -36, 0, 2.0, 4, 1.4, 2.5, 'metal', '#334155'),

      // B Site (East) arcade pillars & cover
      box('nc_b_pillar_1', 25, 0, -12, 3, 5, 3, 'concrete', '#334155'),
      box('nc_b_crate_1', 20, 0, -16, 2.4, 1.7, 2.4, 'crate', '#db2777', undefined, true),
      box('nc_b_crate_2', 30, 0, -7, 2.4, 1.6, 2.4, 'crate', '#475569', undefined, true),
      box('nc_b_screen', 33, 0, -23, 10, 4.5, 2, 'concrete', '#1e293b'),
      box('nc_b_entry_cover', 27, 0, 6, 4, 2.2, 2, 'concrete', '#334155'),
      // Elevated rooftop balcony overlooking B
      box('nc_b_roof', 36, 0, -4, 6, 2.0, 14, 'metal', '#1e293b'),
      box('nc_b_ramp_1', 36, 0, 4.5, 4, 0.7, 3, 'metal', '#334155'),
      box('nc_b_ramp_2', 36, 0, 2.0, 4, 1.4, 2.5, 'metal', '#334155'),

      // Spawn cover blocks
      box('nc_atk_cov_l', -10, 0, 30, 5, 2.2, 2, 'concrete', '#334155'),
      box('nc_atk_cov_r', 10, 0, 30, 5, 2.2, 2, 'concrete', '#334155'),
      box('nc_def_cov_l', -10, 0, -30, 5, 2.2, 2, 'concrete', '#334155'),
      box('nc_def_cov_r', 10, 0, -30, 5, 2.2, 2, 'concrete', '#334155'),
    ],
  },

  desert_fortress: {
    id: 'desert_fortress',
    name: 'DESERT FORTRESS',
    subtitle: 'Ancient Sandstone Citadel • Long Angles & Tight Chokes',
    themeColor: '#f59e0b',
    skyColor: '#87ceeb',
    fogColor: '#e7c99b',
    ambientColor: '#fde68a',
    sunColor: '#fffbeb',
    bounds: { minX: -42, maxX: 42, minZ: -46, maxZ: 46 },
    attackerSpawns: [
      { x: -4, y: 0, z: 39 },
      { x: -2, y: 0, z: 41 },
      { x: 0, y: 0, z: 39 },
      { x: 2, y: 0, z: 41 },
      { x: 4, y: 0, z: 39 },
    ],
    defenderSpawns: [
      { x: -4, y: 0, z: -39 },
      { x: -2, y: 0, z: -41 },
      { x: 0, y: 0, z: -39 },
      { x: 2, y: 0, z: -41 },
      { x: 4, y: 0, z: -39 },
    ],
    buyBarriers: [
      box('df_barrier_atk_a', -24, 0, 21, 24, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('df_barrier_atk_mid', 0, 0, 19, 18, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('df_barrier_atk_b', 24, 0, 21, 24, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('df_barrier_def_a', -24, 0, -19, 24, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
      box('df_barrier_def_mid', 0, 0, -17, 18, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
      box('df_barrier_def_b', 24, 0, -19, 24, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
    ],
    bombSites: [
      { id: 'A', name: 'A COURTYARD', center: { x: -27, y: 0, z: -13 }, radius: 6.0 },
      { id: 'B', name: 'B VAULT', center: { x: 27, y: 0, z: -13 }, radius: 6.0 },
    ],
    callouts: [
      { name: 'ATK ARCH', x: 0, z: 39 },
      { name: 'DEF CITADEL', x: 0, z: -39 },
      { name: 'MID DOORS', x: 0, z: 0 },
      { name: 'A COURTYARD', x: -27, z: -13 },
      { name: 'A LONG', x: -32, z: 12 },
      { name: 'B VAULT', x: 27, z: -13 },
      { name: 'B TUNNEL', x: 27, z: 14 },
    ],
    geometry: [
      box('df_floor', 0, -1, 0, 86, 1, 94, 'sandstone', '#d6b482'),
      ...perimeterWalls('df', 42, 46, 10, '#c29b61'),

      // Citadel dividing structures
      box('df_wall_l1', -12, 0, 11, 6, 7, 22, 'sandstone', '#b88e56'),
      box('df_wall_l2', -12, 0, -19, 6, 7, 16, 'sandstone', '#b88e56'),
      box('df_wall_r1', 12, 0, 11, 6, 7, 22, 'sandstone', '#b88e56'),
      box('df_wall_r2', 12, 0, -19, 6, 7, 16, 'sandstone', '#b88e56'),

      // Mid double doors & sandstone fountain
      box('df_mid_door_l', -4.5, 0, 0, 4.5, 5, 1.5, 'wood', '#78350f', undefined, true),
      box('df_mid_door_r', 4.5, 0, 0, 4.5, 5, 1.5, 'wood', '#78350f', undefined, true),
      box('df_mid_crate', 0, 0, 11, 2.5, 1.6, 2.5, 'crate', '#92400e', undefined, true),
      box('df_mid_obelisk', 0, 0, -10, 2.4, 4.5, 2.4, 'sandstone', '#a16207'),

      // A Courtyard structures
      box('df_a_monolith', -27, 0, -13, 3.2, 5.5, 3.2, 'sandstone', '#a16207'),
      box('df_a_crate_1', -21, 0, -17, 2.6, 1.7, 2.6, 'crate', '#92400e', undefined, true),
      box('df_a_crate_2', -33, 0, -8, 2.4, 1.8, 2.4, 'crate', '#78350f', undefined, true),
      box('df_a_arch_wall', -27, 0, 5, 12, 5, 2.2, 'sandstone', '#b88e56'),
      // Gap on left side of A arch wall for A Long entry; cover block
      box('df_a_long_cover', -36, 0, 15, 3, 1.8, 3, 'sandstone', '#a16207'),

      // B Vault structures
      box('df_b_pillar_1', 24, 0, -13, 2.8, 6, 2.8, 'sandstone', '#a16207'),
      box('df_b_pillar_2', 32, 0, -13, 2.8, 6, 2.8, 'sandstone', '#a16207'),
      box('df_b_crate_1', 27, 0, -19, 2.6, 1.7, 2.6, 'crate', '#92400e', undefined, true),
      box('df_b_crate_2', 20, 0, -6, 2.2, 1.6, 2.2, 'crate', '#78350f', undefined, true),
      box('df_b_choke_l', 18, 0, 6, 5, 5.5, 2.5, 'sandstone', '#b88e56'),
      box('df_b_choke_r', 35, 0, 6, 5, 5.5, 2.5, 'sandstone', '#b88e56'),

      // Spawn ramparts
      box('df_atk_rampart', 0, 0, 29, 10, 2.0, 2.5, 'sandstone', '#b88e56'),
      box('df_def_rampart', 0, 0, -29, 10, 2.0, 2.5, 'sandstone', '#b88e56'),
    ],
  },

  industrial_complex: {
    id: 'industrial_complex',
    name: 'INDUSTRIAL COMPLEX',
    subtitle: 'Heavy Cargo Foundry • Containers & Underground Connector',
    themeColor: '#22c55e',
    skyColor: '#1f2937',
    fogColor: '#374151',
    ambientColor: '#6b7280',
    sunColor: '#e5e7eb',
    bounds: { minX: -42, maxX: 42, minZ: -45, maxZ: 45 },
    attackerSpawns: [
      { x: -4, y: 0, z: 38 },
      { x: -2, y: 0, z: 40 },
      { x: 0, y: 0, z: 38 },
      { x: 2, y: 0, z: 40 },
      { x: 4, y: 0, z: 38 },
    ],
    defenderSpawns: [
      { x: -4, y: 0, z: -38 },
      { x: -2, y: 0, z: -40 },
      { x: 0, y: 0, z: -38 },
      { x: 2, y: 0, z: -40 },
      { x: 4, y: 0, z: -38 },
    ],
    buyBarriers: [
      box('ic_barrier_atk_a', -23, 0, 20, 24, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('ic_barrier_atk_mid', 0, 0, 18, 18, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('ic_barrier_atk_b', 23, 0, 20, 24, 5, 0.4, 'barrier', '#00f5d4', '#00f5d4'),
      box('ic_barrier_def_a', -23, 0, -18, 24, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
      box('ic_barrier_def_mid', 0, 0, -16, 18, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
      box('ic_barrier_def_b', 23, 0, -18, 24, 5, 0.4, 'barrier', '#f43f5e', '#f43f5e'),
    ],
    bombSites: [
      { id: 'A', name: 'A REACTOR BAY', center: { x: -26, y: 0, z: -12 }, radius: 5.8 },
      { id: 'B', name: 'B CARGO YARD', center: { x: 26, y: 0, z: -12 }, radius: 5.8 },
    ],
    callouts: [
      { name: 'LOADING DOCK', x: 0, z: 38 },
      { name: 'CONTROL BAY', x: 0, z: -38 },
      { name: 'BOILER MID', x: 0, z: 0 },
      { name: 'A REACTOR', x: -26, z: -12 },
      { name: 'B CARGO', x: 26, z: -12 },
    ],
    geometry: [
      box('ic_floor', 0, -1, 0, 86, 1, 92, 'concrete', '#262626'),
      ...perimeterWalls('ic', 42, 45, 9, '#3f3f46'),

      // Factory warehouse walls dividing lanes
      box('ic_wh_l1', -11, 0, 10, 5.5, 7, 20, 'metal', '#334155'),
      box('ic_wh_l2', -11, 0, -19, 5.5, 7, 16, 'metal', '#334155'),
      box('ic_wh_r1', 11, 0, 10, 5.5, 7, 20, 'metal', '#334155'),
      box('ic_wh_r2', 11, 0, -19, 5.5, 7, 16, 'metal', '#334155'),

      // Shipping containers in Mid & B Cargo Yard
      box('ic_cont_mid', 0, 0, 1, 6, 3.2, 3.2, 'metal', '#15803d'),
      box('ic_cont_mid_top', 0, 3.2, 1, 5.8, 0.2, 3.0, 'neon', '#22c55e', '#22c55e'),
      box('ic_cont_b1', 26, 0, -12, 3.2, 3.2, 7.5, 'metal', '#b91c1c'),
      box('ic_cont_b2', 34, 0, -18, 7.5, 3.2, 3.2, 'metal', '#1d4ed8'),
      box('ic_cont_b3', 20, 0, -4, 3, 1.8, 3, 'crate', '#ca8a04', undefined, true),
      box('ic_cont_b_entry', 29, 0, 9, 6, 3.2, 3.2, 'metal', '#ea580c'),

      // A Reactor Bay vats & walkways
      box('ic_a_reactor', -26, 0, -12, 4, 5.5, 4, 'metal', '#0f766e'),
      box('ic_a_glow', -26, 3.5, -12, 4.2, 0.4, 4.2, 'neon', '#14b8a6', '#14b8a6'),
      box('ic_a_crate_1', -32, 0, -16, 2.5, 1.8, 2.5, 'crate', '#ca8a04', undefined, true),
      box('ic_a_crate_2', -20, 0, -8, 2.5, 1.8, 2.5, 'crate', '#475569', undefined, true),
      box('ic_a_choke', -27, 0, 8, 7, 4, 2.5, 'metal', '#3f3f46'),

      // Underground-style covered tunnel corridor on East-Mid flank (walkable roof & tunnel walls)
      box('ic_tunnel_roof', 0, 4.0, -4, 16, 0.8, 12, 'metal', '#27272a'),
      box('ic_spawn_cov_atk', 0, 0, 29, 8, 2.2, 2, 'metal', '#52525b'),
      box('ic_spawn_cov_def', 0, 0, -29, 8, 2.2, 2, 'metal', '#52525b'),
    ],
  },
};

export const MAP_LIST = Object.values(MAPS);
