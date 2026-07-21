# Poorvika Warehouse — Backend API contract v1

How the planner (frontend) **feeds** data into SQL and **pulls** it back.
Validate every request body against `warehouse-schema.json`. All routes return JSON.
DB schema: `db/schema.sql` · ER: `db/er-diagram.mermaid` · flows: `db/data-flow.mermaid`.

---

## 1. The two golden rules

**Rule 1 — layout saves are transactional and regenerate codes.**
`PUT /warehouses/:id/layout` replaces the whole layout in ONE transaction:
upsert layout tables → renumber codes (MW/Z/R by reading order: north→south, west→east)
→ rebuild `bins` (racks × levels × bays; keep the stock of bins that still exist,
delete stock of bins that disappeared, writing `adjust` moves) → done.
Codes are derived from positions; the DB copy exists only for fast scan lookups.

**Rule 2 — stock never changes silently.**
Every change to `bin_lots` writes one `inventory_moves` row (`putaway`, `pick`,
`adjust`, `transfer_in/out`). Current stock must always equal the sum of its moves.

---

## 2. Endpoints

| # | Method & path | Purpose | Feed / Pull |
|---|---------------|---------|-------------|
| 1 | `GET /warehouses` | list warehouses (switcher) | pull |
| 2 | `GET /warehouses/:id/layout` | full planner JSON for one warehouse | pull |
| 3 | `PUT /warehouses/:id/layout` | save whole layout (autosave target) | feed |
| 4 | `GET /skus` | catalogue for Sync Inventory / pallet editor | pull |
| 5 | `PUT /skus` | upsert catalogue (from Central Inventory) | feed |
| 6 | `GET /bins/:code?wh=:id` | scan lookup: one bin + its lots | pull |
| 7 | `POST /moves` | scan put-away / pick / adjust on one bin | feed |
| 8 | `GET /bins/:code/history?wh=:id` | movement ledger of one bin | pull |
| 9 | `GET /reports/stock?wh=:id&by=zone|rack|category|sku` | totals | pull |

---

## 3. JSON ⇄ SQL mapping (the important one)

### 3.1 Layout save — `PUT /warehouses/:id/layout`

Request body = the planner's Warehouse JSON (see `warehouse-schema.json`).

| JSON (planner) | SQL destination |
|---|---|
| `bld.W`, `bld.L` | `warehouses.width_m`, `length_m` |
| `elements[type=mini]` → `x,y,w,h,name` | `mini_warehouses` (+ generated `code`) |
| `elements[type=zone]` → `ztype,x,y,w,h,name` | `zones` (+ `mini_id` = building containing centre, `code`, `full_code`) |
| `elements[type=rack]` → `bays,bayW,depth,levelCount,rot,rtype,x,y,name` | `racks` (+ `zone_id` = zone containing centre, `code`, `full_code`) |
| `elements[type=walk|car]` | `paths.kind` |
| `elements[type=door]` | `gates` |
| each rack × `levelCount` × `bays` | `bins` rows (`level_idx`, `bay_idx`, `code`) |
| `rack.levels[i]` **background stock** (`sku`, `count`) | split over UNCLAIMED bays exactly like the UI: `per = ceil(count / unclaimedBays)`, bay k gets `min(per, remaining)` → one `bin_lots` row per non-empty bay |
| `rack.levels[i].bays[b]` (claimed pallet) | `bins.is_claimed = 1` for that bin; each Lot → one `bin_lots` row (`bin_id, sku, qty`) |

### 3.2 Layout pull — `GET /warehouses/:id/layout` (reverse mapping)

Rebuild the planner JSON:
- layout tables → `elements[]` (drop the generated codes; the app re-derives them)
- for each rack level: bins with `is_claimed=1` → `levels[i].bays[bay_idx] = lots[]`;
  bins with `is_claimed=0` and lots of ONE common sku → summed into the level's
  background `count` (+ `item/sku/category/x/y/z` from `skus`).
  This round-trips exactly because claiming is stored per bin.

### 3.3 Scan put-away — `POST /moves`

```json
{
  "warehouseId": "wh-demo-wms-1",
  "binCode": "MW1-Z02-R03-L2-B05",
  "sku": "MOB-RN13",
  "qtyDelta": 12,
  "moveType": "putaway",
  "ref": "GRN-2026-0713",
  "createdBy": "scanner-07"
}
```

Server steps (one transaction):
1. `SELECT id FROM bins WHERE warehouse_id=? AND code=?` (unique index — 1 row)
2. Optional guard: reject if the units don't fit
   (`Σ ceil(qty/cols)×box_y ≤ 0.9 × depth_m`, `box_z ≤ 1.4` — same maths as the app)
3. Upsert `bin_lots (bin_id, sku) qty += qtyDelta` (delete the row at qty 0)
4. Insert `inventory_moves` row
5. Return the updated bin (same shape as `GET /bins/:code`)

### 3.4 Scan lookup — `GET /bins/:code` response

```json
{
  "binCode": "MW3-Z01-R02-L3-B03",
  "warehouseId": "wh-demo-wms-1",
  "rack": { "code": "MW3-Z01-R02", "name": "Rack S2", "rtype": "Longspan Shelving" },
  "zone": { "code": "MW3-Z01", "ztype": "Storage", "name": "South Store" },
  "mini": { "code": "MW3", "name": "Mini WH 3" },
  "levelNo": 3, "bayNo": 3,
  "status": "active", "isClaimed": true,
  "pallet": { "usableW": 1.08, "usableD": 0.99, "height": 1.4 },
  "lots": [
    { "sku": "TV-SM43", "product": "Samsung TV 43\"", "category": "Television", "qty": 1,
      "box": { "x": 1.05, "y": 0.15, "z": 0.65 } },
    { "sku": "MOB-RN13", "product": "Redmi Note 13", "category": "Mobiles", "qty": 1,
      "box": { "x": 0.18, "y": 0.10, "z": 0.05 } }
  ]
}
```

---

## 4. Numbering & constants the backend must copy

- Codes: `MW{n}` buildings, `Z{nn}` zones **per building**, `R{nn}` racks per zone,
  `L{n}` levels bottom-up from 1, `B{nn}` bays from 01 (west→east; rotated racks north→south).
  Reading order everywhere: smaller y first, then smaller x.
- LEVEL_HEIGHT = 1.4 m · usable pallet floor = 0.9 × bayW × 0.9 × depth
- Packing: `cols = floor(usableW / box_x)`; lot depth = `ceil(qty/cols) × box_y`;
  fits when Σ lot depths ≤ usableD and `box_z ≤ 1.4`
- Put-away rules: weight ≥ 20 kg → level 1 only; ≥ 8 kg → levels 1–2;
  A-class → racks nearest a Dispatch zone (fallback Packing zone, then gates)

---

## 5. Migration order (first deployment)

1. Run `db/schema.sql`
2. `PUT /skus` with the catalogue (10 sample SKUs → later the real Central Inventory)
3. For each warehouse in a `Backup file` JSON: `PUT /warehouses/:id/layout`
4. Point the app's `warehouseStore.js` + `fetchInventory()` at the API
   (both files were built with swap-in comments for exactly this)
