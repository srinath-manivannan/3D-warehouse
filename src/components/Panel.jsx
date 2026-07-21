import { PRODUCTS, PRODUCT_MAP, CATEGORIES, formatINR } from '../data/inventory.js';

// products grouped by category for the assign dropdown
const GROUPS = Object.keys(CATEGORIES).map((cat) => ({
  cat,
  items: PRODUCTS.filter((p) => p.cat === cat),
}));

export default function Panel({ rack, onClose, onAssign }) {
  const open = !!rack;
  let body = null;

  if (rack) {
    const LEVELS = rack.levels.length;
    const usedPct = Math.min(100, Math.round((rack.usedKg / rack.capacityKg) * 100));
    const barColor = usedPct > 100 ? 'var(--danger)' : usedPct > 80 ? 'var(--warn)' : 'var(--ok)';
    const occupied = rack.levels.filter((l) => !l.empty).length;

    const levelRows = [];
    for (let lv = LEVELS - 1; lv >= 0; lv--) {
      const slot = rack.levels[lv];
      const tag = lv === LEVELS - 1 ? 'Top' : lv === 0 ? 'Base' : 'Mid';
      const p = slot.empty ? null : PRODUCT_MAP[slot.pid];
      const col = p ? CATEGORIES[p.cat] : '#5b6675';
      levelRows.push(
        <div className={`level ${slot.empty ? '' : 'filled'}`} key={lv} style={!slot.empty ? { borderLeft: `3px solid ${col}` } : {}}>
          <div className="lhead">
            <span className="lname">Level {lv + 1} ({tag})</span>
            <span className="lcode">pitch {slot.slotH.toFixed(2)} m</span>
          </div>

          <select className="assign" value={slot.empty ? '' : slot.pid} onChange={(e) => onAssign(lv, e.target.value || null)}>
            <option value="">— Empty —</option>
            {GROUPS.map((g) => (
              <optgroup key={g.cat} label={g.cat}>
                {g.items.map((it) => <option key={it.id} value={it.id}>{it.brand} · {it.name}</option>)}
              </optgroup>
            ))}
          </select>

          {!slot.empty && (
            <>
              <div className="meta">{slot.boxCount} cartons · {slot.units} units · <b>{slot.weight} kg</b></div>
              <div className="meta">Carton {p.w}×{p.d}×{p.h} m · Value <b>{formatINR(slot.value)}</b></div>
              <span className="chip" style={{ background: col + '22', color: col, border: `1px solid ${col}66` }}>{p.cat}</span>
            </>
          )}
        </div>
      );
    }

    body = (
      <>
        <div className="phead">
          <div className="zonebar" style={{ background: rack.zoneColor }} />
          <div className="eyebrow">Rack Inspector · editable</div>
          <div className="title">Rack {rack.id}</div>
          <div className="sub">{rack.zone} · {LEVELS} levels · {rack.topY.toFixed(1)} m tall</div>
          <div className="closeBtn" onClick={onClose}>✕</div>
        </div>

        <div className="pbody">
          <div className="stats">
            <div className="stat"><div className="k">Stock value</div><div className="v">{formatINR(rack.stockValue)}</div></div>
            <div className="stat"><div className="k">Total units</div><div className="v">{rack.totalUnits.toLocaleString('en-IN')}</div></div>
            <div className="stat"><div className="k">Filled levels</div><div className="v">{occupied} / {LEVELS}</div></div>
            <div className="stat"><div className="k">Gross load</div><div className="v">{rack.usedKg} kg</div></div>
          </div>

          <div className="capacity">
            <div className="row"><span>Load utilisation</span><b>{rack.usedKg} / {rack.capacityKg} kg</b></div>
            <div className="bar"><span style={{ width: usedPct + '%', background: barColor }} /></div>
          </div>

          {rack.warnings.length > 0 && (
            <>
              <div className="section-label">Safety alerts</div>
              {rack.warnings.map((w, i) => (
                <div key={i} className={`warn-box ${w.type === 'danger' ? 'danger' : ''}`}>⚠ {w.text}</div>
              ))}
              <div style={{ height: 14 }} />
            </>
          )}

          <div className="section-label">Assign stock (top → base)</div>
          {levelRows}
        </div>
      </>
    );
  }

  return <aside className={`panel ${open ? 'open' : ''}`}>{body}</aside>;
}
