import React, { useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import {
  ZONE_TYPES, ZONE_TYPE_KEYS, PATH_KINDS, RACK_TYPES, RACK_TYPE_KEYS,
  DEFAULT_BUILDING, RACK_DEFAULTS, uid, snap, clamp, round1,
} from './studio/config.js';
import { exportPlanPDF } from './studio/planExport.js';
import { fetchInventory } from './studio/inventory.js';
import { directedPutAway } from './studio/slotting.js';
import { buildAddressBook, rackCodeOf, zoneCodeOf, binCodeOf, miniCodeOf } from './studio/addressing.js';
import { rackStored } from './studio/binPacking.js';
import { exportBinLabelsPDF } from './studio/labelExport.js';
import { runChecks } from './studio/checks.js';
import * as whStore from './studio/warehouseStore.js';
import { importCentralInventory } from './studio/centralImport.js';
import LevelBinCard from './studio/LevelBinCard.jsx';

const View3D = lazy(() => import('./studio/View3D.jsx'));

const TOOLS = [
  { id: 'select', icon: '🖱', label: 'Select', hint: 'Click to select · drag to move · handles to resize' },
  { id: 'mini',   icon: '🏠', label: 'Mini WH', hint: 'Drag to draw a mini warehouse (a building on the site)' },
  { id: 'zone',   icon: '▭',  label: 'Zone',   hint: 'Drag on the floor to draw a zone area (inside a mini warehouse)' },
  { id: 'rack',   icon: '🗄', label: 'Rack',   hint: 'Click inside a zone to drop a rack' },
  { id: 'walk',   icon: '🚶', label: 'Walk path', hint: 'Drag to draw a pedestrian path' },
  { id: 'car',    icon: '🚜', label: 'Car way', hint: 'Drag to draw a forklift / car lane' },
  { id: 'door',   icon: '🚪', label: 'Entrance', hint: 'Click near a wall to place a gate' },
  { id: 'delete', icon: '🗑', label: 'Delete', hint: 'Click an element to delete it' },
];

// bundled Central Inventory sample feeds (db/samples/*.json) — one-click demos
const SAMPLE_GLOB = import.meta.glob('../db/samples/central-sample-*.json');
const SAMPLE_FEEDS = [
  { label: 'S1 Basic',  title: 'Sample 1 — Basic',         file: 'central-sample-1-basic.json', hint: 'Your ZWAR style: storage → rack → level/bay pallets + gate & paths' },
  { label: 'S2 CM',     title: 'Sample 2 — CM units',      file: 'central-sample-2-cm.json',    hint: 'Everything in centimetres — unit conversion demo' },
  { label: 'S3 Roofs',  title: 'Sample 3 — Three roofs',   file: 'central-sample-3-multi.json', hint: 'Three buildings like the sketch · 4 rack types · rotated cantilever' },
  { label: 'S4 Messy',  title: 'Sample 4 — Messy data',    file: 'central-sample-4-messy.json', hint: 'Dirty data: duplicate ids, bad unit, aliases — imports with warnings' },
  { label: 'S5 Feet',   title: 'Sample 5 — Feet & inches', file: 'central-sample-5-feet.json',  hint: 'Feet & inches, center coordinates, absolute positions' },
];

const STEPS = [
  { n: 1, label: 'Define area' },
  { n: 2, label: 'Draw zones' },
  { n: 3, label: 'Place racks (in zones)' },
  { n: 4, label: 'Paths & gates' },
];

// footprint (width, height in metres) for any element — racks honour rotation
function foot(el) {
  if (el.type === 'rack') {
    const w = el.bays * el.bayW, h = el.depth;
    return el.rot ? { w: h, h: w } : { w, h };
  }
  return { w: el.w, h: el.h };
}
const pointIn = (el, px, py) => { const f = foot(el); return Math.abs(px - el.x) <= f.w / 2 && Math.abs(py - el.y) <= f.h / 2; };
const rackFitsZone = (cx, cy, w, h, z) =>
  cx - w / 2 >= z.x - z.w / 2 - 1e-6 && cx + w / 2 <= z.x + z.w / 2 + 1e-6 &&
  cy - h / 2 >= z.y - z.h / 2 - 1e-6 && cy + h / 2 <= z.y + z.h / 2 + 1e-6;

function Stepper({ label, value, set, min = 1, max = 999, step = 1, unit }) {
  return (
    <div className="stepper">
      <span className="stepLabel">{label}</span>
      <div className="stepBtns">
        <button onClick={() => set(clamp(round1(value - step), min, max))}>−</button>
        <b>{value}{unit ? <em>{unit}</em> : null}</b>
        <button onClick={() => set(clamp(round1(value + step), min, max))}>+</button>
      </div>
    </div>
  );
}

export default function App() {
  const [bld, setBld] = useState(DEFAULT_BUILDING);
  const [tool, setTool] = useState('select');
  const [elements, setElements] = useState([]);
  const [selId, setSelId] = useState(null);
  const [view, setView] = useState({ k: 16, tx: 40, ty: 40 });
  const [preview, setPreview] = useState(null);
  const [hover, setHover] = useState(null);
  const [toast, setToast] = useState(null);
  const [badge, setBadge] = useState(null);
  const [hasClip, setHasClip] = useState(false);
  const [show3D, setShow3D] = useState(false);
  const [inspectRackId, setInspectRackId] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [invMeta, setInvMeta] = useState(null);
  const [warehouses, setWarehouses] = useState([]);
  const [activeWhId, setActiveWhId] = useState(null);
  const [whOpen, setWhOpen] = useState(false);
  const [whEditId, setWhEditId] = useState(null);
  const [whEditName, setWhEditName] = useState('');
  const [whNewName, setWhNewName] = useState('');

  const wrapRef = useRef(null);
  const inter = useRef(null);
  const viewRef = useRef(view); viewRef.current = view;
  const toolRef = useRef(tool); toolRef.current = tool;
  const bldRef = useRef(bld); bldRef.current = bld;
  const elsRef = useRef(elements); elsRef.current = elements;
  const selRef = useRef(selId); selRef.current = selId;
  const previewRef = useRef(preview); previewRef.current = preview;
  const whIdRef = useRef(activeWhId); whIdRef.current = activeWhId;
  const skipAutosave = useRef(true);
  const saveTimer = useRef(null);
  const toastTimer = useRef(null);

  const sel = elements.find((e) => e.id === selId) || null;
  const toolInfo = TOOLS.find((t) => t.id === tool);
  const zones = useMemo(() => elements.filter((e) => e.type === 'zone'), [elements]);

  const flash = (msg) => { setToast(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(null), 2200); };

  // ---- fit view on mount / building change ----
  const fit = () => {
    const el = wrapRef.current; if (!el) return;
    const cw = el.clientWidth, ch = el.clientHeight;
    const k = Math.min(cw / (bld.W + 8), ch / (bld.L + 8));
    setView({ k, tx: (cw - bld.W * k) / 2, ty: (ch - bld.L * k) / 2 });
  };
  // ---- load / seed warehouses on mount ----
  useEffect(() => {
    let list = whStore.listWarehouses();
    if (!list.length) whStore.ensureSeed();
    list = whStore.listWarehouses();
    let id = whStore.getActiveId();
    if (!id || !list.find((w) => w.id === id)) id = list[0].id;
    whStore.setActiveId(id);
    const active = list.find((w) => w.id === id);
    setWarehouses(list);
    setActiveWhId(id);
    setBld(active.bld);
    setElements(active.elements);
    /* eslint-disable-next-line */
  }, []);

  // ---- runs whenever the active warehouse changes: arm the autosave skip
  // (so re-loading a warehouse doesn't immediately re-save/overwrite it) and re-fit the view ----
  useEffect(() => {
    if (!activeWhId) return;
    skipAutosave.current = true;
    fit();
    /* eslint-disable-next-line */
  }, [activeWhId]);

  // ---- autosave current layout into the active warehouse ----
  useEffect(() => {
    if (skipAutosave.current) { skipAutosave.current = false; return; }
    if (!activeWhId) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      whStore.saveWarehouse(whIdRef.current, { bld: bldRef.current, elements: elsRef.current });
      setWarehouses(whStore.listWarehouses());
    }, 600);
    return () => clearTimeout(saveTimer.current);
    /* eslint-disable-next-line */
  }, [bld, elements]);

  // ---- warehouse switcher: save / switch / create / rename / delete ----
  const flushSave = () => {
    if (!whIdRef.current) return;
    whStore.saveWarehouse(whIdRef.current, { bld: bldRef.current, elements: elsRef.current });
  };
  const saveNow = () => { flushSave(); setWarehouses(whStore.listWarehouses()); flash('Warehouse saved'); };
  // flush any pending edit immediately if the tab is closed/hidden before the autosave debounce fires
  useEffect(() => {
    const onHide = () => { if (document.hidden) flushSave(); };
    window.addEventListener('beforeunload', flushSave);
    document.addEventListener('visibilitychange', onHide);
    return () => { window.removeEventListener('beforeunload', flushSave); document.removeEventListener('visibilitychange', onHide); };
  }, []);
  const loadWarehouse = (wh) => {
    setActiveWhId(wh.id);
    setBld(wh.bld);
    setElements(wh.elements);
    setSelId(null); setTool('select'); setPreview(null); setRenaming(null);
    hist.current.stack = []; hist.current.lock = true;   // fresh undo history per warehouse
  };
  const switchWarehouse = (id) => {
    if (id === activeWhId) { setWhOpen(false); return; }
    flushSave();
    const wh = whStore.listWarehouses().find((w) => w.id === id);
    if (!wh) return;
    whStore.setActiveId(id);
    loadWarehouse(wh);
    setWarehouses(whStore.listWarehouses());
    setWhOpen(false);
    flash(`Switched to ${wh.name}`);
  };
  const newWarehouse = () => {
    flushSave();
    const name = whNewName.trim() || `Warehouse ${warehouses.length + 1}`;
    const id = whStore.createWarehouse(name);
    whStore.setActiveId(id);
    const list = whStore.listWarehouses();
    loadWarehouse(list.find((w) => w.id === id));
    setWarehouses(list);
    setWhNewName('');
    setWhOpen(false);
    flash(`Created ${name}`);
  };
  const commitRename = () => {
    if (whEditId) whStore.renameWarehouse(whEditId, whEditName);
    setWhEditId(null);
    setWarehouses(whStore.listWarehouses());
  };
  const removeWarehouse = (id) => {
    const list = whStore.listWarehouses();
    if (list.length <= 1) { flash('Keep at least one warehouse'); return; }
    const target = list.find((w) => w.id === id);
    if (!confirm(`Delete "${target?.name}"? This can't be undone.`)) return;
    whStore.deleteWarehouse(id);
    const rest = whStore.listWarehouses();
    if (id === activeWhId) {
      whStore.setActiveId(rest[0].id);
      loadWarehouse(rest[0]);
    }
    setWarehouses(rest);
    flash('Warehouse deleted');
  };
  // ---- backup / restore (protects against browser data loss until a real backend exists) ----
  const importRef = useRef(null);
  const importCentralRef = useRef(null);

  // ---- Central Inventory feed → build a whole new warehouse from external JSON ----
  const importCentralFile = (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const feed = JSON.parse(reader.result);
        const { name, bld: nb, elements: els, warnings } = importCentralInventory(feed);
        const id = whStore.createWarehouse(name);
        whStore.saveWarehouse(id, { bld: nb, elements: els });
        whStore.setActiveId(id);
        const list = whStore.listWarehouses();
        loadWarehouse(list.find((w) => w.id === id));
        setWarehouses(list);
        setWhOpen(false);
        flash(`Imported "${name}" — ${els.length} elements${warnings.length ? ` · ${warnings.length} warning(s), see console` : ''}`);
        if (warnings.length) console.warn('[central-import]', warnings);
      } catch (err) {
        flash(`Import failed: ${err.message}`);
        console.error('[central-import]', err);
      }
    };
    reader.readAsText(file);
  };

  // one-click sample feed: import (or refresh) a warehouse with a FIXED name per sample
  const importSample = async (s) => {
    const key = `../db/samples/${s.file}`;
    const mod = await SAMPLE_GLOB[key]();
    const { bld: nb, elements: els, warnings } = importCentralInventory(mod.default);
    const existing = whStore.listWarehouses().find((w) => w.name === s.title);
    const id = existing ? existing.id : whStore.createWarehouse(s.title);
    whStore.saveWarehouse(id, { bld: nb, elements: els });
    if (warnings.length) console.warn(`[central-import] ${s.title}:`, warnings);
    return { id, els, warnings };
  };
  const loadSampleFeed = async (s) => {
    try {
      const { id, els, warnings } = await importSample(s);
      whStore.setActiveId(id);
      const list = whStore.listWarehouses();
      loadWarehouse(list.find((w) => w.id === id));
      setWarehouses(list);
      setWhOpen(false);
      flash(`${s.title}: ${els.length} elements${warnings.length ? ` · ${warnings.length} warning(s), see console` : ''}`);
    } catch (err) {
      flash(`Sample failed: ${err.message}`);
      console.error('[central-import]', err);
    }
  };
  const loadAllSamples = async () => {
    try {
      let last = null;
      for (const s of SAMPLE_FEEDS) last = (await importSample(s)).id;
      whStore.setActiveId(last);
      const list = whStore.listWarehouses();
      loadWarehouse(list.find((w) => w.id === last));
      setWarehouses(list);
      flash('All 5 sample warehouses loaded — switch between them in this list');
    } catch (err) {
      flash(`Samples failed: ${err.message}`);
      console.error('[central-import]', err);
    }
  };

  const exportBackup = () => {
    flushSave();
    const data = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), warehouses: whStore.listWarehouses() }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `poorvika-warehouses-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    flash('Backup file downloaded');
  };
  const importBackup = (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const list = Array.isArray(data) ? data : data.warehouses;
        if (!Array.isArray(list) || !list.every((w) => w && w.id && w.bld && Array.isArray(w.elements))) { flash('Not a valid backup file'); return; }
        whStore.importWarehouses(list);
        setWarehouses(whStore.listWarehouses());
        flash(`Restored ${list.length} warehouse(s) from backup`);
      } catch { flash('Could not read that backup file'); }
    };
    reader.readAsText(file);
  };

  const activeWh = warehouses.find((w) => w.id === activeWhId) || null;
  const timeAgo = (ts) => {
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };

  // ---- coordinate helpers ----
  const toWorld = (cx, cy) => {
    const r = wrapRef.current.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.tx) / v.k, y: (cy - r.top - v.ty) / v.k };
  };
  const cx = (v) => clamp(snap(v.x), 0, bldRef.current.W);
  const cy = (v) => clamp(snap(v.y), 0, bldRef.current.L);

  const patch = (id, p) => setElements((es) => es.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const del = (id) => { setElements((es) => es.filter((e) => e.id !== id)); setSelId((s) => (s === id ? null : s)); };

  // ---- undo (Ctrl+Z): debounced snapshots of the element list ----
  const hist = useRef({ stack: [], lock: false });
  useEffect(() => {
    if (hist.current.lock) { hist.current.lock = false; return; }
    const t = setTimeout(() => {
      const s = hist.current.stack;
      const snap = JSON.stringify(elements);
      if (s[s.length - 1] !== snap) { s.push(snap); if (s.length > 60) s.shift(); }
    }, 350);
    return () => clearTimeout(t);
  }, [elements]);
  const undo = () => {
    const s = hist.current.stack;
    const cur = JSON.stringify(elsRef.current);
    while (s.length && s[s.length - 1] === cur) s.pop();
    if (!s.length) { flash('Nothing to undo'); return; }
    hist.current.lock = true;
    setElements(JSON.parse(s.pop()));
    setSelId(null);
    flash('Undo');
  };

  // ---- rotate the selected rack 90° (checks it still fits its zone) ----
  const rotateSel = () => {
    const el = elsRef.current.find((e) => e.id === selRef.current);
    if (!el || el.type !== 'rack') return;
    const rot = el.rot ? 0 : 90;
    const f = foot({ ...el, rot });
    const z = elsRef.current.find((zz) => zz.type === 'zone' && pointIn(zz, el.x, el.y));
    let x = el.x, y = el.y;
    if (z) {
      if (f.w > z.w + 1e-6 || f.h > z.h + 1e-6) { flash('Zone is too small to rotate this rack'); return; }
      // keep the rack inside its zone after the flip
      x = clamp(el.x, z.x - z.w / 2 + f.w / 2, z.x + z.w / 2 - f.w / 2);
      y = clamp(el.y, z.y - z.h / 2 + f.h / 2, z.y + z.h / 2 - f.h / 2);
    }
    patch(el.id, { rot, x: snap(x), y: snap(y) });
  };

  // ---- clipboard: copy / cut / paste / duplicate (zone carries its racks) ----
  const clip = useRef(null);
  const mouseRef = useRef(null);

  const groupOf = (el) => {
    if (!el) return [];
    if (el.type === 'zone') return [el, ...elsRef.current.filter((r) => r.type === 'rack' && pointIn(el, r.x, r.y))];
    // a mini warehouse carries every zone and rack inside it (whole building duplicates in one go)
    if (el.type === 'mini') return [el, ...elsRef.current.filter((e) => (e.type === 'zone' || e.type === 'rack') && pointIn(el, e.x, e.y))];
    return [el];
  };
  const copySel = (cut = false) => {
    const el = elsRef.current.find((e) => e.id === selRef.current); if (!el) return;
    const g = groupOf(el);
    clip.current = g.map((x) => JSON.parse(JSON.stringify(x)));
    setHasClip(true);
    flash(`${cut ? 'Cut' : 'Copied'} ${g.length} item${g.length > 1 ? 's' : ''}`);
    if (cut) del(el.id);
  };
  const spawn = (group, dx, dy) => {
    const B = bldRef.current;
    // snap the delta ONCE so the group keeps its internal alignment and stays on-grid
    const sdx = snap(dx), sdy = snap(dy);
    const newEls = group.map((item) => ({
      ...item, id: uid(item.type),
      x: clamp(item.x + sdx, 0, B.W), y: clamp(item.y + sdy, 0, B.L),
    }));
    setElements((es) => [...es, ...newEls]);
    setSelId(newEls[0].id); setTool('select');
    flash(`Pasted ${newEls.length} item${newEls.length > 1 ? 's' : ''}`);
  };
  const paste = () => {
    const g = clip.current; if (!g || !g.length) return;
    const main = g[0];
    const f = foot(main);
    // default: aligned next slot to the right (same row); or drop at the cursor if it's away
    const t = mouseRef.current || { x: main.x + f.w + 1, y: main.y };
    spawn(g, t.x - main.x, t.y - main.y);
  };
  // find the next free, aligned slot for a rack (right along the row, then next rows, inside its zone)
  const freeSlotFor = (el) => {
    const B = bldRef.current, f = foot(el), gap = 1, step = f.w + gap, rowStep = f.h + gap;
    const hit = (x, y) => elsRef.current.some((o) => o.id !== el.id && o.type === 'rack'
      && Math.abs(x - o.x) < (f.w + foot(o).w) / 2 - 0.05 && Math.abs(y - o.y) < (f.h + foot(o).h) / 2 - 0.05);
    const zone = elsRef.current.find((z) => z.type === 'zone' && pointIn(z, el.x, el.y));
    const minX = zone ? zone.x - zone.w / 2 + f.w / 2 : f.w / 2;
    const maxX = zone ? zone.x + zone.w / 2 - f.w / 2 : B.W - f.w / 2;
    const maxY = zone ? zone.y + zone.h / 2 - f.h / 2 : B.L - f.h / 2;
    for (let x = el.x + step; x <= maxX + 0.01; x += step) if (!hit(x, el.y)) return { x, y: el.y };
    for (let y = el.y + rowStep; y <= maxY + 0.01; y += rowStep)
      for (let x = minX; x <= maxX + 0.01; x += step) if (!hit(x, y)) return { x, y };
    return { x: el.x + step, y: el.y }; // fallback
  };
  const duplicateSel = () => {
    const el = elsRef.current.find((e) => e.id === selRef.current); if (!el) return;
    if (el.type === 'rack') {
      const s = freeSlotFor(el);
      spawn([JSON.parse(JSON.stringify(el))], s.x - el.x, s.y - el.y);
    } else {
      spawn(groupOf(el).map((x) => JSON.parse(JSON.stringify(x))), foot(el).w + 1, 0);
    }
  };

  // ---- central inventory sync → directed put-away (ABC velocity · heavy low · consolidation) ----
  const syncInventory = async () => {
    const racks = elsRef.current.filter((e) => e.type === 'rack');
    if (!racks.length) { flash('Place some racks first, then sync inventory'); return; }
    setSyncing(true);
    try {
      const inv = await fetchInventory();
      const zonesNow = elsRef.current.filter((e) => e.type === 'zone');
      const doorsNow = elsRef.current.filter((e) => e.type === 'door');
      const { updates, placed, skus, exceptions } = directedPutAway(racks, zonesNow, doorsNow, inv);
      setElements((es) => es.map((e) => { const u = updates.find((x) => x.id === e.id); return u ? { ...e, levels: u.levels } : e; }));
      setInvMeta({ skus, placed, leftover: exceptions.length, exceptions, filledRacks: updates.filter((u) => Object.keys(u.levels).length).length, ts: new Date() });
      flash(`Put away ${placed} boxes (${skus} SKUs)${exceptions.length ? ` · ${exceptions.length} need attention` : ''}`);
    } catch {
      flash('Inventory sync failed');
    } finally {
      setSyncing(false);
    }
  };
  const clearInventory = () => {
    setElements((es) => es.map((e) => (e.type === 'rack' ? { ...e, levels: {} } : e)));
    setInvMeta(null); flash('Inventory cleared from racks');
  };

  const topmostAt = (px, py) => {
    const order = ['door', 'rack', 'walk', 'car', 'zone', 'mini'];
    for (const t of order) {
      for (let i = elsRef.current.length - 1; i >= 0; i--) {
        const e = elsRef.current[i];
        if (e.type === t && pointIn(e, px, py)) return e;
      }
    }
    return null;
  };
  const zoneAt = (px, py) => { for (let i = zones.length - 1; i >= 0; i--) if (pointIn(zones[i], px, py)) return zones[i]; return null; };

  const handlesOf = (el, hp = 0) => {
    if (!el) return [];
    const f = foot(el);
    const hs = [];
    for (const hx of [-1, 0, 1]) for (const hy of [-1, 0, 1]) {
      if (hx === 0 && hy === 0) continue;
      hs.push({ hx, hy, x: el.x + hx * (f.w / 2 + (hx !== 0 ? hp : 0)), y: el.y + hy * (f.h / 2 + (hy !== 0 ? hp : 0)) });
    }
    return hs;
  };

  // ---- create ----
  const makeZone = (x, y, w, h) => ({ id: uid('zone'), type: 'zone', x, y, w, h, ztype: 'Storage', name: 'Storage' });
  const makeMini = (x, y, w, h) => ({ id: uid('mini'), type: 'mini', x, y, w, h, name: `Mini WH ${elements.filter((e) => e.type === 'mini').length + 1}` });
  const makePath = (x, y, w, h, kind) => ({ id: uid('path'), type: kind, x, y, w, h, name: PATH_KINDS[kind].label });
  const placeRack = (px, py) => {
    const z = zoneAt(px, py);
    if (!z) { flash('Racks can only be placed inside a zone. Draw a zone first.'); return; }
    const w = RACK_DEFAULTS.bays * RACK_DEFAULTS.bayW, h = RACK_DEFAULTS.depth;
    const x = clamp(snap(px), z.x - z.w / 2 + w / 2, z.x + z.w / 2 - w / 2);
    const y = clamp(snap(py), z.y - z.h / 2 + h / 2, z.y + z.h / 2 - h / 2);
    const el = { id: uid('rack'), type: 'rack', x, y, name: `Rack ${elements.filter((a) => a.type === 'rack').length + 1}`, ...RACK_DEFAULTS };
    setElements((es) => [...es, el]); setSelId(el.id); setTool('select');
  };
  const placeDoor = (px, py) => {
    const { W, L } = bld;
    const dl = [px, W - px, py, L - py];
    const m = Math.min(...dl);
    let x = snap(px), y = snap(py), w = 3.2, h = 0.5;
    if (m === dl[0]) { x = 0; h = 3.2; w = 0.5; }
    else if (m === dl[1]) { x = W; h = 3.2; w = 0.5; }
    else if (m === dl[2]) { y = 0; }
    else { y = L; }
    const el = { id: uid('door'), type: 'door', x, y, w, h, name: 'Gate' };
    setElements((es) => [...es, el]); setSelId(el.id); setTool('select');
  };

  // ---- pointer down on canvas ----
  const onDown = (e) => {
    if (e.button === 1 || e.button === 2) { // pan
      inter.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty };
      return;
    }
    const w = toWorld(e.clientX, e.clientY);
    const px = w.x, py = w.y;

    // resize handle hit (fallback; handles also bind their own pointerdown)
    if (tool === 'select' && sel) {
      const hp = 10 / view.k, rad = 11 / view.k;
      const hit = handlesOf(sel, hp).find((h) => Math.abs(px - h.x) <= rad && Math.abs(py - h.y) <= rad);
      if (hit) { const f0 = foot(sel); inter.current = { mode: 'resize', id: sel.id, hx: hit.hx, hy: hit.hy, gx: hit.hx ? px - (sel.x + hit.hx * f0.w / 2) : 0, gy: hit.hy ? py - (sel.y + hit.hy * f0.h / 2) : 0 }; return; }
    }

    if (tool === 'zone' || tool === 'walk' || tool === 'car' || tool === 'mini') {
      inter.current = { mode: 'draw', tool, x0: cx(w), y0: cy(w) };
      setSelId(null);
      setPreview({ x0: cx(w), y0: cy(w), x1: cx(w), y1: cy(w) });
      return;
    }
    if (tool === 'rack') { placeRack(px, py); return; }
    if (tool === 'door') { placeDoor(px, py); return; }

    const top = topmostAt(px, py);
    if (tool === 'delete') { if (top) del(top.id); return; }
    // select tool
    if (top) {
      setSelId(top.id);
      const it = { mode: 'move', id: top.id, px, py, ox: top.x - px, oy: top.y - py, active: false, zone: top.type === 'rack' ? zoneAt(top.x, top.y)?.id : null };
      if (top.type === 'zone') {
        // drag the whole zone together with the racks that live inside it
        it.children = elements.filter((r) => r.type === 'rack' && pointIn(top, r.x, r.y)).map((r) => ({ id: r.id, dx: r.x - top.x, dy: r.y - top.y }));
      }
      if (top.type === 'mini') {
        // drag the whole building with everything inside it
        it.children = elements.filter((e) => (e.type === 'zone' || e.type === 'rack') && pointIn(top, e.x, e.y)).map((e) => ({ id: e.id, dx: e.x - top.x, dy: e.y - top.y }));
      }
      inter.current = it;
    } else setSelId(null);
  };

  // ---- double-click to rename inline ----
  const onDblClick = (e) => {
    const w = toWorld(e.clientX, e.clientY);
    const top = topmostAt(w.x, w.y);
    if (!top) return;
    setSelId(top.id); setTool('select');
    if (top.type === 'rack') { setInspectRackId(top.id); return; }
    setRenaming({ id: top.id });
  };

  // ---- hover for rack tooltip ----
  const onHover = (e) => {
    const w = toWorld(e.clientX, e.clientY);
    mouseRef.current = { x: w.x, y: w.y };
    if (inter.current) return;
    const top = topmostAt(w.x, w.y);
    setHover(top && top.type === 'rack' ? top.id : null);
  };

  // ---- global move/up ----
  useEffect(() => {
    const cxg = (x) => clamp(snap(x), 0, bldRef.current.W);
    const cyg = (y) => clamp(snap(y), 0, bldRef.current.L);

    const badgeAt = (ev, text) => {
      const r = wrapRef.current.getBoundingClientRect();
      setBadge({ x: ev.clientX - r.left + 16, y: ev.clientY - r.top + 16, text });
    };

    const onMove = (ev) => {
      const it = inter.current; if (!it) return;
      if (it.mode === 'pan') { setView((v) => ({ ...v, tx: it.tx + (ev.clientX - it.sx), ty: it.ty + (ev.clientY - it.sy) })); return; }
      const w = toWorld(ev.clientX, ev.clientY);

      if (it.mode === 'draw') {
        const p = { x0: it.x0, y0: it.y0, x1: cxg(w.x), y1: cyg(w.y) };
        setPreview(p);
        badgeAt(ev, `${round1(Math.abs(p.x1 - p.x0))} × ${round1(Math.abs(p.y1 - p.y0))} m`);
        return;
      }

      if (it.mode === 'move') {
        if (!it.active) { if (Math.hypot(w.x - it.px, w.y - it.py) < 0.2) return; it.active = true; }
        const el0 = elsRef.current.find((e) => e.id === it.id); if (!el0) return;
        let nx = cxg(w.x + it.ox), ny = cyg(w.y + it.oy);
        if (el0.type === 'rack') {
          const f = foot(el0);
          const fits = elsRef.current.some((z) => z.type === 'zone' && rackFitsZone(nx, ny, f.w, f.h, z));
          if (!fits) { nx = el0.x; ny = el0.y; }
        }
        badgeAt(ev, `X ${round1(nx)} · Y ${round1(ny)} m`);
        setElements((es) => es.map((el) => {
          if (el.id === it.id) return { ...el, x: nx, y: ny };
          if (it.children) { const ch = it.children.find((c) => c.id === el.id); if (ch) return { ...el, x: nx + ch.dx, y: ny + ch.dy }; }
          return el;
        }));
        return;
      }

      if (it.mode === 'resize') {
        const el0 = elsRef.current.find((e) => e.id === it.id); if (!el0) return;
        const rack = el0.type === 'rack';
        const f = foot(el0);
        const ex = w.x - (it.gx || 0), ey = w.y - (it.gy || 0);   // cancel grab offset (handle sits outside edge)
        let x = el0.x, y = el0.y, W = f.w, H = f.h, bays = el0.bays, depth = el0.depth;
        if (it.hx !== 0) {
          const ax = el0.x - it.hx * f.w / 2;            // opposite edge stays fixed
          const raw = Math.abs(ex - ax);
          if (rack && el0.rot) { depth = Math.max(0.4, snap(raw)); W = depth; }        // rotated: x-axis = depth
          else if (rack) { bays = clamp(Math.round(raw / el0.bayW), 1, 40); W = bays * el0.bayW; }
          else { W = Math.max(0.5, snap(raw)); }
          x = ax + it.hx * W / 2;
        }
        if (it.hy !== 0) {
          const ay = el0.y - it.hy * f.h / 2;
          const rawY = Math.abs(ey - ay);
          if (rack && el0.rot) { bays = clamp(Math.round(rawY / el0.bayW), 1, 40); H = bays * el0.bayW; } // rotated: y-axis = bays
          else { H = Math.max(rack ? 0.4 : 0.5, snap(rawY)); if (rack) depth = H; }
          y = ay + it.hy * H / 2;
        }
        badgeAt(ev, `${round1(W)} × ${round1(H)} m${rack ? ` · ${bays} bays` : ''}`);
        setElements((es) => es.map((el) => {
          if (el.id !== it.id) return el;
          if (rack) return { ...el, x, y, bays, depth };
          return { ...el, x, y, w: W, h: H };
        }));
        return;
      }
    };

    const onUp = () => {
      const it = inter.current; if (!it) return;
      inter.current = null;
      setBadge(null);
      if (it.mode === 'draw') {
        const r = previewRef.current; setPreview(null);
        if (r) {
          const w = Math.abs(r.x1 - r.x0), h = Math.abs(r.y1 - r.y0);
          if (w >= 0.5 && h >= 0.5) {
            const x = (r.x0 + r.x1) / 2, y = (r.y0 + r.y1) / 2;
            const el = it.tool === 'zone' ? makeZone(x, y, w, h)
              : it.tool === 'mini' ? makeMini(x, y, w, h)
              : makePath(x, y, w, h, it.tool);
            setElements((es) => [...es, el]); setSelId(el.id); setTool('select');
          }
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, []);

  // ---- wheel zoom ----
  const onWheel = (e) => {
    const r = wrapRef.current.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const v = viewRef.current;
    const wx = (mx - v.tx) / v.k, wy = (my - v.ty) / v.k;
    const k = clamp(v.k * (e.deltaY < 0 ? 1.12 : 0.89), 3, 120);
    setView({ k, tx: mx - wx * k, ty: my - wy * k });
  };

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); copySel(false); }
      else if (mod && (e.key === 'x' || e.key === 'X')) { e.preventDefault(); copySel(true); }
      else if (mod && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); paste(); }
      else if (mod && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicateSel(); }
      else if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
      else if ((e.key === 'r' || e.key === 'R') && selRef.current) rotateSel();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selRef.current) del(selRef.current);
      else if (e.key === 'Escape') { setTool('select'); setSelId(null); setWhOpen(false); setInspectRackId(null); }
      else if (e.key === 'v' || e.key === 'V') setTool('select');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const counts = useMemo(() => {
    const c = { rack: 0, zone: 0, path: 0, door: 0, mini: 0 };
    elements.forEach((e) => { const k = (e.type === 'walk' || e.type === 'car') ? 'path' : e.type; c[k] = (c[k] || 0) + 1; });
    return c;
  }, [elements]);

  const hoverEl = hover ? elements.find((e) => e.id === hover) : null;
  const usedZoneTypes = useMemo(() => [...new Set(elements.filter((e) => e.type === 'zone').map((e) => e.ztype))], [elements]);
  const totalFloor = useMemo(() => Math.round(elements.filter((e) => e.type === 'zone').reduce((s, z) => s + z.w * z.h, 0)), [elements]);

  // ---- location codes + live layout checks ----
  const book = useMemo(() => buildAddressBook(elements), [elements]);
  const issues = useMemo(() => runChecks(bld, elements), [bld, elements]);

  // ------- render helpers -------
  const renderEl = (el) => {
    const selected = el.id === selId;
    const fpx = (n) => n / view.k;                       // constant screen-size in world units
    const halo = (sw = 3.5) => ({ paintOrder: 'stroke', stroke: '#0b0e13', strokeWidth: fpx(sw), strokeLinejoin: 'round' });

    if (el.type === 'mini') {
      // a building: strong double outline + faint floor, so zones stay readable inside
      return (
        <g key={el.id}>
          <rect x={el.x - el.w / 2} y={el.y - el.h / 2} width={el.w} height={el.h} fill="#8fb6ff" fillOpacity={0.05} stroke="#93c5fd" strokeWidth={selected ? 4 : 2.5} vectorEffect="non-scaling-stroke" rx={0.3} />
          <rect x={el.x - el.w / 2 + fpx(4)} y={el.y - el.h / 2 + fpx(4)} width={el.w - fpx(8)} height={el.h - fpx(8)} fill="none" stroke="#93c5fd" strokeOpacity={0.45} strokeWidth={1} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
        </g>
      );
    }
    if (el.type === 'zone') {
      const c = ZONE_TYPES[el.ztype] || '#4f8cff';
      return (
        <g key={el.id}>
          <rect x={el.x - el.w / 2} y={el.y - el.h / 2} width={el.w} height={el.h} fill={c} fillOpacity={0.1} stroke={c} strokeWidth={selected ? 3 : 1.5} vectorEffect="non-scaling-stroke" rx={0.2} />
        </g>
      );
    }
    if (el.type === 'walk' || el.type === 'car') {
      const c = PATH_KINDS[el.type].color;
      const tall = el.h > el.w * 1.4;
      return (
        <g key={el.id}>
          <rect x={el.x - el.w / 2} y={el.y - el.h / 2} width={el.w} height={el.h} fill={c} fillOpacity={el.type === 'car' ? 0.4 : 0.25} stroke={c} strokeWidth={selected ? 3 : 1.5} strokeDasharray={el.type === 'walk' ? '3 3' : ''} vectorEffect="non-scaling-stroke" />
          <text x={el.x} y={el.y} fill="#f3f7ff" fontSize={fpx(11)} textAnchor="middle" dominantBaseline="central"
            transform={tall ? `rotate(-90 ${el.x} ${el.y})` : undefined} style={{ fontWeight: 700, letterSpacing: fpx(0.5), ...halo() }}>{(el.name || '').toUpperCase()}</text>
        </g>
      );
    }
    if (el.type === 'door') {
      return (
        <g key={el.id}>
          <rect x={el.x - el.w / 2} y={el.y - el.h / 2} width={el.w} height={el.h} fill="#f2c200" stroke="#0c0f14" strokeWidth={selected ? 3 : 1} vectorEffect="non-scaling-stroke" />
          <text x={el.x} y={el.y - Math.max(el.h, el.w) / 2 - fpx(8)} fill="#f2c200" fontSize={fpx(11)} textAnchor="middle" style={{ fontWeight: 800, ...halo() }}>{(el.name || 'GATE').toUpperCase()}</text>
        </g>
      );
    }
    // rack
    const f = foot(el);
    const lvlEntries = el.levels ? Object.entries(el.levels).filter(([, l]) => l && (l.count || l.bays)) : [];
    const stored = rackStored(el);
    const cap = el.bays * el.levelCount;
    const ratio = cap ? Math.min(1, stored / cap) : (el.fill || 0) / 100;
    return (
      <g key={el.id}>
        <rect x={el.x - f.w / 2} y={el.y - f.h / 2} width={f.w} height={f.h} fill="#16233d" stroke="#4f8cff" strokeWidth={selected ? 3 : 1.5} vectorEffect="non-scaling-stroke" rx={0.1} />
        {/* per-column occupancy tint by product category */}
        {lvlEntries.length > 0
          ? Array.from({ length: el.bays }).map((_, b) => {
            const src = lvlEntries[b % lvlEntries.length][1];
            return el.rot
              ? <rect key={b} x={el.x - f.w / 2} y={el.y - f.h / 2 + b * el.bayW} width={f.w} height={el.bayW} fill={src.color || '#3fb950'} fillOpacity={0.5} />
              : <rect key={b} x={el.x - f.w / 2 + b * el.bayW} y={el.y - f.h / 2} width={el.bayW} height={f.h} fill={src.color || '#3fb950'} fillOpacity={0.5} />;
          })
          : <rect x={el.x - f.w / 2} y={el.y - f.h / 2} width={f.w * ratio} height={f.h} fill="#3fb950" fillOpacity={0.4} />}
        {Array.from({ length: el.bays - 1 }).map((_, i) => (
          el.rot
            ? <line key={i} x1={el.x - f.w / 2} y1={el.y - f.h / 2 + (i + 1) * el.bayW} x2={el.x + f.w / 2} y2={el.y - f.h / 2 + (i + 1) * el.bayW} stroke="#0b0e13" strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            : <line key={i} x1={el.x - f.w / 2 + (i + 1) * el.bayW} y1={el.y - f.h / 2} x2={el.x - f.w / 2 + (i + 1) * el.bayW} y2={el.y + f.h / 2} stroke="#0b0e13" strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {(selected || hover === el.id) && (
          <text x={el.x} y={el.y - f.h / 2 - fpx(7)} fill="#8fd3ff" fontSize={fpx(8.5)} textAnchor="middle" style={{ fontWeight: 800, letterSpacing: fpx(0.5), ...halo(2.5) }}>{rackCodeOf(book, el)}</text>
        )}
        <text x={el.x} y={el.y - (stored ? fpx(5) : 0)} fill="#eaf1ff" fontSize={fpx(10.5)} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 700, ...halo(3) }}>{el.name}</text>
        {stored > 0 && <text x={el.x} y={el.y + fpx(7)} fill="#cfe0ff" fontSize={fpx(8.5)} textAnchor="middle" dominantBaseline="central" style={{ fontWeight: 600, ...halo(2.5) }}>{stored} boxes</text>}
      </g>
    );
  };

  // mini-warehouse (building) name tag — bottom-left corner, house icon
  const renderMiniTag = (el) => {
    const fpx = (n) => n / view.k;
    const label = `${miniCodeOf(book, el)} · ${el.name || 'Mini WH'}`;
    const tagH = fpx(19);
    const tagW = fpx(label.length * 6.7 + 30);
    const tx = el.x - el.w / 2 + fpx(6), ty = el.y + el.h / 2 - tagH - fpx(6);
    return (
      <g key={`mt-${el.id}`} pointerEvents="none">
        <rect x={tx} y={ty} width={tagW} height={tagH} rx={fpx(5)} fill="#0b0e13" fillOpacity={0.85} stroke="#93c5fd" strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
        <text x={tx + fpx(9)} y={ty + tagH / 2} fill="#93c5fd" fontSize={fpx(10)} dominantBaseline="central">🏠</text>
        <text x={tx + fpx(24)} y={ty + tagH / 2} fill="#dbeafe" fontSize={fpx(11)} dominantBaseline="central" style={{ fontWeight: 800, letterSpacing: fpx(0.3) }}>{label}</text>
      </g>
    );
  };

  // zone name tag drawn on a top layer so racks never hide it
  const renderZoneTag = (el) => {
    const c = ZONE_TYPES[el.ztype] || '#4f8cff';
    const fpx = (n) => n / view.k;
    const label = `${zoneCodeOf(book, el)} · ${el.name || el.ztype}`;
    const tagH = fpx(19);
    const tagW = fpx(label.length * 6.7 + 30);
    const tx = el.x - el.w / 2 + fpx(6), ty = el.y - el.h / 2 + fpx(6);
    return (
      <g key={`zt-${el.id}`} pointerEvents="none">
        <rect x={tx} y={ty} width={tagW} height={tagH} rx={fpx(5)} fill="#0b0e13" fillOpacity={0.85} stroke={c} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
        <circle cx={tx + fpx(12)} cy={ty + tagH / 2} r={fpx(4)} fill={c} />
        <text x={tx + fpx(20)} y={ty + tagH / 2} fill="#f3f7ff" fontSize={fpx(11)} dominantBaseline="central" style={{ fontWeight: 800, letterSpacing: fpx(0.3) }}>{label}</text>
      </g>
    );
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">P</span> Poorvika · Warehouse Planner <span className="tag2d">2D</span></div>

        <div className="whSwitcher">
          <button className="whPill" onClick={() => setWhOpen((o) => !o)} title="Switch or manage warehouses">
            <span className="whPillIcon">🏭</span>
            <span className="whPillName">{activeWh?.name || 'Loading…'}</span>
            <span className="whPillCaret">{whOpen ? '▴' : '▾'}</span>
          </button>
          {whOpen && (
            <>
              <div className="whBackdrop" onClick={() => setWhOpen(false)} />
              <div className="whPopover">
                <div className="whPopTitle">Your warehouses</div>
                <div className="whList">
                  {warehouses.map((w) => (
                    <div key={w.id} className={`whItem ${w.id === activeWhId ? 'active' : ''}`}>
                      {whEditId === w.id ? (
                        <input className="whEditInput" autoFocus value={whEditName}
                          onChange={(e) => setWhEditName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setWhEditId(null); }}
                          onBlur={commitRename} />
                      ) : (
                        <button className="whItemMain" onClick={() => switchWarehouse(w.id)}>
                          <span className="whItemDot">{w.id === activeWhId ? '●' : '○'}</span>
                          <span className="whItemInfo">
                            <span className="whItemName">{w.name}</span>
                            <span className="whItemMeta">{w.bld.W}×{w.bld.L} m · updated {timeAgo(w.updatedAt)}</span>
                          </span>
                        </button>
                      )}
                      <div className="whItemActions">
                        <button className="whIconBtn" title="Rename" onClick={() => { setWhEditId(w.id); setWhEditName(w.name); }}>✎</button>
                        <button className="whIconBtn danger" title="Delete" onClick={() => removeWarehouse(w.id)}>🗑</button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="whNewRow">
                  <input placeholder="New warehouse name…" value={whNewName}
                    onChange={(e) => setWhNewName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') newWarehouse(); }} />
                  <button className="whCreateBtn" onClick={newWarehouse}>＋ Create</button>
                </div>
                <div className="whBackupRow">
                  <button onClick={exportBackup} title="Download all warehouses as a JSON backup file">⬇ Backup file</button>
                  <button onClick={() => importRef.current?.click()} title="Restore warehouses from a backup file">⬆ Restore</button>
                  <button onClick={() => importCentralRef.current?.click()} title="Build a new warehouse from a Central Inventory JSON feed">⇩ Central JSON</button>
                  <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importBackup} />
                  <input ref={importCentralRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importCentralFile} />
                </div>
                <div className="whSamplesRow">
                  <span className="whSamplesLabel">Try a Central feed sample — one click builds the warehouse:</span>
                  <div className="whSamplesBtns">
                    {SAMPLE_FEEDS.map((s) => (
                      <button key={s.file} title={s.hint} onClick={() => loadSampleFeed(s)}>{s.label}</button>
                    ))}
                    <button className="whAllSamples" title="Import all five sample warehouses into this list" onClick={loadAllSamples}>⟳ Load all 5</button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="steps">
          {STEPS.map((s) => <span key={s.n} className="step"><b>{s.n}</b>{s.label}</span>)}
        </div>
        <div className="topStats">
          <span>🗄 {counts.rack}</span><span>▭ {counts.zone}</span><span>🛣 {counts.path}</span><span>🚪 {counts.door}</span>
        </div>
        <div className="topActions">
          <button className="topBtn" onClick={saveNow} title="Save this warehouse layout now">💾 Save</button>
          <button className={`topBtn ${syncing ? 'busy' : ''}`} onClick={syncInventory} disabled={syncing} title="Pull product data from Central Inventory into your racks">
            {syncing ? '⟳ Syncing…' : '⟲ Sync Inventory'}
          </button>
          <button className="topBtn" onClick={() => exportPlanPDF(bld, elements, { title: `${activeWh?.name || 'Poorvika'} · Warehouse Layout` })} title="Download the plan as PDF">⭳ PDF</button>
          <button className="topBtn" onClick={() => { const n = exportBinLabelsPDF(elements, { title: activeWh?.name || 'Poorvika' }); flash(n ? `Exported ${n} QR bin labels` : 'Place racks first — labels are made per bin'); }} title="Print QR location labels for every bin">🏷 Labels</button>
          <button className="topBtn primary" onClick={() => setShow3D(true)} title="View the layout in 3D (read only)">◱ 3D View</button>
        </div>
      </header>

      <main className="stage">
        <aside className="palette">
          {TOOLS.map((t) => (
            <button key={t.id} className={`palCard ${tool === t.id ? 'active' : ''} ${t.id === 'delete' ? 'danger' : ''}`} onClick={() => setTool(t.id)} title={t.hint}>
              <span className="pIcon">{t.icon}</span><span className="pLabel">{t.label}</span>
            </button>
          ))}
          <div className="palHint">{toolInfo?.hint}</div>
          <button className="ghost fitBtn" onClick={fit}>⤢ Fit to screen</button>
        </aside>

        <div className="svgWrap" ref={wrapRef} onPointerDown={onDown} onPointerMove={onHover} onDoubleClick={onDblClick} onWheel={onWheel} onContextMenu={(e) => e.preventDefault()} style={{ cursor: tool === 'select' ? 'default' : (tool === 'delete' ? 'not-allowed' : 'crosshair') }}>
          <svg width="100%" height="100%">
            <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
              {/* building floor */}
              <rect x={0} y={0} width={bld.W} height={bld.L} fill="#131a24" stroke="#3b4a63" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              {/* grid */}
              {Array.from({ length: Math.floor(bld.W / 2) + 1 }).map((_, i) => <line key={`vx${i}`} x1={i * 2} y1={0} x2={i * 2} y2={bld.L} stroke="#223047" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />)}
              {Array.from({ length: Math.floor(bld.L / 2) + 1 }).map((_, i) => <line key={`hz${i}`} x1={0} y1={i * 2} x2={bld.W} y2={i * 2} stroke="#223047" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />)}

              {/* compass edge labels: N=top(min Y), S=bottom(max Y), W=left(min X), E=right(max X) */}
              {(() => {
                const fpx = (n) => n / view.k;
                const halo = { paintOrder: 'stroke', stroke: '#0b0e13', strokeWidth: fpx(4), strokeLinejoin: 'round' };
                const style = { fontWeight: 800, letterSpacing: fpx(1.5), ...halo };
                const off = fpx(16);
                return (
                  <g fill="#9fb0c3" fontSize={fpx(13)} pointerEvents="none">
                    <text x={bld.W / 2} y={-off} textAnchor="middle" dominantBaseline="central" style={style}>N</text>
                    <text x={bld.W / 2} y={bld.L + off} textAnchor="middle" dominantBaseline="central" style={style}>S</text>
                    <text x={-off} y={bld.L / 2} textAnchor="middle" dominantBaseline="central" style={style}>W</text>
                    <text x={bld.W + off} y={bld.L / 2} textAnchor="middle" dominantBaseline="central" style={style}>E</text>
                  </g>
                );
              })()}

              {elements.filter((e) => e.type === 'mini').map(renderEl)}
              {elements.filter((e) => e.type === 'zone').map(renderEl)}
              {elements.filter((e) => e.type === 'walk' || e.type === 'car').map(renderEl)}
              {elements.filter((e) => e.type === 'rack').map(renderEl)}
              {elements.filter((e) => e.type === 'door').map(renderEl)}
              {/* building + zone name tags always on top */}
              {elements.filter((e) => e.type === 'mini').map(renderMiniTag)}
              {elements.filter((e) => e.type === 'zone').map(renderZoneTag)}

              {/* draw preview */}
              {preview && (() => {
                const c = tool === 'zone' ? '#4f8cff' : tool === 'mini' ? '#93c5fd' : PATH_KINDS[tool]?.color || '#9fb0c3';
                const x = Math.min(preview.x0, preview.x1), y = Math.min(preview.y0, preview.y1);
                const w = Math.abs(preview.x1 - preview.x0), h = Math.abs(preview.y1 - preview.y0);
                return <rect x={x} y={y} width={w} height={h} fill={c} fillOpacity={0.25} stroke={c} strokeWidth={1.5} strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />;
              })()}

              {/* selection outline + handles (handles ride the padded ring so the body stays a move zone) */}
              {tool === 'select' && sel && (() => {
                const f = foot(sel); const hp = 10 / view.k; const s = 9 / view.k; const hit = 18 / view.k;
                const curFor = (hx, hy) => (hx !== 0 && hy !== 0) ? (hx === hy ? 'nwse-resize' : 'nesw-resize') : (hx !== 0 ? 'ew-resize' : 'ns-resize');
                const grab = (h) => (e) => {
                  if (e.button !== 0) return; e.stopPropagation();
                  const p = toWorld(e.clientX, e.clientY);
                  inter.current = { mode: 'resize', id: sel.id, hx: h.hx, hy: h.hy, gx: h.hx ? p.x - (sel.x + h.hx * f.w / 2) : 0, gy: h.hy ? p.y - (sel.y + h.hy * f.h / 2) : 0 };
                  setBadge(null);
                };
                return (
                  <g>
                    <rect pointerEvents="none" x={sel.x - f.w / 2 - hp} y={sel.y - f.h / 2 - hp} width={f.w + hp * 2} height={f.h + hp * 2}
                      fill="none" stroke="#4f8cff" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    {handlesOf(sel, hp).map((h, i) => {
                      const corner = h.hx !== 0 && h.hy !== 0;
                      return (
                        <g key={i} onPointerDown={grab(h)} style={{ cursor: curFor(h.hx, h.hy) }}>
                          <rect x={h.x - hit / 2} y={h.y - hit / 2} width={hit} height={hit} fill="transparent" />
                          <rect pointerEvents="none" x={h.x - s / 2} y={h.y - s / 2} width={s} height={s} rx={s * 0.2}
                            fill="#fff" stroke={corner ? '#ffb020' : '#4f8cff'} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                        </g>
                      );
                    })}
                  </g>
                );
              })()}
            </g>
          </svg>

          <div className="compassBadge" title="North is up">
            <svg viewBox="0 0 40 40" width="40" height="40">
              <circle cx="20" cy="20" r="18" fill="rgba(18,23,31,0.9)" stroke="#3b4a63" strokeWidth="1.4" />
              <path d="M20 7 L24.5 20 L20 20 Z" fill="#e2231a" />
              <path d="M20 7 L15.5 20 L20 20 Z" fill="#c41c14" />
              <path d="M20 33 L24.5 20 L20 20 Z" fill="#8a98ab" />
              <path d="M20 33 L15.5 20 L20 20 Z" fill="#5c6b80" />
              <text x="20" y="5.5" textAnchor="middle" fontSize="6.5" fontWeight="800" fill="#f3f7ff">N</text>
            </svg>
          </div>

          {/* rack tooltip */}
          {hoverEl && (() => {
            const f = foot(hoverEl);
            const left = view.tx + hoverEl.x * view.k;
            const top = view.ty + (hoverEl.y - f.h / 2) * view.k - 10;
            const stored = rackStored(hoverEl);
            const items = hoverEl.levels ? Object.entries(hoverEl.levels).filter(([, l]) => l.item).map(([k, l]) => `L${+k + 1}: ${l.item}${l.count ? ` ×${l.count}` : ''}`) : [];
            return (
              <div className="tooltip" style={{ left, top }}>
                <div className="tt-title">{hoverEl.name} · <span style={{ color: '#8fd3ff' }}>{rackCodeOf(book, hoverEl)}</span></div>
                <div className="tt-row">{round1(f.w)} × {round1(f.h)} m · {hoverEl.bays} bays · {hoverEl.levelCount} levels</div>
                <div className="tt-row">{hoverEl.rtype || 'Longspan Shelving'}</div>
                <div className="tt-row">{stored} boxes stored</div>
                {items.length > 0 && <div className="tt-items">{items.slice(0, 6).map((s, i) => <div key={i}>{s}</div>)}</div>}
              </div>
            );
          })()}

          {badge && <div className="dimBadge" style={{ left: badge.x, top: badge.y }}>{badge.text}</div>}

          {renaming && (() => {
            const el = elements.find((e) => e.id === renaming.id); if (!el) return null;
            const f = foot(el);
            const left = view.tx + el.x * view.k;
            const top = view.ty + (el.y - f.h / 2) * view.k - 14;
            return (
              <input className="renameBox" style={{ left, top }} autoFocus
                value={el.name || ''} placeholder="Name…"
                onChange={(e) => patch(el.id, { name: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); setRenaming(null); } }}
                onBlur={() => setRenaming(null)} />
            );
          })()}

          {usedZoneTypes.length > 0 && (
            <div className="legend">
              <div className="legendTitle">Zones · {totalFloor} m²</div>
              {usedZoneTypes.map((k) => <span key={k} className="legendItem"><i style={{ background: ZONE_TYPES[k] }} />{k}</span>)}
            </div>
          )}

          <div className="floorHint"><b>{toolInfo?.label}</b> · {toolInfo?.hint} · double-click to rename · pan: right-drag · zoom: scroll</div>
          {toast && <div className="toast">{toast}</div>}
        </div>

        <aside className="inspector">
          <section className="card">
            <h3>Warehouse area</h3>
            <Stepper label="Width (X)" value={bld.W} set={(v) => setBld({ ...bld, W: v })} min={8} max={200} unit=" m" />
            <Stepper label="Length (Y)" value={bld.L} set={(v) => setBld({ ...bld, L: v })} min={8} max={200} unit=" m" />
          </section>

          <section className="card">
            <div className="cardHead">
              <h3>Properties</h3>
              {hasClip && <button className="linkBtn" onClick={paste} title="Paste (Ctrl+V)">⎘ Paste</button>}
            </div>
            {!sel && <p className="muted">Pick a tool on the left. Draw a <b>Zone</b> first, then drop <b>Racks</b> inside it. Select anything here to rename, resize or edit. Tip: select a zone and press <b>Ctrl+D</b> to duplicate it with all its racks.</p>}
            {sel && (
              <div className="props">
                {/* Delete lives ONLY at the bottom ("Delete element") — a small Delete here
                    changed position depending on element type and invited misclicks. */}
                <div className="actionRow">
                  <button onClick={duplicateSel} title="Duplicate (Ctrl+D)">⧉ Duplicate</button>
                  <button onClick={() => copySel(false)} title="Copy (Ctrl+C)">⎘ Copy</button>
                  <button onClick={() => copySel(true)} title="Cut (Ctrl+X)">✂ Cut</button>
                  {sel.type === 'rack' && <button onClick={rotateSel} title="Rotate 90° (R)">⟳ Rotate</button>}
                </div>
                {(sel.type === 'rack' || sel.type === 'zone' || sel.type === 'mini') && (
                  <div className="codeChip" title="Location code — used on labels and scans">
                    📍 {sel.type === 'rack' ? rackCodeOf(book, sel) : sel.type === 'zone' ? zoneCodeOf(book, sel) : miniCodeOf(book, sel)}
                    {sel.type === 'rack' && <em> · {sel.levelCount} levels × {sel.bays} bays = {sel.levelCount * sel.bays} bins</em>}
                  </div>
                )}
                <label>{sel.type === 'zone' ? 'Zone name' : sel.type === 'rack' ? 'Rack name' : sel.type === 'door' ? 'Gate name' : sel.type === 'mini' ? 'Mini WH name' : 'Name'}
                  <input value={sel.name || ''} placeholder={sel.type === 'zone' ? 'e.g. Receiving A' : 'Enter a name'} onChange={(e) => patch(sel.id, { name: e.target.value })} />
                </label>

                <div className="dims">
                  {sel.type === 'rack' && <><span>📐 {round1(sel.bays * sel.bayW)} × {round1(sel.depth)} m</span><span>{sel.bays} bays · {sel.levelCount} levels</span></>}
                  {sel.type === 'mini' && (() => {
                    const zin = elements.filter((z) => z.type === 'zone' && pointIn(sel, z.x, z.y));
                    const rin = elements.filter((r) => r.type === 'rack' && pointIn(sel, r.x, r.y));
                    const bins = rin.reduce((s, r) => s + (r.levelCount || 3) * (r.bays || 1), 0);
                    const boxes = rin.reduce((s, r) => s + rackStored(r), 0);
                    return <><span>📐 {round1(sel.w)} × {round1(sel.h)} m · {Math.round(sel.w * sel.h)} m²</span><span>{zin.length} zones · {rin.length} racks · {bins} bins · {boxes} boxes</span></>;
                  })()}
                  {sel.type === 'zone' && (() => {
                    const rin = elements.filter((r) => r.type === 'rack' && pointIn(sel, r.x, r.y));
                    const boxes = rin.reduce((s, r) => s + rackStored(r), 0);
                    return <><span>📐 {round1(sel.w)} × {round1(sel.h)} m</span><span>{Math.round(sel.w * sel.h)} m² · {rin.length} racks · {boxes} boxes</span></>;
                  })()}
                  {(sel.type === 'walk' || sel.type === 'car') && <span>📐 {round1(sel.w)} × {round1(sel.h)} m</span>}
                  {sel.type === 'door' && <span>📐 {round1(sel.w)} × {round1(sel.h)} m</span>}
                </div>

                {sel.type === 'mini' && (
                  <>
                    <Stepper label="Width" value={sel.w} set={(v) => patch(sel.id, { w: v })} min={2} max={bld.W} step={0.5} unit=" m" />
                    <Stepper label="Length" value={sel.h} set={(v) => patch(sel.id, { h: v })} min={2} max={bld.L} step={0.5} unit=" m" />
                  </>
                )}

                {sel.type === 'zone' && (
                  <>
                    <div className="fieldLabel">Zone type</div>
                    <div className="swatches">
                      {ZONE_TYPE_KEYS.map((k) => (
                        <button key={k} type="button" className={`swatch ${sel.ztype === k ? 'on' : ''}`}
                          onClick={() => patch(sel.id, { ztype: k, ...((!sel.name || ZONE_TYPE_KEYS.includes(sel.name)) ? { name: k } : {}) })} title={k}>
                          <i style={{ background: ZONE_TYPES[k] }} />{k}
                        </button>
                      ))}
                    </div>
                    <Stepper label="Width" value={sel.w} set={(v) => patch(sel.id, { w: v })} min={1} max={bld.W} step={0.5} unit=" m" />
                    <Stepper label="Length" value={sel.h} set={(v) => patch(sel.id, { h: v })} min={1} max={bld.L} step={0.5} unit=" m" />
                  </>
                )}

                {(sel.type === 'walk' || sel.type === 'car') && (
                  <>
                    <label>Lane type<select value={sel.type} onChange={(e) => patch(sel.id, { type: e.target.value, name: PATH_KINDS[e.target.value].label })}>{Object.entries(PATH_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
                    <Stepper label="Length" value={sel.w} set={(v) => patch(sel.id, { w: v })} min={0.5} max={bld.W} step={0.5} unit=" m" />
                    <Stepper label="Width" value={sel.h} set={(v) => patch(sel.id, { h: v })} min={0.5} max={bld.L} step={0.5} unit=" m" />
                  </>
                )}

                {sel.type === 'door' && (
                  <>
                    <Stepper label="Width" value={sel.w} set={(v) => patch(sel.id, { w: v })} min={0.5} max={16} step={0.5} unit=" m" />
                    <Stepper label="Depth" value={sel.h} set={(v) => patch(sel.id, { h: v })} min={0.5} max={16} step={0.5} unit=" m" />
                  </>
                )}

                {sel.type === 'rack' && (
                  <>
                    <label>Rack type
                      <select value={sel.rtype || 'Longspan Shelving'} onChange={(e) => patch(sel.id, { rtype: e.target.value })}>
                        {RACK_TYPE_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
                      </select>
                    </label>
                    <div className="rtypeDot"><i style={{ background: RACK_TYPES[sel.rtype || 'Longspan Shelving'].frame }} />
                      Shown in 3D with this frame colour and its own construction</div>
                    <Stepper label="Columns (bays)" value={sel.bays} set={(v) => patch(sel.id, { bays: v })} min={1} max={40} />
                    <Stepper label="Column width" value={sel.bayW} set={(v) => patch(sel.id, { bayW: v })} min={0.5} max={4} step={0.1} unit=" m" />
                    <Stepper label="Depth" value={sel.depth} set={(v) => patch(sel.id, { depth: v })} min={0.5} max={4} step={0.1} unit=" m" />
                    <Stepper label="Levels" value={sel.levelCount} set={(v) => patch(sel.id, { levelCount: v })} min={1} max={12} />

                    <div className="leTitle">Per-level stock — item · qty (+ box X·Y·Z m) · filled by Sync Inventory</div>
                    <div className="levelEditor">
                      {Array.from({ length: sel.levelCount }).map((_, lv) => (
                        <LevelBinCard key={lv} sel={sel} lv={lv} onChange={(p) => patch(sel.id, p)}
                          codeFor={(l, b) => binCodeOf(book, sel, l, b)} />
                      ))}
                    </div>
                  </>
                )}

                <div className="posRow"><span>X {round1(sel.x)} m</span><span>Y {round1(sel.y)} m</span></div>
                <button className="danger" onClick={() => del(sel.id)}>Delete element</button>
              </div>
            )}
          </section>

          <section className="card">
            <div className="cardHead">
              <h3>Central Inventory</h3>
              <span className={`syncDot ${invMeta ? 'on' : ''}`} title={invMeta ? 'Synced' : 'Not synced'} />
            </div>
            <p className="muted small">Physical layout is designed here. Stock comes from Central Inventory — click sync to auto-fill your racks.</p>
            <button className="ghost primaryGhost" onClick={syncInventory} disabled={syncing}>{syncing ? 'Syncing…' : '⟲ Sync sample data'}</button>
            {invMeta && (
              <>
                <div className="metricGrid">
                  <div><b>{invMeta.skus}</b><span>SKUs placed</span></div>
                  <div><b>{invMeta.placed}</b><span>Boxes placed</span></div>
                  <div><b>{invMeta.filledRacks}</b><span>Racks filled</span></div>
                  <div><b>{invMeta.exceptions?.length ?? invMeta.leftover}</b><span>Exceptions</span></div>
                </div>
                {invMeta.exceptions?.length > 0 && (
                  <div className="excList">
                    {invMeta.exceptions.map((x, i) => (
                      <div key={i} className="excItem"><b>{x.name}</b> ×{x.qty} — {x.reason}</div>
                    ))}
                  </div>
                )}
                <div className="syncMeta">Put-away: ABC velocity · heavy low · consolidation · {invMeta.ts.toLocaleTimeString()}</div>
                <button className="ghost" onClick={clearInventory}>Clear stock from racks</button>
              </>
            )}
          </section>

          <section className="card">
            <div className="cardHead">
              <h3>Checks</h3>
              <span className={`syncDot ${issues.length === 0 ? 'on' : ''}`} title={issues.length ? `${issues.length} issue(s)` : 'All clear'} />
            </div>
            {issues.length === 0
              ? <p className="muted small">✓ All clear — no overlaps, aisles are wide enough, every rack is zoned and reachable from a gate.</p>
              : (
                <div className="checkList">
                  {issues.map((it, i) => (
                    <button key={i} className={`checkItem ${it.level}`} onClick={() => { if (it.ids[0]) { setSelId(it.ids[0]); setTool('select'); } }}>
                      <span className="ckIcon">{it.level === 'error' ? '⛔' : '⚠'}</span>
                      <span>{it.msg}</span>
                    </button>
                  ))}
                </div>
              )}
          </section>

          <section className="card">
            <h3>Layout</h3>
            <div className="metricGrid">
              <div><b>{counts.mini}</b><span>Mini WHs</span></div>
              <div><b>{counts.zone}</b><span>Zones</span></div>
              <div><b>{counts.rack}</b><span>Racks</span></div>
              <div><b>{counts.path}</b><span>Paths</span></div>
              <div><b>{counts.door}</b><span>Gates</span></div>
            </div>
            <button className="ghost" onClick={() => { if (confirm('Clear the whole layout?')) { setElements([]); setSelId(null); } }}>Clear layout</button>
          </section>
        </aside>
      </main>

      {show3D && (
        <Suspense fallback={<div className="view3d"><div className="v3dLoading">Loading 3D…</div></div>}>
          <View3D bld={bld} elements={elements} title={activeWh?.name} onPatchEl={patch} onClose={() => setShow3D(false)} />
        </Suspense>
      )}

      {inspectRackId && (() => {
        const rack = elements.find((e) => e.id === inspectRackId);
        if (!rack) return null;
        const rz = zoneAt(rack.x, rack.y);
        const f = foot(rack);
        return (
          <Suspense fallback={<div className="view3d"><div className="v3dLoading">Loading 3D…</div></div>}>
            <View3D
              bld={bld}
              elements={rz ? [rack, rz] : [rack]}
              addressElements={elements}
              title={rack.name}
              editable
              initialSelId={rack.id}
              center={{ x: rack.x, y: rack.y }}
              focusSize={Math.max(f.w, f.h) * 1.8 + 2}
              onPatch={(p) => patch(rack.id, p)}
              onClose={() => setInspectRackId(null)}
            />
          </Suspense>
        );
      })()}
    </div>
  );
}
