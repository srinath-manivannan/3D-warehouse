// ---------------------------------------------------------------------------
// Empty-first, interactive warehouse model.
//
//  - You define the BUILDING (W x L x H) and the racking geometry.
//  - The warehouse is created EMPTY: bare racks with empty level slots.
//  - YOU assign a product to any level (click a rack -> pick per level).
//    A tall product (e.g. washing machine / fridge) makes that level taller;
//    the rack automatically re-stacks. Each level can differ in height.
//  - Optional one-click "demo fill" / "clear" helpers.
// ---------------------------------------------------------------------------

function makeRng(seedInit) {
  let seed = seedInit % 2147483647;
  if (seed <= 0) seed += 2147483646;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export const CATEGORIES = {
  Mobiles: '#4f8cff',
  Tablets: '#00cec9',
  Laptops: '#9b6dff',
  Audio: '#2ecc71',
  Wearables: '#1abc9c',
  Televisions: '#ff7a59',
  Microwaves: '#fab1a0',
  'Air Conditioners': '#74b9ff',
  'Washing Machines': '#f1c40f',
  Refrigerators: '#e84393',
  Accessories: '#ffa502',
};
export const CATEGORY_LIST = Object.entries(CATEGORIES).map(([key, color]) => ({ key, color }));

const RAW_PRODUCTS = [
  { id: 'mob-1', name: 'Galaxy S24 Ultra 5G',     brand: 'Samsung',   cat: 'Mobiles',          w: 0.55, d: 0.45, h: 0.32, cartonKg: 12, perCarton: 40, unitValue: 109999 },
  { id: 'mob-2', name: 'iPhone 15 Pro',           brand: 'Apple',     cat: 'Mobiles',          w: 0.55, d: 0.45, h: 0.30, cartonKg: 11, perCarton: 40, unitValue: 119900 },
  { id: 'mob-3', name: 'Redmi Note 13 Pro',       brand: 'Xiaomi',    cat: 'Mobiles',          w: 0.55, d: 0.45, h: 0.34, cartonKg: 13, perCarton: 48, unitValue: 23999 },
  { id: 'tab-1', name: 'Galaxy Tab S9',           brand: 'Samsung',   cat: 'Tablets',          w: 0.60, d: 0.45, h: 0.40, cartonKg: 14, perCarton: 20, unitValue: 72999 },
  { id: 'lap-1', name: 'MacBook Air M3',          brand: 'Apple',     cat: 'Laptops',          w: 0.62, d: 0.46, h: 0.42, cartonKg: 18, perCarton: 10, unitValue: 114900 },
  { id: 'lap-2', name: 'Pavilion Gaming 15',      brand: 'HP',        cat: 'Laptops',          w: 0.64, d: 0.48, h: 0.44, cartonKg: 20, perCarton: 8,  unitValue: 74990 },
  { id: 'aud-1', name: 'WH-1000XM5 Headphones',   brand: 'Sony',      cat: 'Audio',            w: 0.50, d: 0.40, h: 0.45, cartonKg: 9,  perCarton: 24, unitValue: 29990 },
  { id: 'aud-2', name: 'Party Bluetooth Speaker', brand: 'JBL',       cat: 'Audio',            w: 0.52, d: 0.42, h: 0.52, cartonKg: 13, perCarton: 12, unitValue: 12999 },
  { id: 'wea-1', name: 'Watch Series 9',          brand: 'Apple',     cat: 'Wearables',        w: 0.40, d: 0.35, h: 0.28, cartonKg: 6,  perCarton: 50, unitValue: 41900 },
  { id: 'tv-1',  name: '55" 4K QLED TV',          brand: 'Sony',      cat: 'Televisions',      w: 1.35, d: 0.22, h: 0.85, cartonKg: 26, perCarton: 1,  unitValue: 64990 },
  { id: 'tv-2',  name: '65" OLED Smart TV',       brand: 'LG',        cat: 'Televisions',      w: 1.55, d: 0.25, h: 0.98, cartonKg: 33, perCarton: 1,  unitValue: 139990 },
  { id: 'mic-1', name: '30L Convection Microwave',brand: 'IFB',       cat: 'Microwaves',       w: 0.62, d: 0.52, h: 0.42, cartonKg: 16, perCarton: 1,  unitValue: 12490 },
  { id: 'ac-1',  name: '1.5T Inverter Split AC',  brand: 'Daikin',    cat: 'Air Conditioners', w: 1.05, d: 0.38, h: 0.42, cartonKg: 18, perCarton: 1,  unitValue: 41990 },
  { id: 'wm-1',  name: '7kg Front Load Washer',   brand: 'Bosch',     cat: 'Washing Machines', w: 0.68, d: 0.68, h: 0.92, cartonKg: 68, perCarton: 1,  unitValue: 34990 },
  { id: 'wm-2',  name: '6.5kg Top Load Washer',   brand: 'Samsung',   cat: 'Washing Machines', w: 0.62, d: 0.62, h: 1.00, cartonKg: 58, perCarton: 1,  unitValue: 18990 },
  { id: 'ref-1', name: '253L Double Door Fridge', brand: 'Whirlpool', cat: 'Refrigerators',    w: 0.70, d: 0.70, h: 1.62, cartonKg: 60, perCarton: 1,  unitValue: 27990 },
  { id: 'ref-2', name: '564L Side-by-Side Fridge',brand: 'LG',        cat: 'Refrigerators',    w: 0.95, d: 0.78, h: 1.80, cartonKg: 96, perCarton: 1,  unitValue: 78990 },
  { id: 'acc-1', name: '20000mAh Power Bank',     brand: 'Ambrane',   cat: 'Accessories',      w: 0.45, d: 0.35, h: 0.30, cartonKg: 21, perCarton: 30, unitValue: 1799 },
  { id: 'acc-2', name: 'Fast Charger Combo',      brand: 'Poorvika',  cat: 'Accessories',      w: 0.40, d: 0.32, h: 0.26, cartonKg: 14, perCarton: 60, unitValue: 999 },
];
export const PRODUCTS = RAW_PRODUCTS.map((p) => ({ ...p, color: CATEGORIES[p.cat] }));
export const PRODUCT_MAP = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));

