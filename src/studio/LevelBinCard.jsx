// One rack level ("bin") editor + the shared PalletEditor.
// PalletEditor = one pallet (bay × level): what sits on it, free space, and
// direct +/− placement with live capacity checks (binning maths). It is used
// by the level cards here AND by the 3D view when you click a pallet.
import React, { useState } from 'react';
import { shelfCapacity, bayFreeSpace, bayRemainderFit, bayCanAdd, palletLots, LEVEL_HEIGHT } from './binPacking.js';
import { SAMPLE_INVENTORY, colorFor } from './inventory.js';

const r2 = (v) => Math.round(v * 100) / 100;

// substring match on name / SKU / category — case-insensitive
const matchesQuery = (p, q) => {
  if (!q.trim()) return true;
  const s = q.trim().toLowerCase();
  return p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || (p.category || '').toLowerCase().includes(s);
};

// ---- shared: view + edit ONE pallet -----------------------------------------
// sel = rack element · lv = level index · b = bay index · onChange(levelsPatch)
export function PalletEditor({ sel, lv, b, code, onChange, onClose }) {
  const ld = sel.levels?.[lv] || {};
  const bays = sel.bays || 1;
  const [q, setQ] = useState('');
  const base = { item: '', count: 0, x: 0.6, y: 0.5, z: 0.8 };
  const setMany = (patch) => onChange({ levels: { ...(sel.levels || {}), [lv]: { ...base, ...ld, ...patch } } });

  const { lots, claimed, inBay } = palletLots(ld, bays, b);
  const { freeD, usedD, W, D } = bayFreeSpace(sel.bayW, sel.depth, lots);
  const pct = D > 0 ? Math.min(100, Math.round((usedD / D) * 100)) : 0;
  const title = code || `L${lv + 1} · B${String(b + 1).padStart(2, '0')}`;

  // First edit "claims" the pallet: the background share moves into the lot
  // list and comes off the level count, so totals stay exact.
  const claimWith = () => {
    const patch = {};
    if (!claimed) patch.count = Math.max(0, (ld.count || 0) - inBay);
    return { startLots: lots.map((l) => ({ ...l })), patch };
  };
  const writeLots = (newLots, extra = {}) =>
    setMany({ ...extra, bays: { ...(ld.bays || {}), [b]: newLots } });

  const addOne = (p) => {
    if (!bayCanAdd(sel.bayW, sel.depth, lots, { ...p.box, sku: p.sku })) return;
    const { startLots, patch } = claimWith();
    const same = startLots.find((l) => l.sku === p.sku);
    if (same) same.count += 1;
    else startLots.push({ sku: p.sku, item: p.name, category: p.category, color: colorFor(p.category), count: 1, x: p.box.x, y: p.box.y, z: p.box.z });
    writeLots(startLots, patch);
  };
  const removeOne = (sku) => {
    const { startLots, patch } = claimWith();
    const nl = startLots.map((l) => (l.sku === sku ? { ...l, count: l.count - 1 } : l)).filter((l) => l.count > 0);
    writeLots(nl, patch);
  };
  const resetPallet = () => {
    const nb = { ...(ld.bays || {}) };
    delete nb[b];
    setMany({ bays: nb });
  };

  return (
    <div className="palletCard">
      <div className="pcHead">
        <div>
          <div className="pcCode">🎯 {title}</div>
          <div className="pcSub">Level {lv + 1} · Bay {b + 1} · pallet {r2(W)} × {r2(D)} m · {LEVEL_HEIGHT} m high</div>
        </div>
        <button type="button" className="pcClose" onClick={onClose}>✕</button>
      </div>

      <div className="pcBar" title={`${pct}% of the pallet depth is used`}>
        <i style={{ width: `${pct}%` }} /><span>{pct}% full</span>
      </div>

      {lots.length === 0 && <div className="pcRow">This pallet is <b>empty</b> — tap ➕ below to place products.</div>}
      {lots.map((l) => (
        <div key={l.sku || l.item} className="pcLot">
          <i style={{ background: l.color || '#7f8ea3' }} />
          <span className="fcName">{l.item}</span>
          <b>×{l.count}</b>
          <button type="button" className="pcMini" onClick={() => removeOne(l.sku)} title="Remove one">−</button>
          <button type="button" className="pcMini add" disabled={!bayCanAdd(sel.bayW, sel.depth, lots, { x: l.x, y: l.y, z: l.z, sku: l.sku })}
            onClick={() => addOne({ sku: l.sku, name: l.item, category: l.category, box: { x: l.x, y: l.y, z: l.z } })} title="Add one more">+</button>
        </div>
      ))}

      <div className={`pcRow free ${freeD <= 0 ? 'full' : ''}`}>
        {freeD > 0 ? <>Free strip: <b>{r2(W)} × {r2(freeD)} m</b></> : <>No free space left on this pallet</>}
      </div>

      <div className="pcTitle">Place products — tap ➕ to put one on this pallet:</div>
      <div className="leSearch">
        <span className="leSearchIcon">🔎</span>
        <input type="text" placeholder="Search products — name, SKU or category…" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button type="button" className="leSearchClear" onClick={() => setQ('')} title="Clear search">✕</button>}
      </div>
      <div className="leFitList">
        {SAMPLE_INVENTORY.filter((p) => matchesQuery(p, q)).map((p) => {
          const n = bayRemainderFit(sel.bayW, sel.depth, lots, p.box);
          const can = bayCanAdd(sel.bayW, sel.depth, lots, { ...p.box, sku: p.sku });
          const reason = p.box.z > LEVEL_HEIGHT ? 'too tall' : (freeD <= 0 ? 'pallet full' : 'no space');
          return (
            <button key={p.sku} type="button" disabled={!can}
              className={`leFitChip ${can ? '' : 'no'}`}
              title={can ? `Add 1 ${p.name} to this pallet (${n} more fit)` : `${p.name}: ${reason}`}
              onClick={() => addOne(p)}>
              <i style={{ background: colorFor(p.category) }} />
              <span className="fcName">{p.name}</span>
              {can ? <><b>+{Math.max(n, 1)}</b><em className="pcPlus">➕</em></> : <b className="fcNo">{reason}</b>}
            </button>
          );
        })}
        {q && !SAMPLE_INVENTORY.some((p) => matchesQuery(p, q)) && (
          <div className="leSearchEmpty">No products match “{q}”</div>
        )}
      </div>

      {claimed && (
        <button type="button" className="pcReset" onClick={resetPallet}>
          ↺ Reset pallet (remove hand-placed items)
        </button>
      )}
      <div className="leMixHint">
        Sizes are checked live — a product only goes on if it truly fits next to what is
        already there. Too-tall items (fridge) need floor storage. Note: Sync Inventory
        re-plans all racks and clears hand-placed pallets.
      </div>
    </div>
  );
}

