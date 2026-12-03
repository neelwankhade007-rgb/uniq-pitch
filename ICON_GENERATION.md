# Icon Generation Prompt

## Context

The **Uniq Pitch** Chrome extension needs three PNG icons at `icons/icon16.png`, `icons/icon48.png`, and `icons/icon128.png`.

## Design Spec

| Property       | Value                          |
| -------------- | ------------------------------ |
| Shape          | Rounded-rectangle (18% corner radius) |
| Background     | `#1a1a2e` (dark navy)          |
| Accent color   | `#e94560` (coral red)          |
| Secondary text | `#e0e0e0` (light gray)         |
| Sizes          | 16×16, 48×48, 128×128 px       |
| Format         | PNG with transparency outside the rounded rect |

## Icon Content

A vertically stacked **pitch-shift symbol**:

1. **Top:** An upward-pointing triangle (▲) in `#e94560`, centered horizontally, occupying roughly the top third.
2. **Center:** A short horizontal bar in `#e0e0e0`, 2-3 px tall (scaled proportionally), spanning ~1/3 the icon width.
3. **Bottom:** A downward-pointing triangle (▼) in `#e94560`, mirroring the top triangle, occupying roughly the bottom third.

The triangles represent "pitch up / pitch down" controls. Keep the design clean and legible even at 16×16.

## How to Generate

### Option A — Node.js (no native deps)

Run the script at `icons/generate-icons.js` from the project root:

```bash
node icons/generate-icons.js
```

It produces all three sizes using only `zlib` (no Canvas, no Sharp).

### Option B — Any image tool

Create the three PNGs to the spec above in Figma, Photoshop, GIMP, or any SVG-to-PNG converter. Place them at:

```
icons/icon16.png
icons/icon48.png
icons/icon128.png
```

### Option C — ImageMagick one-liner

```bash
for SIZE in 16 48 128; do
  convert -size ${SIZE}x${SIZE} xc:none \
    -fill '#1a1a2e' -draw "roundrectangle 0,0 $((SIZE-1)),$((SIZE-1)) $((SIZE*18/100)),$((SIZE*18/100))" \
    -fill '#e94560' -draw "polygon $((SIZE/2)),$((SIZE*12/100)) $((SIZE*80/100)),$((SIZE*38/100)) $((SIZE*20/100)),$((SIZE*38/100))" \
    -fill '#e0e0e0' -draw "rectangle $((SIZE*30/100)),$((SIZE*47/100)) $((SIZE*70/100)),$((SIZE*53/100))" \
    -fill '#e94560' -draw "polygon $((SIZE/2)),$((SIZE*88/100)) $((SIZE*80/100)),$((SIZE*62/100)) $((SIZE*20/100)),$((SIZE*62/100))" \
    icons/icon${SIZE}.png
done
```

## Verification

After generating, confirm:
- All three files exist under `icons/`.
- The manifest at `manifest.json` references them as `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png`.
- Loading the extension in `chrome://extensions` (Developer mode → Load unpacked) shows the icon in the toolbar.