export const DEFAULT_CONFIG = {
  name: 'Poorvika Distribution Center',
  bWidth: 26,
  bLength: 32,
  bHeight: 9,
  bayW: 2.7,
  bayD: 1.1,
  aisle: 3.0,
  levelPitch: 1.0,        // default empty-level height (m)
  capacityPerLevel: 1200, // rated load per level (kg)
};

export const PRESETS = {
  Compact:  { bWidth: 18, bLength: 22, bHeight: 7 },
  Standard: { bWidth: 26, bLength: 32, bHeight: 9 },
  Large:    { bWidth: 38, bLength: 50, bHeight: 11 },
  HighBay:  { bWidth: 30, bLength: 44, bHeight: 16 },
};

export const ROW_COLORS = [
  '#4f8cff', '#9b6dff', '#ff7a59', '#2ecc71', '#f1c40f', '#1abc9c',
  '#e84393', '#00cec9', '#fd79a8', '#74b9ff', '#a29bfe', '#ffa502',
  '#55efc4', '#ff7675', '#81ecec', '#fab1a0',
];

export function rowLabel(i) {
  return i < 26 ? String.fromCharCode(65 + i) : `R${i + 1}`;
}

export function computeLayout(cfg) {
  const rowGap = cfg.bayD + cfg.aisle;
  const margin = Math.max(2, cfg.aisle * 0.8);
  const usableW = cfg.bWidth - margin * 2;
  const usableL = cfg.bLength - margin * 2;
  const cols = Math.max(1, Math.floor(usableW / cfg.bayW));
  const rows = Math.max(1, Math.floor((usableL - cfg.bayD) / rowGap) + 1);
  const spanX = cols * cfg.bayW;
  const spanZ = (rows - 1) * rowGap + cfg.bayD;
  const usableHeight = cfg.bHeight - 0.6;
  return {
    rows, cols, rowGap, spanX, spanZ, usableHeight,
    floorW: cfg.bWidth, floorD: cfg.bLength, wallH: cfg.bHeight,
    rowZ0: -((rows - 1) * rowGap) / 2,
    bayX0: -((cols - 1) * cfg.bayW) / 2,
    labelX: -spanX / 2 - 1.8,
    rackH: usableHeight,
  };
}

const CLEARANCE = 0.5;