// ---- one rack level card -----------------------------------------------------
export default function LevelBinCard({ sel, lv, onChange, codeFor = null }) {
  const ld = sel.levels?.[lv] || {};
  const bays = sel.bays || 1;
  const [pallet, setPallet] = useState(null);          // selected bay index or null
  const base = { item: '', count: 0, x: 0.6, y: 0.5, z: 0.8 };
  const setLD = (k, val) => onChange({ levels: { ...(sel.levels || {}), [lv]: { ...base, ...ld, [k]: val } } });
  const setMany = (patch) => onChange({ levels: { ...(sel.levels || {}), [lv]: { ...base, ...ld, ...patch } } });

  const perBay = shelfCapacity(sel.bayW, sel.depth, ld.x ?? 0.6, ld.y ?? 0.5, ld.z ?? 0.8);
  const cap = perBay * bays;   // whole level = per-bay × bays (matches Sync Inventory)

  const fillWith = (p, total) => setMany({
    item: p.name, sku: p.sku, category: p.category, color: colorFor(p.category),
    x: p.box.x, y: p.box.y, z: p.box.z, count: total,
  });

  return (
    <div className="leCard">
      <div className="leCardHead">
        {ld.color && <span className="leDot" style={{ background: ld.color }} />}
        Level {lv + 1}{ld.category ? ` · ${ld.category}` : ''}
      </div>
      <input className="leItem" placeholder="Item / SKU name" value={ld.item ?? ''} onChange={(e) => setLD('item', e.target.value)} />
      <div className="leGrid">
        <label>Qty<input type="number" value={ld.count ?? ''} placeholder="0" onChange={(e) => setLD('count', parseInt(e.target.value) || 0)} /></label>
        <label>X<input type="number" step="0.1" value={ld.x ?? ''} placeholder="0.6" onChange={(e) => setLD('x', parseFloat(e.target.value) || 0)} /></label>
        <label>Y<input type="number" step="0.1" value={ld.y ?? ''} placeholder="0.5" onChange={(e) => setLD('y', parseFloat(e.target.value) || 0)} /></label>
        <label>Z<input type="number" step="0.1" value={ld.z ?? ''} placeholder="0.8" onChange={(e) => setLD('z', parseFloat(e.target.value) || 0)} /></label>
      </div>
      <div className={`leFit ${ld.count > cap ? 'warn' : ''}`}>
        {cap > 0
          ? <>📦 Fits <b>{cap}</b> on this level ({perBay}/bay × {bays}){ld.count > cap ? ' · over capacity' : ''}
              <button type="button" className="leFillBtn" onClick={() => setLD('count', cap)}>Use max</button>
            </>
          : (ld.x || ld.y || ld.z) ? '⚠ Too large for this shelf' : ''}
      </div>

      {/* ---- per-pallet check & placement: pick one bay of this level ---- */}
      <div className="leBayRow">
        <span className="leBayLabel">Check one pallet:</span>
        {Array.from({ length: bays }).map((_, b) => (
          <button key={b} type="button" className={`leBayBtn ${pallet === b ? 'on' : ''}`}
            onClick={() => setPallet(pallet === b ? null : b)}>B{b + 1}</button>
        ))}
      </div>
      {pallet != null && (
        <PalletEditor sel={sel} lv={lv} b={Math.min(pallet, bays - 1)}
          code={codeFor ? codeFor(lv, Math.min(pallet, bays - 1)) : null}
          onChange={onChange} onClose={() => setPallet(null)} />
      )}

      {/* ---- binning predictor: what can live on this whole level? ---- */}
      <details className="leWhatFits">
        <summary>🔮 What fits here? — tap a product</summary>
        <div className="leFitList">
          {SAMPLE_INVENTORY.map((p) => {
            const per = shelfCapacity(sel.bayW, sel.depth, p.box.x, p.box.y, p.box.z);
            const total = per * bays;
            const reason = p.box.z > LEVEL_HEIGHT ? 'too tall' : 'too big';
            return (
              <button key={p.sku} type="button" disabled={!total}
                className={`leFitChip ${total ? '' : 'no'}`}
                title={total
                  ? `${p.name} (${p.box.x}×${p.box.y}×${p.box.z} m): ${per} per bay × ${bays} bays = ${total}`
                  : `${p.name} (${p.box.x}×${p.box.y}×${p.box.z} m): ${reason} for this ${LEVEL_HEIGHT} m shelf`}
                onClick={() => fillWith(p, total)}>
                <i style={{ background: colorFor(p.category) }} />
                <span className="fcName">{p.name}</span>
                {total > 0 ? <b>×{total}</b> : <b className="fcNo">{reason}</b>}
                {total > 0 && <em>{per}/bay</em>}
              </button>
            );
          })}
        </div>
        <div className="leMixHint">
          Mixing? Each of the {bays} bays can hold a different product — “/bay” tells you how many
          of each fit in one bay. Too-tall items (fridge, AC) need floor storage, not a shelf.
        </div>
      </details>
    </div>
  );
}
