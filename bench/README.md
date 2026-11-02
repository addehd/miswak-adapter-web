# Träbänk med hylla – parametric 3D bench

Parametric 3D model + browser viewer of the wooden bench with lower shelf from the drawing
"Ritning: Träbänk med hylla". Geometry is generated in JS (`js/bench.js`), shown with three.js
(vendored in `vendor/`, r170, loaded via an import map — no build step, no CDN at runtime).

## Run
```
cd bench3d
python3 -m http.server 8000
# open http://localhost:8000/
```
(Opening `index.html` straight from disk won't work: ES modules need an http server.)

Viewer: sliders for length, depth, height, board thickness, shelf thickness, shelf height,
end overhang and apron height; Iso/Front/Side/Top views (elevations are orthographic); orbit with
mouse; Exploded and Plugs toggles; live cut list; Export STL / Export GLB (current size).

Phones / narrow screens (≤ 820 px): the 3D view stacks on top (60 % of the screen height) with the
sliders and cut list below; the camera refits so the whole bench stays in frame in portrait. If
WebGL, import maps or the JS modules fail, a red message is shown over the view instead of a blank
area. Tested in headless Chromium and WebKit at iPhone 13 (390×844) and desktop (1440×900) size:
`python3 tools/devices.py <tag> [chromium,webkit]` → `shots/<tag>-<browser>-<phone|desktop>.png`.

Files: `bench.stl`, `bench.glb` (default size), `shots/*.png` (isometric, front, side, exploded,
ui). Regenerate them with `python3 tools/render.py` (needs Python Playwright + Chromium).

## Default dimensions (mm, pine/spruce – furu/gran)
| Part | Qty | L × W × T |
|---|---|---|
| Seat (sits) | 1 | 1600 × 350 × 25 |
| Side panel (sidoben/gavel) | 2 | 425 × 300 × 25, foot notch 150 wide at floor, 120 at top, 60 high |
| Apron (stödregel/sarg), back | 1 | 1400 × 80 × 25 |
| Lower shelf (nedre hylla) | 1 | 1400 × 280 × 20, top surface 120 above floor |
| Screws ~4.5×50 + ø10 wooden plugs | 19 each | 3 per side through seat, 2 per side into shelf, 2 per side into apron, 5 through seat into apron |

Total height 450 = 425 side + 25 seat.

## Assumptions (where the drawing is unclear or inconsistent)
- **Height:** 450 is the total height; side panels are 425 so the 25 mm seat sits on top.
- **Shelf size:** the material list says 140 × 280 × 25, the front elevation says 1400 × 280 × 20.
  140 is taken as a typo for 1400; thickness 20 (as dimensioned on the elevation and in the part list).
- **End overhang:** shelf and apron fit *between* the side panels, so 1400 mm inner span +
  2 × 25 sides = 1450 mm across the sides. With a 1600 seat that gives **75 mm overhang** at each end
  (the drawing's elevation suggests roughly that). Changing length/overhang/thickness changes the shelf
  and apron length (inner span = length − 2·overhang − 2·thickness).
- **Front/back overhang:** seat 350 deep vs. sides 300 → seat overhangs 25 mm front and back (fixed).
- **Shelf depth:** 280, centred in the 300 mm sides (10 mm set back front and back); follows depth slider.
- **Apron:** one apron, at the back, flush with the sides' back edge, directly under the seat (the
  isometric shows only a back apron; the front elevation shows it seen through). No front apron.
  Same thickness as the boards (25).
- **Shelf height:** "120 mm" read as floor to top of shelf.
- **Foot notch:** trapezoidal cut-out (slanted cheeks) as drawn in the side elevation: 50 % of panel depth
  wide at the floor, 40 % at the top, 14 % of side height tall (60 mm by default; automatically kept below the shelf).
- **Joinery:** butt joints with screws, counterbored and plugged; plug positions are shown as small dots.
  Screw size is a suggestion.
- **Limits:** sliders are clamped so parts stay consistent (min 300 mm shelf, shelf below apron, etc.);
  a warning appears in the panel when a value is limited.
- **Units/axes:** model in mm, Y-up (X = length, Z = depth). STL is in mm, Y-up (rotate in a slicer if
  needed). GLB is in metres (glTF standard) with wood-textured materials per part.
- The cut list gives finished sizes; add waste/planing allowance when buying timber.

_The `tools/` scripts (render.py, devices.py) are not part of this published copy._