function makeLevel(pid, cfg) {
  if (!pid) return { empty: true };
  const p = PRODUCT_MAP[pid];
  const innerW = cfg.bayW - 0.3;
  const innerD = cfg.bayD - 0.2;
  let nx = Math.max(1, Math.floor(innerW / (p.w + 0.06)));
  let nz = Math.max(1, Math.floor(innerD / (p.d + 0.06)));
  while (nx * nz > 6) (nx >= nz ? nx-- : nz--);
  const boxCount = nx * nz;
  const units = boxCount * p.perCarton;
  const weight = Math.round(boxCount * p.cartonKg);
  const value = units * p.unitValue;
  return { empty: false, pid, nx, nz, boxCount, units, weight, value };
}

// Recompute level Y positions / heights + rack stats + warnings.
export function restackRack(rack, cfg) {
  const lay = computeLayout(cfg);
  let y = 0;
  const levels = rack.levels.map((l) => {
    const slotH = l.empty ? cfg.levelPitch : PRODUCT_MAP[l.pid].h + CLEARANCE;
    const out = { ...l, y, slotH };
    y += slotH;
    return out;
  });
  const topY = y;

  const occupied = levels.filter((l) => !l.empty);
  const usedKg = occupied.reduce((s, l) => s + l.weight, 0);
  const stockValue = occupied.reduce((s, l) => s + l.value, 0);
  const totalUnits = occupied.reduce((s, l) => s + l.units, 0);
  const capacityKg = cfg.capacityPerLevel * Math.max(1, levels.length);

  const warnings = [];
  if (occupied.length) {
    const top = occupied[occupied.length - 1];
    const topP = PRODUCT_MAP[top.pid];
    if (top.weight > cfg.capacityPerLevel * 0.55) {
      warnings.push({ type: 'danger', text: `CENTER OF GRAVITY: Heavy ${topP.cat} (${top.weight}kg) on top — instability risk.` });
    }
    const baseP = PRODUCT_MAP[occupied[0].pid];
    if (['Mobiles', 'Wearables', 'Tablets'].includes(baseP.cat)) {
      warnings.push({ type: 'warn', text: 'High-value small electronics at base — secure/anti-pilferage zone advised.' });
    }
    if (usedKg > capacityKg) {
      warnings.push({ type: 'danger', text: `OVERWEIGHT: ${usedKg}kg exceeds rated ${capacityKg}kg.` });
    }
  }
  if (topY > lay.usableHeight + 0.05) {
    warnings.push({ type: 'danger', text: `Stack ${topY.toFixed(1)}m exceeds building clear height ${lay.usableHeight.toFixed(1)}m.` });
  }

  return { ...rack, levels, topY, usedKg, stockValue, totalUnits, capacityKg, warnings };
}

// Create an EMPTY warehouse: bare racks with empty level slots, no products.
export function buildEmptyWarehouse(cfg) {
  const lay = computeLayout(cfg);
  const slots = Math.max(1, Math.min(12, Math.floor(lay.usableHeight / cfg.levelPitch)));
  const racks = [];
  for (let r = 0; r < lay.rows; r++) {
    const aisleLabel = rowLabel(r);
    const color = ROW_COLORS[r % ROW_COLORS.length];
    const z = lay.rowZ0 + r * lay.rowGap;
    for (let c = 0; c < lay.cols; c++) {
      const x = lay.bayX0 + c * cfg.bayW;
      const base = {
        id: `${aisleLabel}-${c + 1}`,
        zone: `Aisle ${aisleLabel}`,
        zoneCode: aisleLabel,
        zoneColor: color,
        position: [x, 0, z],
        levels: Array.from({ length: slots }, () => ({ empty: true })),
      };
      racks.push(restackRack(base, cfg));
    }
  }
  return racks;
}

// Assign / clear one level's product, then re-stack that rack.
export function setLevelProduct(rack, levelIndex, pid, cfg) {
  const levels = rack.levels.map((l, i) => (i === levelIndex ? makeLevel(pid, cfg) : l));
  return restackRack({ ...rack, levels }, cfg);
}

// Optional convenience: randomly fill every level (demo), or clear all.
export function fillDemo(racks, cfg) {
  const rng = makeRng(Date.now() % 100000);
  return racks.map((rack) => {
    const levels = rack.levels.map(() =>
      rng() < 0.1 ? { empty: true } : makeLevel(PRODUCTS[Math.floor(rng() * PRODUCTS.length)].id, cfg)
    );
    return restackRack({ ...rack, levels }, cfg);
  });
}
export function clearStock(racks, cfg) {
  return racks.map((rack) =>
    restackRack({ ...rack, levels: rack.levels.map(() => ({ empty: true })) }, cfg)
  );
}

export const formatINR = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
