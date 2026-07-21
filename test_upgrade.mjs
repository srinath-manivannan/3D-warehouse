// Quick logic tests for the WMS upgrade (run: node test_upgrade.mjs, then delete).
import { buildAddressBook, rackCodeOf, binCodeOf, allBins } from './src/studio/addressing.js';
import { directedPutAway } from './src/studio/slotting.js';
import { runChecks } from './src/studio/checks.js';
import { SAMPLE_INVENTORY } from './src/studio/inventory.js';
import { shelfCapacity } from './src/studio/binPacking.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗ FAIL:', msg); } };

// ---- layout fixture: storage zone (west) + dispatch zone (east), 4 racks ----
const zone = (id, x, y, w, h, ztype) => ({ id, type: 'zone', x, y, w, h, ztype, name: ztype });
const rack = (id, name, x, y, o = {}) => ({ id, type: 'rack', name, x, y, bays: 3, bayW: 1.2, depth: 1.1, levelCount: 3, levels: {}, rot: 0, ...o });
const door = (id, x, y) => ({ id, type: 'door', x, y, w: 3.2, h: 0.5, name: 'Gate' });

const els = [
  zone('z-a', 12, 10, 22, 16, 'Storage'),
  zone('z-b', 36, 24, 12, 8, 'Dispatch'),
  rack('r-1', 'Rack 1', 20, 16),   // closest to dispatch
  rack('r-2', 'Rack 2', 20, 12),
  rack('r-3', 'Rack 3', 16, 16),
  rack('r-4', 'Rack 4', 16, 12),
  rack('r-5', 'Rack 5', 10, 10),
  rack('r-6', 'Rack 6', 10, 6),
  rack('r-7', 'Rack 7', 4, 6),
  rack('r-8', 'Rack 8', 4, 4),     // farthest
  door('d-1', 44, 15),
];

console.log('\n[1] Addressing');
const book = buildAddressBook(els);
ok(book.zoneCode.get('z-a') === 'Z01', 'north-west zone gets Z01');
ok(book.zoneCode.get('z-b') === 'Z02', 'dispatch zone gets Z02');
const codes = els.filter(e => e.type === 'rack').map(r => rackCodeOf(book, r));
ok(new Set(codes).size === 8, `rack codes unique: ${codes.join(', ')}`);
ok(rackCodeOf(book, els[4]).startsWith('Z01-R'), 'racks inherit their zone code');
const bc = binCodeOf(book, els[2], 1, 4);
ok(/^Z01-R\d{2}-L2-B05$/.test(bc), `bin code format: ${bc}`);
const bins = allBins(els);
ok(bins.length === 8 * 3 * 3, `allBins = racks×levels×bays = ${bins.length}`);
ok(new Set(bins.map(b => b.code)).size === bins.length, 'every bin code unique');

console.log('\n[2] Directed put-away');
const racks = els.filter(e => e.type === 'rack');
const zonesL = els.filter(e => e.type === 'zone');
const doorsL = els.filter(e => e.type === 'door');
// realistic demo quantities so every class gets floor space (washer capped: 3 fit per level)
const inv = SAMPLE_INVENTORY.map(p => ({
  ...p,
  qty: Math.min(p.qty, p.sku === 'WSH-FL7' ? 9 : p.abcClass === 'A' ? 60 : p.abcClass === 'B' ? 40 : 20),
}));
const res = directedPutAway(racks, zonesL, doorsL, inv);
ok(res.placed > 0, `placed ${res.placed} boxes of ${res.skus} SKUs`);
ok(res.skus >= 8, `most SKUs found a home (${res.skus}/9 shelvable)`);
// fridge (1.70m > 1.4m shelf) must be an exception, not silently placed
ok(res.exceptions.some(x => x.sku === 'APP-REF' && /too tall/.test(x.reason)), 'fridge → floor-storage exception (too tall for shelf)');
const lvlOf = (id) => res.updates.find(u => u.id === id).levels;
// heavy: washing machine 62 kg only ever on level 0, and it IS placed
const washerLevels = res.updates.flatMap(u => Object.entries(u.levels).filter(([, l]) => l.sku === 'WSH-FL7').map(([k]) => +k));
ok(washerLevels.length > 0 && washerLevels.every(l => l === 0), `washing machine (62kg) placed, bottom level only [${washerLevels.join(',')}]`);
// ABC: nearest rack all A-class; farthest rack holds no A-class
const nearLevels = Object.values(lvlOf('r-1'));
ok(nearLevels.length > 0 && nearLevels.every(l => l.abcClass === 'A'), 'rack nearest dispatch holds only A-class');
const farLevels = [...Object.values(lvlOf('r-8')), ...Object.values(lvlOf('r-7'))];
ok(farLevels.every(l => l.abcClass !== 'A'), 'farthest racks hold no A-class (C lives far)');
// capacity honesty: no level exceeds true shelf capacity
let capOK = true;
for (const u of res.updates) {
  const r = racks.find(x => x.id === u.id);
  for (const l of Object.values(u.levels)) {
    const cap = shelfCapacity(r.bayW, r.depth, l.x, l.y, l.z) * r.bays;
    if (l.count > cap) capOK = false;
  }
}
ok(capOK, 'no level exceeds true shelfCapacity');
// consolidation: one SKU per level (model invariant)
ok(res.updates.every(u => Object.values(u.levels).every(l => l.sku)), 'every filled level holds exactly one SKU');

