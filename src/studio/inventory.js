// Central Inventory integration layer.
// TODAY: returns sample data (simulated API).
// LATER: replace `fetchInventory` body with a real call, e.g.
//   const res = await fetch(`${API}/inventory?warehouse=${id}`, { headers });
//   return (await res.json()).items;
// Keep the returned shape identical and everything else keeps working.

export const CATEGORY_COLOR = {
  Mobiles: '#4f8cff', Computers: '#00b8d4', Television: '#e84393', Appliances: '#f2c200',
  Laundry: '#16c79a', Audio: '#e6a52e', Home: '#ff7a59', Wearables: '#2ecc71', Accessories: '#9b6dff',
};
export const colorFor = (cat) => CATEGORY_COLOR[cat] || '#7f8ea3';

// Full SKU master (WMS core-entity shape): dims (box, m) · weight (kg, boxed) · abcClass (velocity) · gtin.
// A = fast movers (~70% of picks) → golden bins near dispatch. C = slow movers → far bins.
export const SAMPLE_INVENTORY = [
  { sku: 'MOB-RN13',  name: 'Redmi Note 13',     category: 'Mobiles',     box: { x: 0.18, y: 0.10, z: 0.05 }, qty: 260, weight: 0.45, abcClass: 'A', gtin: '8901234000013' },
  { sku: 'LAP-HP14',  name: 'HP Laptop 14"',     category: 'Computers',   box: { x: 0.40, y: 0.30, z: 0.06 }, qty: 90,  weight: 2.6,  abcClass: 'B', gtin: '8901234000141' },
  { sku: 'TV-SM43',   name: 'Samsung TV 43"',    category: 'Television',  box: { x: 1.05, y: 0.15, z: 0.65 }, qty: 34,  weight: 12.5, abcClass: 'C', gtin: '8901234000431' },
  { sku: 'APP-REF',   name: 'Refrigerator 250L', category: 'Appliances',  box: { x: 0.62, y: 0.65, z: 1.70 }, qty: 18,  weight: 48,   abcClass: 'C', gtin: '8901234002501' },
  { sku: 'WSH-FL7',   name: 'Washing Machine',   category: 'Laundry',     box: { x: 0.60, y: 0.60, z: 0.85 }, qty: 24,  weight: 62,   abcClass: 'C', gtin: '8901234000701' },
  { sku: 'AUD-BOAT',  name: 'boAt Headphones',   category: 'Audio',       box: { x: 0.22, y: 0.20, z: 0.10 }, qty: 300, weight: 0.5,  abcClass: 'A', gtin: '8901234000306' },
  { sku: 'HOM-MXR',   name: 'Mixer Grinder',     category: 'Home',        box: { x: 0.35, y: 0.30, z: 0.35 }, qty: 70,  weight: 4.2,  abcClass: 'B', gtin: '8901234000707' },
  { sku: 'WEAR-WCH',  name: 'Smart Watch',       category: 'Wearables',   box: { x: 0.12, y: 0.10, z: 0.08 }, qty: 200, weight: 0.3,  abcClass: 'B', gtin: '8901234000208' },
  { sku: 'ACC-PBNK',  name: 'Power Bank 20k',    category: 'Accessories', box: { x: 0.16, y: 0.08, z: 0.03 }, qty: 480, weight: 0.5,  abcClass: 'A', gtin: '8901234004809' },
  { sku: 'MOB-IP15',  name: 'iPhone 15',         category: 'Mobiles',     box: { x: 0.16, y: 0.09, z: 0.05 }, qty: 120, weight: 0.4,  abcClass: 'A', gtin: '8901234001505' },
];

// Simulated API call — swap the body for a real fetch later.
export function fetchInventory() {
  return new Promise((resolve) => {
    setTimeout(() => resolve(SAMPLE_INVENTORY.map((p) => ({ ...p, box: { ...p.box } }))), 450);
  });
}

const LEVEL_H = 1.4; // must match the 3D view

// Realistic quantity for one level: small items pack in hundreds, big items just a few.
const levelQty = (rack, p) => {
  const cellVol = (rack.bays * rack.bayW) * rack.depth * LEVEL_H;
  const boxVol = Math.max(0.0004, p.box.x * p.box.y * p.box.z);
  return Math.min(p.qty, Math.max(1, Math.round((cellVol / boxVol) * 0.22)));
};

// LEGACY (demo only) — spreads the catalogue round-robin for visual variety.
// Real placement now lives in slotting.js (directedPutAway): ABC velocity,
// heavy-items-low and consolidation, with true shelf-capacity maths.
export function assignInventory(racks, inventory) {
  const updates = [];
  const usedSkus = new Set();
  let idx = 0;
  let placed = 0;

  for (const r of racks) {
    const levels = {};
    for (let l = 0; l < (r.levelCount || 3); l++) {
      const p = inventory[idx % inventory.length]; idx++;
      const count = levelQty(r, p);
      placed += count;
      usedSkus.add(p.sku);
      levels[l] = { item: p.name, sku: p.sku, category: p.category, color: colorFor(p.category), count, x: p.box.x, y: p.box.y, z: p.box.z };
    }
    updates.push({ id: r.id, levels });
  }

  const leftover = Math.max(0, inventory.length - usedSkus.size); // SKUs not placed yet
  return { updates, leftover, placed, skus: usedSkus.size };
}
