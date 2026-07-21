// Layout safety checks — the things an experienced warehouse planner looks for:
//   · racks overlapping each other (impossible build)
//   · racks outside any zone (no address, no put-away)
//   · aisles too narrow for a forklift between facing racks
//   · racks a worker/forklift cannot reach from any gate
//   · no gate at all / gate blocked
// Pure function: give it the building + elements, get a list of issues back.

export const AISLE_MIN = 3.0;        // m — counterbalance forklift working aisle
export const BACK_TO_BACK = 0.35;    // m — racks closer than this count as intentional back-to-back pairs

const foot = (el) => {
  if (el.type === 'rack') {
    const w = el.bays * el.bayW, h = el.depth;
    return el.rot ? { w: h, h: w } : { w, h };
  }
  return { w: el.w, h: el.h };
};

const rect = (el) => {
  const f = foot(el);
  return { x0: el.x - f.w / 2, x1: el.x + f.w / 2, y0: el.y - f.h / 2, y1: el.y + f.h / 2 };
};

// 1 mm tolerance — touching (back-to-back / end-to-end) racks are NOT overlaps,
// and float maths like 26.3+0.55 vs 27.4-0.55 must not trigger false alarms
const EPS = 1e-3;
const overlap = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;

// gap between two rects along x/y when their projections overlap on the other axis
const gapBetween = (a, b) => {
  const xOver = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const yOver = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (yOver > 0.3 && xOver <= 0) return b.x0 >= a.x1 ? b.x0 - a.x1 : a.x0 - b.x1; // side by side
  if (xOver > 0.3 && yOver <= 0) return b.y0 >= a.y1 ? b.y0 - a.y1 : a.y0 - b.y1; // front/back
  return null;
};

export function runChecks(bld, elements, opts = {}) {
  const aisleMin = opts.aisleMin ?? AISLE_MIN;
  const issues = [];
  const racks = elements.filter((e) => e.type === 'rack');
  const zones = elements.filter((e) => e.type === 'zone');
  const doors = elements.filter((e) => e.type === 'door');
  const minis = elements.filter((e) => e.type === 'mini');

  // 0. mini warehouses: buildings must not overlap; zones should live inside one
  for (let i = 0; i < minis.length; i++)
    for (let j = i + 1; j < minis.length; j++)
      if (overlap(rect(minis[i]), rect(minis[j])))
        issues.push({ level: 'error', code: 'mini-overlap', ids: [minis[i].id, minis[j].id], msg: `${minis[i].name} overlaps ${minis[j].name} — two buildings cannot share floor` });
  if (minis.length) {
    for (const z of zones) {
      const inside = minis.some((m) => Math.abs(z.x - m.x) <= m.w / 2 && Math.abs(z.y - m.y) <= m.h / 2);
      if (!inside) issues.push({ level: 'warn', code: 'zone-outside', ids: [z.id], msg: `Zone "${z.name || z.ztype}" is outside every mini warehouse` });
    }
  }

  // 1. overlaps (error)
  for (let i = 0; i < racks.length; i++)
    for (let j = i + 1; j < racks.length; j++)
      if (overlap(rect(racks[i]), rect(racks[j])))
        issues.push({ level: 'error', code: 'overlap', ids: [racks[i].id, racks[j].id], msg: `${racks[i].name} overlaps ${racks[j].name}` });

  // 2. rack outside any zone (warn)
  for (const r of racks) {
    const inZone = zones.some((z) => Math.abs(r.x - z.x) <= z.w / 2 && Math.abs(r.y - z.y) <= z.h / 2);
    if (!inZone) issues.push({ level: 'warn', code: 'unzoned', ids: [r.id], msg: `${r.name} is outside every zone — it has no location code` });
  }

  // 3. narrow aisles between facing racks (warn) — back-to-back pairs are fine
  for (let i = 0; i < racks.length; i++)
    for (let j = i + 1; j < racks.length; j++) {
      const g = gapBetween(rect(racks[i]), rect(racks[j]));
      if (g != null && g > BACK_TO_BACK && g < aisleMin)
        issues.push({ level: 'warn', code: 'aisle', ids: [racks[i].id, racks[j].id], msg: `Aisle ${g.toFixed(1)} m between ${racks[i].name} and ${racks[j].name} — forklift needs ${aisleMin} m` });
    }

  // 4. gates
  if (!doors.length && racks.length) {
    issues.push({ level: 'warn', code: 'nogate', ids: [], msg: 'No gate placed — goods have no way in or out' });
  }

  // 5. reachability: BFS over a 0.5 m grid from the gates; racks are obstacles
  if (doors.length && racks.length) {
    const CELL = 0.5;
    const NX = Math.max(1, Math.round(bld.W / CELL));
    const NY = Math.max(1, Math.round(bld.L / CELL));
    const blocked = new Uint8Array(NX * NY);
    const rackRects = racks.map((r) => ({ id: r.id, rc: rect(r) }));
    for (const { rc } of rackRects) {
      const cx0 = Math.max(0, Math.floor(rc.x0 / CELL)), cx1 = Math.min(NX - 1, Math.ceil(rc.x1 / CELL) - 1);
      const cy0 = Math.max(0, Math.floor(rc.y0 / CELL)), cy1 = Math.min(NY - 1, Math.ceil(rc.y1 / CELL) - 1);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) blocked[cy * NX + cx] = 1;
    }
    const seen = new Uint8Array(NX * NY);
    const queue = [];
    for (const d of doors) {
      const cx = Math.min(NX - 1, Math.max(0, Math.floor(d.x / CELL - (d.x >= bld.W ? 1 : 0))));
      const cy = Math.min(NY - 1, Math.max(0, Math.floor(d.y / CELL - (d.y >= bld.L ? 1 : 0))));
      const k = cy * NX + cx;
      if (!blocked[k] && !seen[k]) { seen[k] = 1; queue.push(k); }
    }
    while (queue.length) {
      const k = queue.pop();
      const cx = k % NX, cy = (k / NX) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= NX || ny >= NY) continue;
        const nk = ny * NX + nx;
        if (!blocked[nk] && !seen[nk]) { seen[nk] = 1; queue.push(nk); }
      }
    }
    for (const { id, rc } of rackRects) {
      const cx0 = Math.max(0, Math.floor(rc.x0 / CELL) - 1), cx1 = Math.min(NX - 1, Math.ceil(rc.x1 / CELL));
      const cy0 = Math.max(0, Math.floor(rc.y0 / CELL) - 1), cy1 = Math.min(NY - 1, Math.ceil(rc.y1 / CELL));
      let ok = false;
      for (let cy = cy0; cy <= cy1 && !ok; cy++)
        for (let cx = cx0; cx <= cx1 && !ok; cx++)
          if (seen[cy * NX + cx]) ok = true;
      if (!ok) {
        const r = racks.find((x) => x.id === id);
        issues.push({ level: 'warn', code: 'unreachable', ids: [id], msg: `${r.name} cannot be reached from any gate` });
      }
    }
  }

  return issues;
}
