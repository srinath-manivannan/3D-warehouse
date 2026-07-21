// Central Inventory feed importer.
// Takes the external team's nested JSON (mini warehouse → storage → rack →
// level → bay → pallet products, plus gates/paths) and builds a complete
// planner warehouse from it. Tolerant of field-name variants, converts units
// (M · CM · FEET · INCH), de-duplicates ids, and reports warnings instead of
// crashing. Contract sample: db/central-inventory-sample.json.
import { colorFor } from './inventory.js';
import { RACK_TYPE_KEYS } from './config.js';

const UNITS = { M: 1, METER: 1, METRE: 1, CM: 0.01, CENTIMETER: 0.01, CENTIMETRE: 0.01, MM: 0.001, FEET: 0.3048, FT: 0.3048, FOOT: 0.3048, INCH: 0.0254, IN: 0.0254 };

const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : d));
const pick = (o, ...keys) => { for (const k of keys) { if (o && o[k] != null) return o[k]; } return undefined; };
const arr = (v) => (Array.isArray(v) ? v : []);
const r2 = (v) => Math.round(v * 100) / 100;

function unitScale(u, fallback, warnings, where) {
  if (u == null) return fallback;
  const s = UNITS[String(u).trim().toUpperCase()];
  if (s == null) { warnings.push(`${where}: unknown unit "${u}" — used ${fallback === 1 ? 'M' : 'parent unit'}`); return fallback; }
  return s;
}

function mapZtype(t) {
  const s = String(t || '').toLowerCase();
  if (s.includes('receiv')) return 'Receiving';
  if (s.includes('dispatch') || s.includes('outbound')) return 'Dispatch';
  if (s.includes('pick')) return 'Picking';
  if (s.includes('pack')) return 'Packing';
  if (s.includes('stag')) return 'Staging';
  return 'Storage';
}

function mapRtype(t) {
  const s = String(t || '').toLowerCase();
  if (s.includes('heavy')) return 'Type 1 Heavy Duty Shelving';
  if (s.includes('cantilever')) return 'Cantilever Arm Racking';
  if (s.includes('mobile') || s.includes('trolley')) return 'Mobile Shelving Trolley';
  if (s.includes('flow')) return 'Carton Flow Racks';
  if (s.includes('long box') || s.includes('longbox')) return 'Long Box Storage Racking';
  const exact = RACK_TYPE_KEYS.find((k) => k.toLowerCase() === s);
  return exact || 'Longspan Shelving';
}

