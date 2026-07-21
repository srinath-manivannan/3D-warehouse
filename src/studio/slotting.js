// Directed put-away — the slotting engine.
// Replaces the old round-robin demo fill with the three real rules:
//   1. ABC velocity  — A-class SKUs go to racks nearest Dispatch (golden bins),
//                      C-class to the farthest racks.
//   2. Heavy low     — heavy items only on the bottom level(s); never overhead.
//   3. Consolidation — one SKU fills a level to true shelf capacity before a
//                      new level is opened (uses shelfCapacity, no fudge factor).
// Anything that cannot fit on shelving (e.g. taller than the level height)
// comes back in `exceptions` so the planner can give it floor/bulk storage.

import { shelfCapacity, LEVEL_HEIGHT } from './binPacking.js';
import { colorFor } from './inventory.js';

const HEAVY_KG = 20;    // >= this → bottom level only
const MEDIUM_KG = 8;    // >= this → bottom two levels

const center = (els) => {
  if (!els.length) return null;
  return {
    x: els.reduce((s, e) => s + e.x, 0) / els.length,
    y: els.reduce((s, e) => s + e.y, 0) / els.length,
  };
};

// Where "dispatch" is for distance scoring: Dispatch zone → Packing zone → gate → floor origin.
export function dispatchPoint(zones, doors) {
  return center(zones.filter((z) => z.ztype === 'Dispatch'))
      || center(zones.filter((z) => z.ztype === 'Packing'))
      || center(doors)
      || { x: 0, y: 0 };
}

// Preferred level order for a SKU, honouring weight rules and the golden zone.
// Golden bin = second level (waist height) when it exists; bottom is L1.
function levelOrder(p, levelCount) {
  const all = Array.from({ length: levelCount }, (_, i) => i);
  const w = p.weight || 0;
  if (w >= HEAVY_KG) return [0];
  if (w >= MEDIUM_KG) return all.slice(0, 2);
  if ((p.abcClass || 'B') === 'A' && levelCount >= 2) {
    // golden first (L2), then bottom, then upwards
    return [1, 0, ...all.slice(2)];
  }
  return all;
}

// racks: layout rack elements · zones/doors: for distance scoring · inventory: SKU list.
// Returns { updates:[{id, levels}], placed, skus, exceptions:[{sku,name,qty,reason}] }.
export function directedPutAway(racks, zones, doors, inventory) {
  const dp = dispatchPoint(zones, doors);

  // rack distance to dispatch (near → far)
  const scored = racks.map((r) => ({ r, d: Math.hypot(r.x - dp.x, r.y - dp.y) }))
                      .sort((a, b) => a.d - b.d);
  const nearFirst = scored.map((s) => s.r);
  const farFirst = [...nearFirst].reverse();

  // free level slots per rack (a level holds ONE sku — matches the data model)
  const slots = new Map(racks.map((r) => [r.id, {}]));            // rackId → levels{}
  const levelUsed = new Map(racks.map((r) => [r.id, new Set()])); // rackId → used level idx

  // A first (nearest racks), then B, then C (farthest racks); big quantities first inside a class
  const order = { A: 0, B: 1, C: 2 };
  const skus = [...inventory].sort((a, b) =>
    (order[a.abcClass || 'B'] - order[b.abcClass || 'B']) || (b.qty - a.qty));

  let placed = 0;
  const placedSkus = new Set();
  const exceptions = [];

  for (const p of skus) {
    const rackList = (p.abcClass === 'C') ? farFirst : nearFirst;
    let remaining = p.qty;

    if ((p.box.z || 0) > LEVEL_HEIGHT) {
      exceptions.push({ sku: p.sku, name: p.name, qty: remaining, reason: `too tall for ${LEVEL_HEIGHT} m shelf — needs floor/bulk storage` });
      continue;
    }

    for (const r of rackList) {
      if (remaining <= 0) break;
      const lvls = levelOrder(p, r.levelCount || 3).filter((l) => l < (r.levelCount || 3));
      for (const l of lvls) {
        if (remaining <= 0) break;
        if (levelUsed.get(r.id).has(l)) continue;
        const capPerBay = shelfCapacity(r.bayW, r.depth, p.box.x, p.box.y, p.box.z);
        const cap = capPerBay * (r.bays || 1);
        if (cap <= 0) continue;
        const count = Math.min(remaining, cap);   // consolidation: fill the level fully
        slots.get(r.id)[l] = {
          item: p.name, sku: p.sku, category: p.category, color: colorFor(p.category),
          count, x: p.box.x, y: p.box.y, z: p.box.z,
          weight: p.weight, abcClass: p.abcClass,
        };
        levelUsed.get(r.id).add(l);
        remaining -= count;
        placed += count;
        placedSkus.add(p.sku);
      }
    }

    if (remaining > 0 && remaining < p.qty) {
      exceptions.push({ sku: p.sku, name: p.name, qty: remaining, reason: 'shelves full — overflow needs more racking' });
    } else if (remaining === p.qty) {
      exceptions.push({ sku: p.sku, name: p.name, qty: remaining, reason: 'no free level fits this item' });
    }
  }

  const updates = racks.map((r) => ({ id: r.id, levels: slots.get(r.id) }));
  return { updates, placed, skus: placedSkus.size, exceptions };
}
