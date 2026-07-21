// Shared constants + helpers for the 2D Warehouse Layout Planner

export const ZONE_TYPES = {
  Receiving: '#2ecc71',
  Storage:   '#4f8cff',
  Picking:   '#f1c40f',
  Packing:   '#ff7a59',
  Staging:   '#9b6dff',
  Dispatch:  '#e84393',
};
export const ZONE_TYPE_KEYS = Object.keys(ZONE_TYPES);

export const PATH_KINDS = {
  walk: { label: 'Walk path', color: '#9fb0c3' },
  car:  { label: 'Car / forklift way', color: '#f2c200' },
};

export const DEFAULT_BUILDING = { W: 44, L: 30 }; // metres (X, Y)
export const GRID = 0.5;

// The six physical rack constructions (from the team's racking catalogue).
// frame = 3D frame colour · the accents are drawn per type in View3D.
export const RACK_TYPES = {
  'Longspan Shelving':           { frame: '#e6a52e', short: 'Longspan' },
  'Type 1 Heavy Duty Shelving':  { frame: '#55657f', short: 'Heavy Duty' },
  'Cantilever Arm Racking':      { frame: '#e2572b', short: 'Cantilever' },
  'Mobile Shelving Trolley':     { frame: '#2f7de1', short: 'Mobile Trolley' },
  'Carton Flow Racks':           { frame: '#16a06a', short: 'Carton Flow' },
  'Long Box Storage Racking':    { frame: '#8e44ad', short: 'Long Box' },
};
export const RACK_TYPE_KEYS = Object.keys(RACK_TYPES);

export const RACK_DEFAULTS = { bays: 3, bayW: 1.2, depth: 1.1, levelCount: 3, levels: {}, fill: 0, rot: 0, rtype: 'Longspan Shelving' };

// Unique ids that stay unique across page reloads (the old counter restarted at 1
// on every reload, so ids of saved elements could collide with new ones).
let _id = 0;
export const uid = (p) => `${p}-${Date.now().toString(36)}${(++_id).toString(36)}`;

export const snap = (v) => Math.round(v / GRID) * GRID;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round1 = (v) => Math.round(v * 10) / 10;
