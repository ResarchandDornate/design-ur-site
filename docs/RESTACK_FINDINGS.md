# RE STACK (PVfarm): what we learned (13.10.26)

Method: the REA reverse-engineering agent read restack.pvfarm.io, its tour images, the public Notion
"Getting Started" page and the static JS bundles that the public sign-up shell loads. Nothing was run,
no account was created, and we stopped at the Keycloak login. Everything below is paraphrased.

## Input model
- The app sizes by **target number of batteries / primary blocks**, not MWh (the bundle never mentions MWh). Units are metric or imperial.
- **Block presets** are vendor archetypes (single, dual or triple-row end MVT, central MVT, distributed MVT,
  modular), each with battery/PCS dimensions and gap arrays (`battery_horizontal_gaps`, `pcs_vertical_gaps`, …),
  PCS placement (embedded/overlay, top/middle/bottom) and block variants.
- **Roads** are generated as a grid with angle, shift, width, curb radius, aisle width, boundary offset and perimeter
  roads. An auto-optimiser scans 0–180° and offsets to maximise block count.
- **Zones** are rectangle, circle or polygon. Type Inner means roads pass through; Outer means roads stay outside.
  Each zone has a clearance offset. Area roles are buildable, excluded and reference.
- **Imports:** DXF, KML/KMZ, prototype JSON.

## Numbers observed (defaults)
- Container-to-block-edge clearance 1.8 m; row gap 1.5 m; column gap 0 (paired containers touch).
- Road width 10.1 m and curb radius 12.2 m. The raw defaults of 30 and 40 are probably feet.
- MV: 6 PCS per circuit, bundle clearance 0.11 m, lead-in clearance 0.5 m. AUX transformer serves up to 50 connections.
- **No setback, NFPA or fire-separation rules found.** Spacing is only gaps and zone offsets.

## Outputs
Blocks/PCS used of available, MVT count, site coverage, buildable area, footprint, MV circuits, MV and AUX cable
lengths, cut/fill, and a noise map (ISO 9613-2). PDF "engineering plan" and noise report marked
not-for-construction, plus DXF and KML export. Revisions are saved per project. No side-by-side compare view was found.

## Stack
React + zustand, custom 2D canvas (no map library), Three.js 3D, ClipperLib geometry in web workers.
Imagery from Mapbox, Esri, Google tiles and Sentinel-2; Terrarium elevation; SoilGrids, Open-Meteo and
surface-water screening.

## MV routing (inferred from minified worker)
PCS are grouped row by row into balanced circuits of `mv_circuit_size`. Routes come from an orthogonal corridor
graph along the road and channel gaps, with a BFS tree from the MV point (not Dijkstra, not a Steiner tree).
Cables sharing a road are bundled. Blocks are picked nearest-first to the MV point until the target is met.

## What we take for UnityESS Site Designer
1. Block presets per UnityESS product (Ultima BESS–PCS–BESS, Aqua and Aura cabinet rows) with explicit gap arrays, for S1.
2. A road-grid angle/offset scan to maximise fit, for S1.
3. Inner/outer exclusion zones with clearance offsets, for S1.
4. Manhattan corridor routing along roads and gaps with circuit grouping and bundling, for S2. Lengths only.
5. Where we differ: we size from MWh on the delivered basis, enforce fire separation and setbacks
   (UnityESS / NFPA 855), and start from a georeferenced site photo.
