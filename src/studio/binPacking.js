// Shelf / pallet packing maths — used by the bin editor, pallet picker and 3D views.
export const LEVEL_HEIGHT = 1.4;   // metres — must match the shelf spacing used in View3D.jsx
export const SHELF_MARGIN = 0.9;   // usable fraction of raw bay footprint (matches View3D's tray sizing)

// Straight grid/shelf packing: how many identical upright units (w x d x h) fit on one shelf
// (bayW x depth x LEVEL_HEIGHT). No rotation — a rack level holds one SKU, and large single-SKU
// appliances (washing machines, fridges) sit upright in one orientation on a real shelf, so this
// is both the exact-optimal count for identical items and the realistic one for this domain.
export function shelfCapacity(bayW, depth, w, d, h) {
  if (!w || !d || !h || h > LEVEL_HEIGHT) return 0;
  const cols = Math.floor((bayW * SHELF_MARGIN) / w);
  const rows = Math.floor((depth * SHELF_MARGIN) / d);
  return Math.max(0, cols * rows);
}

// ---- one-pallet maths (a pallet = one bay of one level) --------------------
// A pallet can hold a LIST of lots (mixed products). Each lot packs in a grid:
// full front rows, one after another, front to back — same layout the 3D draws.

const toLots = (ex) => {
  if (!ex) return [];
  const arr = Array.isArray(ex) ? ex : [ex];
  return arr.filter((l) => l && l.count > 0 && l.x && l.y);
};

// Depth used by a list of lots on a pallet of usable width W.
const usedDepth = (W, lots) => {
  let used = 0;
  for (const lot of lots) {
    const cols = Math.max(1, Math.floor(W / lot.x));
    used += Math.ceil(lot.count / cols) * lot.y;
  }
  return used;
};

// Free depth strip left on one pallet. `existing` = one lot, a list of lots, or null.
export function bayFreeSpace(bayW, depth, existing) {
  const W = bayW * SHELF_MARGIN, D = depth * SHELF_MARGIN;
  const used = Math.min(D, usedDepth(W, toLots(existing)));
  return { freeD: Math.max(0, D - used), usedD: used, W, D };
}

// Prediction: how many of `cand` (w×d×h box) fit in the free strip next to existing stock.
export function bayRemainderFit(bayW, depth, existing, cand) {
  if (!cand || !cand.x || !cand.y || !cand.z || cand.z > LEVEL_HEIGHT) return 0;
  const { freeD, W } = bayFreeSpace(bayW, depth, existing);
  if (freeD <= 0) return 0;
  return Math.max(0, Math.floor(W / cand.x) * Math.floor(freeD / cand.y));
}

// Exact check: can ONE more unit of `cand` go on the pallet? (Reuses a partial
// row of the same product, so it is more precise than bayRemainderFit for +1.)
export function bayCanAdd(bayW, depth, lots, cand) {
  if (!cand || !cand.x || !cand.y || !cand.z || cand.z > LEVEL_HEIGHT) return false;
  const W = bayW * SHELF_MARGIN, D = depth * SHELF_MARGIN;
  if (cand.x > W || cand.y > D) return false;
  const after = toLots(lots).map((l) => ({ ...l }));
  const same = after.find((l) => l.sku && cand.sku && l.sku === cand.sku);
  if (same) same.count += 1;
  else after.push({ x: cand.x, y: cand.y, z: cand.z, sku: cand.sku, count: 1 });
  return usedDepth(W, after) <= D + 1e-9;
}

// What sits on pallet (level `lvl`, bay `b`)?  Claimed pallets (hand-mixed) carry
// their own lot list in lvl.bays[b]; unclaimed pallets show their share of the
// level's single-SKU stock (same sequential split the 3D view draws).
export function palletLots(lvl, bays, b) {
  if (!lvl) return { lots: [], claimed: false, inBay: 0 };
  const claimedMap = lvl.bays || {};
  if (claimedMap[b] != null) return { lots: toLots(claimedMap[b]), claimed: true, inBay: 0 };
  const unclaimed = [];
  for (let c = 0; c < bays; c++) if (claimedMap[c] == null) unclaimed.push(c);
  const pos = unclaimed.indexOf(b);
  let inBay = 0;
  if (pos >= 0 && lvl.count && lvl.item) {
    const per = Math.ceil(lvl.count / Math.max(1, unclaimed.length));
    inBay = Math.max(0, Math.min(per, lvl.count - per * pos));
  }
  const lots = inBay > 0
    ? [{ sku: lvl.sku, item: lvl.item, category: lvl.category, color: lvl.color, count: inBay, x: lvl.x, y: lvl.y, z: lvl.z }]
    : [];
  return { lots, claimed: false, inBay };
}

// Totals that include hand-mixed pallets.
export const levelStored = (lvl) => {
  if (!lvl) return 0;
  let n = lvl.count || 0;
  if (lvl.bays) for (const lots of Object.values(lvl.bays)) for (const l of toLots(lots)) n += l.count;
  return n;
};
export const rackStored = (el) =>
  el && el.levels ? Object.values(el.levels).reduce((s, l) => s + levelStored(l), 0) : 0;

// Which product categories live on this rack (sorted by box count, biggest first).
export function rackCategories(el) {
  const sums = new Map();
  const add = (cat, n) => { if (cat && n) sums.set(cat, (sums.get(cat) || 0) + n); };
  if (el && el.levels) {
    for (const lvl of Object.values(el.levels)) {
      if (!lvl) continue;
      add(lvl.category, lvl.count || 0);
      if (lvl.bays) for (const lots of Object.values(lvl.bays)) for (const l of toLots(lots)) add(l.category, l.count);
    }
  }
  return [...sums.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count);
}
