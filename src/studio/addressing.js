// Location addressing — gives every mini warehouse, zone, rack, level and bay a
// unique, stable code. Scheme (full WMS location hierarchy):
//   Mini WH  MW1, MW2…  buildings inside the site, reading order (optional layer)
//   Zone     Z01, Z02…  numbered inside their mini warehouse (or site-wide)
//   Rack     R01, R02…  numbered inside their zone, reading order
//   Level    L1…Ln      bottom shelf = L1
//   Bay      B01…Bnn    west→east (or north→south when the rack is rotated)
// Full bin code example:  MW1-Z01-R03-L2-B05  — the join key for labels and scans.

const pad2 = (n) => String(n).padStart(2, '0');

const inZone = (r, z) => Math.abs(r.x - z.x) <= z.w / 2 && Math.abs(r.y - z.y) <= z.h / 2;

// Build the code maps for the current layout. Codes are derived from position,
// so the plan itself is the single source of truth (re-runs are deterministic).
export function buildAddressBook(elements) {
  const minis = elements.filter((e) => e.type === 'mini').sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const zones = elements.filter((e) => e.type === 'zone');
  const racks = elements.filter((e) => e.type === 'rack');

  const miniCode = new Map(minis.map((m, i) => [m.id, `MW${i + 1}`]));

  // zones grouped per mini warehouse (or site-wide when outside every mini)
  const zoneMini = new Map();
  const zGroups = new Map();
  for (const z of zones) {
    const m = minis.find((mm) => inZone(z, mm)) || null;
    zoneMini.set(z.id, m);
    const key = m ? m.id : '__site__';
    if (!zGroups.has(key)) zGroups.set(key, []);
    zGroups.get(key).push(z);
  }
  const zoneCode = new Map();
  for (const list of zGroups.values()) {
    list.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    list.forEach((z, i) => zoneCode.set(z.id, `Z${pad2(i + 1)}`));
  }

  const rackCode = new Map();
  const rackZone = new Map();
  const byZone = new Map();
  for (const r of racks) {
    const z = zones.find((zz) => inZone(r, zz)) || null;
    rackZone.set(r.id, z);
    const key = z ? z.id : '__unzoned__';
    if (!byZone.has(key)) byZone.set(key, []);
    byZone.get(key).push(r);
  }
  for (const list of byZone.values()) {
    list.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    list.forEach((r, i) => rackCode.set(r.id, `R${pad2(i + 1)}`));
  }
  return { zoneCode, rackCode, rackZone, miniCode, zoneMini };
}

export function miniCodeOf(book, mini) {
  return mini ? (book.miniCode.get(mini.id) || 'MW0') : 'MW0';
}

export function zoneCodeOf(book, zone) {
  if (!zone) return 'Z00';
  const z = book.zoneCode.get(zone.id) || 'Z00';
  const m = book.zoneMini?.get(zone.id);
  return m ? `${book.miniCode.get(m.id)}-${z}` : z;
}

// e.g. "Z01-R03"
export function rackCodeOf(book, rack) {
  const z = book.rackZone.get(rack.id);
  return `${zoneCodeOf(book, z)}-${book.rackCode.get(rack.id) || 'R00'}`;
}

// e.g. "Z01-R03-L2-B05" (level and bay are 0-based indexes here)
export function binCodeOf(book, rack, level, bay) {
  return `${rackCodeOf(book, rack)}-L${level + 1}-B${pad2(bay + 1)}`;
}

// Every bin in the layout, flat — used by the label sheet and exports.
// [{ code, zoneName, zoneCode, rackName, rackCode, level, bay, levelCount }]
export function allBins(elements) {
  const book = buildAddressBook(elements);
  const racks = elements.filter((e) => e.type === 'rack');
  const out = [];
  for (const r of racks) {
    const z = book.rackZone.get(r.id);
    for (let l = 0; l < (r.levelCount || 3); l++) {
      for (let b = 0; b < (r.bays || 1); b++) {
        out.push({
          code: binCodeOf(book, r, l, b),
          zoneName: z ? (z.name || z.ztype) : 'Unzoned',
          zoneCode: zoneCodeOf(book, z),
          rackName: r.name || '',
          rackCode: book.rackCode.get(r.id) || 'R00',
          level: l, bay: b, levelCount: r.levelCount || 3,
          rackId: r.id,
        });
      }
    }
  }
  return out;
}
