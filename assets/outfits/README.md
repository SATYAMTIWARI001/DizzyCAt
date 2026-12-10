# Custom Outfits (`assets/outfits/`)

PixelPaw includes 14 built-in 3D accessories in `overlay/outfits.js` that attach directly to skeleton bones (`Head`, `Face`, `Neck`, `Back`) so they follow every animation:

- **Head**: `top_hat`, `party_hat`, `wizard_hat`, `beanie`, `crown`, `santa_hat`, `headphones`
- **Face**: `glasses`, `sunglasses`
- **Neck**: `bow_tie`, `bandana`, `scarf`, `collar_bell`
- **Back**: `cape`, `backpack`

To customize or add your own `.glb` accessory:
1. Export a small centered `.glb` prop in `assets/outfits/` (e.g. `beret.glb`).
2. Register it in `overlay/outfits.js` inside `OUTFIT_CATALOG` with its `slot` (`head`, `face`, `neck`, or `back`) and optional `glb` path; `outfits.js` automatically loads it via `GLTFLoader` and attaches it to the corresponding bone socket.
