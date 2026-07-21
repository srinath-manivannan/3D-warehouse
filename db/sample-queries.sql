-- ============================================================================
-- Sample FEED and PULL queries (MySQL 8) — matches db/schema.sql
-- ============================================================================

-- ---------------------------------------------------------------- FEED: skus
INSERT INTO skus (sku, name, category, box_x, box_y, box_z, weight_kg, abc_class, gtin) VALUES
  ('MOB-RN13', 'Redmi Note 13',     'Mobiles',     0.18, 0.10, 0.05, 0.45, 'A', '8901234000013'),
  ('TV-SM43',  'Samsung TV 43"',    'Television',  1.05, 0.15, 0.65, 12.5, 'C', '8901234000431'),
  ('AUD-BOAT', 'boAt Headphones',   'Audio',       0.22, 0.20, 0.10, 0.5,  'A', '8901234000306')
ON DUPLICATE KEY UPDATE name=VALUES(name), category=VALUES(category),
  box_x=VALUES(box_x), box_y=VALUES(box_y), box_z=VALUES(box_z),
  weight_kg=VALUES(weight_kg), abc_class=VALUES(abc_class), gtin=VALUES(gtin);

-- -------------------------------------------------- FEED: one layout (subset)
INSERT INTO warehouses (id, name, width_m, length_m)
VALUES ('wh-demo-wms-1', 'WMS Demo', 44, 30)
ON DUPLICATE KEY UPDATE name=VALUES(name), width_m=VALUES(width_m), length_m=VALUES(length_m);

INSERT INTO mini_warehouses (id, warehouse_id, code, name, x, y, w, h)
VALUES ('demo-mini3', 'wh-demo-wms-1', 'MW3', 'Mini WH 3', 14, 27, 20, 5);

INSERT INTO zones (id, warehouse_id, mini_id, code, full_code, ztype, name, x, y, w, h)
VALUES ('demo-south-z', 'wh-demo-wms-1', 'demo-mini3', 'Z01', 'MW3-Z01', 'Storage', 'South Store', 14, 27, 18, 4);

INSERT INTO racks (id, warehouse_id, zone_id, code, full_code, name, x, y, bays, bay_w, depth_m, level_count, rot, rtype)
VALUES ('demo-south-r2', 'wh-demo-wms-1', 'demo-south-z', 'R02', 'MW3-Z01-R02', 'Rack S2',
        9, 27.4, 3, 1.2, 1.1, 3, 0, 'Longspan Shelving');

-- bins: rack levels × bays (backend generates these on every layout save)
INSERT INTO bins (warehouse_id, rack_id, level_idx, bay_idx, code, is_claimed) VALUES
  ('wh-demo-wms-1', 'demo-south-r2', 2, 0, 'MW3-Z01-R02-L3-B01', 0),
  ('wh-demo-wms-1', 'demo-south-r2', 2, 1, 'MW3-Z01-R02-L3-B02', 0),
  ('wh-demo-wms-1', 'demo-south-r2', 2, 2, 'MW3-Z01-R02-L3-B03', 1);  -- hand-mixed pallet

-- stock: mixed pallet on L3-B03 (TV + phone), with ledger rows
INSERT INTO bin_lots (bin_id, sku, qty)
SELECT b.id, 'TV-SM43', 1 FROM bins b WHERE b.code='MW3-Z01-R02-L3-B03' AND b.warehouse_id='wh-demo-wms-1';
INSERT INTO inventory_moves (warehouse_id, bin_id, bin_code, sku, qty_delta, move_type, ref)
SELECT b.warehouse_id, b.id, b.code, 'TV-SM43', 1, 'putaway', 'ui-pallet-editor'
FROM bins b WHERE b.code='MW3-Z01-R02-L3-B03' AND b.warehouse_id='wh-demo-wms-1';

-- ------------------------------------------- FEED: a scan put-away (upsert)
-- POST /moves {binCode:'MW3-Z01-R02-L3-B03', sku:'MOB-RN13', qtyDelta:+12}
INSERT INTO bin_lots (bin_id, sku, qty)
SELECT b.id, 'MOB-RN13', 12 FROM bins b
WHERE b.warehouse_id='wh-demo-wms-1' AND b.code='MW3-Z01-R02-L3-B03'
ON DUPLICATE KEY UPDATE qty = qty + 12;

INSERT INTO inventory_moves (warehouse_id, bin_id, bin_code, sku, qty_delta, move_type, ref, created_by)
SELECT b.warehouse_id, b.id, b.code, 'MOB-RN13', 12, 'putaway', 'GRN-2026-0713', 'scanner-07'
FROM bins b WHERE b.warehouse_id='wh-demo-wms-1' AND b.code='MW3-Z01-R02-L3-B03';

-- A pick (−5) works the same with qty = qty - 5 and move_type='pick';
-- delete the lot row when qty reaches 0:
-- DELETE FROM bin_lots WHERE qty <= 0;

-- ============================================================== PULL queries

-- 1. Scanner: what is in this bin? (GET /bins/:code)
SELECT * FROM v_bin_inventory
WHERE warehouse_id='wh-demo-wms-1' AND bin_code='MW3-Z01-R02-L3-B03';

-- 2. Rack banner totals (GET /reports/stock?by=rack)
SELECT * FROM v_rack_summary WHERE warehouse_id='wh-demo-wms-1';

-- 3. Stock by category per zone
SELECT zone_code, category, SUM(qty) AS units
FROM v_bin_inventory
WHERE warehouse_id='wh-demo-wms-1' AND sku IS NOT NULL
GROUP BY zone_code, category
ORDER BY zone_code, units DESC;

-- 4. Where is a SKU? (find every pallet holding it)
SELECT bin_code, qty FROM v_bin_inventory
WHERE warehouse_id='wh-demo-wms-1' AND sku='MOB-RN13'
ORDER BY qty DESC;

-- 5. Movement history of one bin (GET /bins/:code/history)
SELECT created_at, move_type, sku, qty_delta, ref, created_by
FROM inventory_moves
WHERE warehouse_id='wh-demo-wms-1' AND bin_code='MW3-Z01-R02-L3-B03'
ORDER BY created_at DESC;

-- 6. Free-space inputs for a pallet (the app computes fits from these)
SELECT r.bay_w, r.depth_m, s.box_x, s.box_y, s.box_z, l.qty
FROM bins b
JOIN racks r ON r.id=b.rack_id
LEFT JOIN bin_lots l ON l.bin_id=b.id
LEFT JOIN skus s ON s.sku=l.sku
WHERE b.warehouse_id='wh-demo-wms-1' AND b.code='MW3-Z01-R02-L3-B03';

-- 7. Audit: does current stock match the ledger? (must return no rows)
SELECT l.bin_id, l.sku, l.qty AS current_qty, COALESCE(m.total,0) AS ledger_qty
FROM bin_lots l
JOIN bins b ON b.id = l.bin_id
LEFT JOIN (
  SELECT bin_id, sku, SUM(qty_delta) AS total
  FROM inventory_moves GROUP BY bin_id, sku
) m ON m.bin_id = l.bin_id AND m.sku = l.sku
WHERE l.qty <> COALESCE(m.total, 0);
