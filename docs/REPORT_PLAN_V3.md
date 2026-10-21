# UnitySYST report: draft structure (for version 3)

Status: draft for Aditya's review (15.10.26). Nothing here is built yet.
- Version 2 = cable routes and cable schedule.
- Version 3 = this report.

## Reference material
- **Sample output:** `~/Downloads/PVsyst-AL-CAN EXPORTS PVT.LTD. - Unit 2.pdf` (PVsyst 7.4, 490 kWp, 10 pages). It runs:
  1. cover;
  2. project and results summary with a contents page;
  3. general parameters;
  4. array characteristics and losses;
  5. main results (monthly table and charts);
  6. loss diagram;
  7. predefined graphs;
  8. P50/P90;
  9. single-line diagram;
  10. CO₂ balance.
- **Guide:** `~/Downloads/file_9B7A7B39-70D6-438F-B047-DA533435BB27.pdf` (PVsyst V8 "My first project", 83 pages). It describes the workflow; it does not lay out the report.

## Conventions to copy from PVsyst
- **Every page:** a running header with the logo, project name and layout option (PVsyst's "variant"), plus a footer with the date, "UnitySYST" and "page n/N".
- **Page 2:**
  - summary boxes for Site, System and Results;
  - a key-figures strip;
  - a numbered table of contents.
- **Tables:** two columns of parameter and value-with-unit. Derived values look different from user inputs, and defaults are marked as defaults.
- **Charts:** each one states its basis (for example "delivered basis, 0.95 DoD × 0.87 RtE").
- **Warnings and disclaimers:** warnings appear inline. A final page holds the assumptions and disclaimers.

## Proposed sections
1. **Cover:** UnityESS logo (canonical file), "UnitySYST · BESS design report", project, customer, location, system size (MWh / MW), layout option, date and version.
2. **Project and results summary:**
   - site (coordinates, plot area, usable area after setback);
   - system (product, units, PCS, transformers, sections);
   - key figures: installed MWh, delivered MWh per cycle, MW, duration and C-rate, footprint in m², MWh per acre;
   - contents.
3. **Equipment and parameters:**
   - battery, PCS, step-up transformers (MVA each), RMU/MCR/aux;
   - bill of quantities, with the datasheet cited;
   - the rule set used.
4. **Site layout:**
   - 2D plan on satellite imagery with key dimensions;
   - 3D view;
   - section table;
   - clearance compliance list (NFPA 855 and UnityESS rules: pass or flag).
5. **Electrical (from version 2):**
   - auto single-line diagram;
   - cable schedule summary (route lengths per type and per section).
6. **Energy and performance:**
   - BESS loss cascade (nameplate → DoD → DC/PCS/transformer/aux losses → delivered at the point of connection);
   - annual throughput at N cycles per day;
   - capacity over the project life (degradation curve).
7. **Optional pages:**
   - typical-day charge and discharge profile (needs a use case);
   - CO₂ / renewable shifting (needs a grid emission factor).
8. **Assumptions, disclaimers and next steps:** contact block with a call to action. This is the lead hook.

## Inputs needed before building (numbers gate)
- **Cycles per day and project life:** for throughput and degradation.
- **Degradation / cycle-life curve:** which datasheet.
- **Loss split:** how RtE 0.87 divides into DC, PCS, transformer and auxiliaries; or show RtE as one block.
- **Grid emission factor:** only if the CO₂ page stays.
- **No prices** anywhere: the report is not a costing document.
