// Persistence for multiple named warehouse layouts (localStorage-backed).
import { DEFAULT_BUILDING } from './config.js';

const STORE_KEY = 'poorvika_warehouses_v1';
const ACTIVE_KEY = 'poorvika_active_warehouse_v1';

let _wid = 0;
const widGen = () => `wh-${Date.now().toString(36)}-${++_wid}`;

const readStore = () => {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; }
  catch { return {}; }
};
const writeStore = (map) => localStorage.setItem(STORE_KEY, JSON.stringify(map));

export function listWarehouses() {
  return Object.values(readStore()).sort((a, b) => a.createdAt - b.createdAt);
}

export function getActiveId() {
  return localStorage.getItem(ACTIVE_KEY);
}
export function setActiveId(id) {
  localStorage.setItem(ACTIVE_KEY, id);
}

export function createWarehouse(name) {
  const map = readStore();
  const now = Date.now();
  const id = widGen();
  map[id] = { id, name: name || 'New warehouse', bld: { ...DEFAULT_BUILDING }, elements: [], createdAt: now, updatedAt: now };
  writeStore(map);
  return id;
}

export function saveWarehouse(id, { bld, elements }) {
  const map = readStore();
  if (!map[id]) return;
  map[id] = { ...map[id], bld, elements, updatedAt: Date.now() };
  writeStore(map);
}

export function renameWarehouse(id, name) {
  const map = readStore();
  if (!map[id] || !name.trim()) return;
  map[id] = { ...map[id], name: name.trim(), updatedAt: Date.now() };
  writeStore(map);
}

export function deleteWarehouse(id) {
  const map = readStore();
  delete map[id];
  writeStore(map);
}

// guarantees at least one warehouse exists; returns the id to make active
export function ensureSeed() {
  const map = readStore();
  if (Object.keys(map).length) return Object.keys(map)[0];
  const id = createWarehouse('Main Warehouse');
  return id;
}

// merge warehouses from a backup file (same ids overwrite, new ids are added)
export function importWarehouses(list) {
  const map = readStore();
  const now = Date.now();
  for (const w of list) map[w.id] = { ...w, updatedAt: now };
  writeStore(map);
}