// feed → { name, bld, elements, warnings }
export function importCentralInventory(feed, opts = {}) {
  const warnings = [];
  if (!feed || typeof feed !== 'object') throw new Error('Feed is not a JSON object');
  // accept a bare array of mini warehouses too
  if (Array.isArray(feed)) feed = { mini_warehouses: feed };

  const rootScale = unitScale(feed.unit, 1, warnings, 'root');
  const cornerCoords = String(feed.coords || 'corner').toLowerCase() !== 'center';
  const relative = feed.relative !== false;   // children positioned inside their parent by default
  const elements = [];
  const usedIds = new Set();
  let counter = 0;

  const makeId = (type, rawId) => {
    let id = `ci-${type}-${rawId != null ? String(rawId) : ++counter}`;
    while (usedIds.has(id)) { id = `ci-${type}-${rawId}-${++counter}`; warnings.push(`duplicate id "${rawId}" — renamed`); }
    usedIds.add(id);
    return id;
  };

  // geometry: unit-scale + corner→centre + relative→absolute (parent = top-left, metres)
  const rect = (o, scale, parentTL) => {
    const w = num(pick(o, 'w', 'width')) * scale;
    const h = num(pick(o, 'h', 'height', 'length', 'l')) * scale;
    let x = num(pick(o, 'x', 'left')) * scale;
    let y = num(pick(o, 'y', 'top')) * scale;
    if (relative && parentTL) { x += parentTL.x; y += parentTL.y; }
    if (cornerCoords) { x += w / 2; y += h / 2; }
    return { x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
  };

  const addPaths = (o, scale, parentTL, where) => {
    for (const g of arr(pick(o, 'gates', 'doors', 'entrances'))) {
      const gs = unitScale(g.unit, scale, warnings, `${where} gate`);
      const r = rect(g, gs, parentTL);
      elements.push({ id: makeId('door', g.id), type: 'door', name: g.name || 'Gate', ...r });
    }
    for (const p of arr(pick(o, 'paths', 'lanes', 'ways'))) {
      const ps = unitScale(p.unit, scale, warnings, `${where} path`);
      const kindRaw = String(pick(p, 'kind', 'type') || 'walk').toLowerCase();
      const kind = /car|fork|vehicle|drive/.test(kindRaw) ? 'car' : 'walk';
      const r = rect(p, ps, parentTL);
      elements.push({ id: makeId(kind, p.id), type: kind, name: p.name || (kind === 'car' ? 'Car / forklift way' : 'Walk path'), ...r });
    }
  };

  const minis = arr(pick(feed, 'mini_warehouses', 'miniWarehouses', 'minis', 'buildings'));
  if (!minis.length) warnings.push('feed has no mini_warehouses');

  for (const m of minis) {
    const mScale = unitScale(m.unit, rootScale, warnings, `mini "${m.name || m.id}"`);
    const mr = rect(m, mScale, null);
    if (mr.w <= 0 || mr.h <= 0) { warnings.push(`mini "${m.name || m.id}" has no size — skipped`); continue; }
    elements.push({ id: makeId('mini', m.id), type: 'mini', name: m.name || `Mini WH ${m.code || ''}`.trim(), extCode: m.code, ...mr });
    const mTL = { x: mr.x - mr.w / 2, y: mr.y - mr.h / 2 };
    addPaths(m, mScale, mTL, `mini "${m.name || m.id}"`);

    for (const st of arr(pick(m, 'storages', 'zones', 'areas'))) {
      const zScale = unitScale(st.unit, mScale, warnings, `storage "${st.name || st.id}"`);
      const zr = rect(st, zScale, mTL);
      if (zr.w <= 0 || zr.h <= 0) { warnings.push(`storage "${st.name || st.id}" has no size — skipped`); continue; }
      elements.push({ id: makeId('zone', st.id), type: 'zone', ztype: mapZtype(pick(st, 'type', 'ztype', 'kind')), name: st.name || 'Storage', extCode: st.code, ...zr });
      const zTL = { x: zr.x - zr.w / 2, y: zr.y - zr.h / 2 };

      for (const rk of arr(pick(st, 'racks', 'shelves'))) {
        const rScale = unitScale(rk.unit, zScale, warnings, `rack "${rk.name || rk.id}"`);
        const bays = Math.max(1, Math.round(num(pick(rk, 'bays', 'columns', 'cols'), 3)));
        const bayW = num(pick(rk, 'bay_width', 'bayW', 'column_width', 'colW'), 1.2) * rScale;
        const depth = num(pick(rk, 'depth', 'd'), 1.1) * rScale;
        const levelCount = Math.max(1, Math.round(num(pick(rk, 'levels', 'level_count', 'levelCount'), 3)));
        const rotRaw = num(pick(rk, 'rotation', 'rot'), 0);
        let x = num(pick(rk, 'x', 'left')) * rScale;
        let y = num(pick(rk, 'y', 'top')) * rScale;
        if (relative) { x += zTL.x; y += zTL.y; }
        const fw = (rotRaw ? depth : bays * bayW), fh = (rotRaw ? bays * bayW : depth);
        if (cornerCoords) { x += fw / 2; y += fh / 2; }

        // stock: level/bay pallets → claimed bays with lots
        const levels = {};
        for (const s of arr(pick(rk, 'stock', 'pallets', 'inventory', 'bins'))) {
          let lv = Math.round(num(pick(s, 'level', 'level_no', 'l'), 1));
          let by = Math.round(num(pick(s, 'bay', 'bay_no', 'column', 'b'), 1));
          if (lv >= 1) lv -= 1;                       // feed is 1-based per the contract
          if (by >= 1) by -= 1;
          if (lv < 0 || lv >= levelCount || by < 0 || by >= bays) {
            warnings.push(`rack "${rk.name || rk.id}": pallet at level ${lv + 1}/bay ${by + 1} outside the rack — skipped`);
            continue;
          }
          const lots = [];
          for (const p of arr(pick(s, 'products', 'items', 'lots'))) {
            const box = pick(p, 'size', 'box', 'dimensions') || {};
            const bScale = unitScale(pick(p, 'unit') ?? pick(s, 'unit'), rScale, warnings, 'product');
            const qty = Math.max(1, Math.round(num(pick(p, 'qty', 'quantity', 'count'), 1)));
            lots.push({
              sku: String(pick(p, 'sku', 'code', 'id') || `SKU-${++counter}`),
              item: String(pick(p, 'name', 'item', 'product') || 'Product'),
              category: String(pick(p, 'category', 'cat') || 'General'),
              color: colorFor(String(pick(p, 'category', 'cat') || '')),
              count: qty,
              x: r2(num(box.x, 0.3) * bScale), y: r2(num(box.y, 0.3) * bScale), z: r2(num(box.z, 0.3) * bScale),
            });
          }
          if (!levels[lv]) levels[lv] = { item: '', count: 0, x: 0.6, y: 0.5, z: 0.8, bays: {} };
          levels[lv].bays[by] = lots;
        }

        elements.push({
          id: makeId('rack', rk.id), type: 'rack', name: rk.name || 'Rack', extCode: rk.code,
          x: r2(x), y: r2(y), bays, bayW: r2(bayW), depth: r2(depth), levelCount,
          rot: rotRaw ? 90 : 0, rtype: mapRtype(pick(rk, 'rack_type', 'rtype', 'type')),
          levels, fill: 0,
        });
      }
    }
  }
  addPaths(feed, rootScale, null, 'site');

  // site size: given, else bounding box of everything + margin
  let W = num(pick(feed, 'width', 'W')) * rootScale;
  let L = num(pick(feed, 'length', 'L', 'height')) * rootScale;
  if (W <= 0 || L <= 0) {
    let mx = 0, my = 0;
    for (const e of elements) {
      const w = e.type === 'rack' ? (e.rot ? e.depth : e.bays * e.bayW) : e.w;
      const h = e.type === 'rack' ? (e.rot ? e.bays * e.bayW : e.depth) : e.h;
      mx = Math.max(mx, e.x + w / 2); my = Math.max(my, e.y + h / 2);
    }
    W = Math.max(8, Math.ceil(mx + 2)); L = Math.max(8, Math.ceil(my + 2));
    warnings.push(`site size not given — computed ${W} × ${L} m from content`);
  }

  const name = feed.name || feed.warehouse_id || 'Central Import';
  return { name: String(name), bld: { W: r2(W), L: r2(L) }, elements, warnings };
}