console.log('\n[3] Checks');
// overlap
const iss1 = runChecks({ W: 44, L: 30 }, [zone('z', 10, 10, 16, 12, 'Storage'), rack('a', 'A', 10, 10), rack('b', 'B', 10.5, 10)]);
ok(iss1.some(i => i.code === 'overlap' && i.level === 'error'), 'overlap detected as error');
// narrow aisle (racks 1.5 m apart, side by side): a at x=10 (w=3.6), b at x=15.1
const iss2 = runChecks({ W: 44, L: 30 }, [zone('z', 12, 10, 20, 12, 'Storage'), rack('a', 'A', 10, 10), rack('b', 'B', 15.1, 10), door('d', 0, 10)]);
ok(iss2.some(i => i.code === 'aisle'), `narrow aisle flagged (${(iss2.find(i => i.code === 'aisle') || {}).msg || 'none'})`);
// back-to-back (0.1 m) must NOT flag aisle
const iss3 = runChecks({ W: 44, L: 30 }, [zone('z', 12, 10, 20, 12, 'Storage'), rack('a', 'A', 10, 10), rack('b', 'B', 10, 11.2), door('d', 0, 10)]);
ok(!iss3.some(i => i.code === 'aisle'), 'back-to-back pair not flagged');
// no gate
const iss4 = runChecks({ W: 44, L: 30 }, [zone('z', 12, 10, 20, 12, 'Storage'), rack('a', 'A', 10, 10)]);
ok(iss4.some(i => i.code === 'nogate'), 'missing gate flagged');
// unzoned rack
const iss5 = runChecks({ W: 44, L: 30 }, [rack('a', 'A', 30, 25), zone('z', 10, 10, 8, 8, 'Storage'), door('d', 0, 10)]);
ok(iss5.some(i => i.code === 'unzoned'), 'rack outside zones flagged');
// unreachable: rack walled in by other racks on all 4 sides
const wall = [
  zone('z', 20, 15, 24, 20, 'Storage'),
  rack('c', 'Boxed-in', 20, 15, { bays: 2, bayW: 1, depth: 1 }),
  rack('w1', 'W1', 20, 12.5, { bays: 8, bayW: 1, depth: 1 }),
  rack('w2', 'W2', 20, 17.5, { bays: 8, bayW: 1, depth: 1 }),
  rack('w3', 'W3', 15.5, 15, { bays: 1, bayW: 1, depth: 4.5, rot: 0 }),
  rack('w4', 'W4', 24.5, 15, { bays: 1, bayW: 1, depth: 4.5 }),
  door('d', 0, 15),
];
const iss6 = runChecks({ W: 44, L: 30 }, wall);
ok(iss6.some(i => i.code === 'unreachable' && i.ids.includes('c')), 'boxed-in rack flagged unreachable');
ok(!iss6.some(i => i.code === 'unreachable' && i.ids.includes('w1')), 'outer rack still reachable');

console.log('\n[4] QR');
const { default: qrcode } = await import('qrcode-generator');
const qr = qrcode(0, 'M'); qr.addData('Z01-R03-L2-B05'); qr.make();
ok(qr.getModuleCount() > 0, `QR matrix builds (${qr.getModuleCount()}×${qr.getModuleCount()})`);

console.log(`\n===== ${pass} passed, ${fail} failed =====`);
process.exit(fail ? 1 : 0);
