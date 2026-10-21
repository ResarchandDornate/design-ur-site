# UnitySYST (UnityESS site designer): sandbox

The tool is called **UnitySYST** (Aditya, 15.10.26). The folder keeps its old name so paths and the dev-server config stay valid.

An internal tool for UnityESS engineers. Find a site on satellite imagery, draw the plot, pin a drone or
Google Maps photo onto it, choose Ultima or Aqua with a required MWh, auto-lay out the blocks and edit them in 2D/3D.
It is the sandbox for a later platform (backend, accounts, DXF), following RE STACK by PVfarm as a reference
(see `docs/RESTACK_FINDINGS.md`).

**Status: S1 (13.10.26).**
- S0 covers the site, the photo overlay, capacity to units and the spacing rule sets.
- S1 adds auto-layout with alternatives, 2D/3D editing on the satellite map, added components
  (substation, buildings, parking, roads, exclusion zones, transformers, fire walls, RMU, control room)
  and live clearance checks.
- S1 rev 2 (13.10.26) adds:
  - every row split per pattern (1 × N, 2 × N/2, 4 × N/4 …; even rows for back-to-back);
  - formations aligned to the plot edges;
  - whole-layout rotation;
  - edge handles to resize roads, substations, buildings, parking, zones and fire walls;
  - three.js product models drawn inside the map: logo containers, PCS and Aqua cabinets, finned transformers,
    plinths and a building for the MCR.
- S1 rev 3 (13.10.26) adds:
  - undo and redo (⌘Z / ⇧⌘Z, plus buttons on the map; every move, rotate, delete, add, resize and regenerate is one step);
  - Delete key removes the selection;
  - adjustable gap between units and back-to-back gap. The design spacing is separate from the rule minimums, so
    the checks still flag anything below standard;
  - shared step-up transformers in `engine/layout/transformers.ts`: one per block of at most 7 PCS, sized at
    1.25 × MW and rounded up to 0.1 MVA, split evenly, placed ≥ 7.5 m from batteries near the point of connection.
    Both the factor and the PCS limit are editable. Added transformers carry an editable MVA, and the checks flag
    total MVA below what is required.
- S1 rev 4 (13.10.26) adds:
  - **Recommended layout = face-to-face sections**, as in Aditya's reference sketch (`packSections` in `packer.ts`).
    Each section has ≤ 7 PCS in two rows whose PCS fronts face a shared corridor. The section transformer sits mid-corridor,
    ≥ 7.5 m from every container, with the access road down the corridor on both sides of it. Sections tile in a grid,
    and the grid is placed so a transformer is nearest the substation.
  - every pattern is split into numbered sections (one transformer's worth, ≤ 7 PCS), drawn as dashed outlines with
    clickable "Section n" labels, plus a section table (units, MWh, PCS, MW, MVA) in the Layout panel;
  - multi-select: shift-click, shift-drag box, or click a section label or row. Dragging any selected item moves them all.

S1 products: Ultima 350 (5.16 MWh), Aqua 4 (261 kWh) and Aqua 8 (418 kWh). Aura is not plotted yet.

| Pattern | Coupling | Arrangement |
|---|---|---|
| 1:1 / 2:1 sections (recommended) | 1 or 2 containers per PCS | ≤ 7 PCS per section, PCS rows face to face, transformer in the central corridor |
| 1:1 single row | 1 PCSHV 2500 per container, 0.5C / 2 h | containers side by side, PCS in front of each fan end |
| 1:1 back-to-back | same | two rows rear to rear, PCS on the outside of each |
| 2:1 pattern 1 | 2 containers per PCS, 0.25C / 4 h | two containers side by side, one PCS facing both fan ends |
| 2:1 pattern 2 | same | container – PCS – container line (Suryalata) |
| Aqua rows | cabinets per LT panel / AC combiner | two rows facing a shared aisle; Aqua 8 (800 V) feeds the shared step-up transformer(s) |

Step-up transformers are shared by the whole block (not one per container); see `transformers.ts`.

```bash
cd ~/Downloads/"UnityESS Site Designer"
npm install
npm run dev     # http://localhost:5180
npm test        # engine unit tests
npm run build
```

Needs internet for map tiles (Esri World Imagery, OSM) and address search (Nominatim). No API keys.

## Layout
- `src/engine/` — pure TypeScript, no React or MapLibre, unit-tested: geo maths, two-point photo georeferencing,
  sizing (delivered basis, DoD 0.95 × RtE 0.87 as in the Interactive Sizer), usable area, and `layout/`:
  the block library (`blocks.ts`), the angle/offset packer (`packer.ts`) and live clearance checks (`checks.ts`).
  The tests require every generated layout to pass its own checks.
- `src/components/three/` is a MapLibre custom layer (`YardLayer`) that draws the models with three.js in the map's GL
  context. Models are built procedurally in `models.ts`, with canvas textures in `textures.ts` using the canonical
  UnityESS-Logo-Latest.png. An invisible fill-extrusion layer handles click picking. Map zoom is capped at 20, because
  closer in the camera's near plane clips the roofs.
- `src/data/products.json` is a **verbatim snapshot** of the unityess-3d-layout skill catalogue. Update it there and re-copy.
- `src/data/rules.ts` holds the spacing rule sets with a source for each value (UnityESS standard, RE STACK reference).
- `src/store/` is a Zustand store of user choices only; everything derived lives in `derived.ts`.
- Project files are `unityess.layout/1` (skill schema) plus optional `site`, `sizing` and `rules` keys.

## Roadmap
- **S2** — cable routes along trench and road corridors (DC / LV AC / MV), with lengths per type. No costing.
- **S3** — PNG / PDF / JSON export and a polish pass.
- **Platform** — backend, saved projects, sharing, DXF/KMZ, terrain, moved into `unity-ess-platform`.

All numbers are indicative. The fire design, UL 9540A data and the local authority govern.

## Online version (Vercel, free Hobby plan)

- `api/login.ts` checks the sign-in password (env `APP_PASSWORD`) and sets a signed session cookie (`SESSION_SECRET`).
- `api/lead.ts` stores each new project's contact (name, company, phone, email, project) as a private JSON file in Vercel Blob.
- `api/admin.ts` is the contacts page: open `/api/admin`, user `admin`, password `ADMIN_PASSWORD`; "Download CSV" exports the list.
- Nothing else is stored online (no layouts, no reports).
- Local `npm run dev` works as before (no API; password checked in the browser in dev only).
- To take it down: delete the Vercel project (and its Blob store) and the GitHub repo. To update: change things locally, then `git push` (Vercel redeploys).
