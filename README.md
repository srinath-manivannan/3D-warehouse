# Poorvika 3D Warehouse Planner  -> https://3-d-warehouse-ruby.vercel.app/

A browser-based warehouse design and slotting tool: draw a warehouse floor plan in 2D, walk through it in 3D, and simulate exactly what stock fits where — down to a single pallet.

Built as a real warehouse-management workflow, not just a drawing tool: every rack, level and bay gets a unique location code, storage capacity is computed from true box dimensions (not guessed), and layouts can be checked for real-world safety issues (aisle width, reachability, overlaps) before they're built.

## Features

- **2D layout editor** — draw mini-warehouse buildings, zones, racks, walk paths, car ways and gates on a to-scale floor plan. Multiple rack types (longspan, cantilever, mobile trolley, carton flow, long-box, heavy-duty), rotation, duplicate/copy/paste, undo, compass orientation (N/S/E/W).
- **Multi-warehouse workspace** — save, name, switch between and delete any number of warehouse layouts (stored in the browser); JSON backup/restore so layouts survive a browser wipe.
- **3D view** — full walkthrough of the warehouse, or a focused close-up of a single rack or single pallet, with live orbit/zoom controls.
- **Slotting Simulator** — click into any pallet (a bay on a level) and simulate what stock it can hold: live shelf-capacity math from real box dimensions (W×D×H, no rotation — matches how large items actually sit on a shelf), search the product catalogue, place mixed products on one pallet, and see free space update as you go.
- **Location addressing** — every mini warehouse, zone, rack, level and bay gets a stable, derived code (`MW1-Z02-R06-L3-B03`), matching the addressing scheme in `src/studio/addressing.js`.
- **Directed put-away** — an ABC-velocity slotting engine (fast movers near dispatch, heavy items low, one SKU consolidated per level before spilling to the next) in `src/studio/slotting.js`.
- **Safety checks** — flags overlapping racks, racks outside any zone, aisles too narrow for a forklift, unreachable racks, and missing/blocked gates.
- **Central Inventory sync** — pulls sample SKU data in, or imports a full layout from an external team's nested JSON feed (`src/studio/centralImport.js`).
- **Exports** — vector PDF of the plan (`src/studio/planExport.js`) and printable QR bin-label sheets, one per bay, colour-coded by level (`src/studio/labelExport.js`).

## Tech stack

React 18 + Vite, [@react-three/fiber](https://github.com/pmndrs/react-three-fiber) / three.js for the 3D view, [jsPDF](https://github.com/parallax/jsPDF) for PDF export, [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) for bin labels. No backend — layouts persist to `localStorage` in the browser (a MySQL backend design, with schema/API contract, lives in `db/`).

## Getting started

```bash
npm install
npm run dev       # start the dev server (Vite)
npm run build      # production build
npm run preview    # preview the production build locally
```

## Project structure

```
src/
  App.jsx              # 2D planner UI — canvas, tools, sidebar
  studio/
    View3D.jsx          # 3D warehouse view, rack focus & pallet (Slotting Simulator) views
    LevelBinCard.jsx     # per-level / per-pallet stock editor, shared by 2D & 3D
    binPacking.js        # shelf/pallet capacity math
    addressing.js        # location code generation (MW-Z-R-L-B)
    slotting.js           # directed put-away / ABC slotting engine
    checks.js             # layout safety checks
    centralImport.js      # external inventory feed importer
    warehouseStore.js     # localStorage persistence for saved warehouses
    planExport.js         # PDF plan export
    labelExport.js        # QR bin-label PDF export
    inventory.js           # sample product catalogue
db/                    # SQL backend design: schema, sample queries, ER diagram, API contract
```

## Data model

Warehouse (site) → Mini Warehouse (building) → Zone → Rack → Level → Bay (= one pallet/bin). A pallet holds either a single background SKU or a hand-mixed list of product lots. See `Warehouse-Data-Schema.xlsx` / `warehouse-schema.json` for the full schema.
