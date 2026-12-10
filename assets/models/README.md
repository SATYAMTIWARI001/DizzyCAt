# Custom `.glb` Pet Models

PixelPaw ships with three procedural Three.js pets (`cat`, `dog`, `bird`) that require zero external files.

To add your own 3D `.glb` pet:

1. Place your `.glb` file in `assets/models/`, for example `assets/models/fox.glb`.
2. Add an entry to `assets/models/pets.config.json`:

```json
{
  "customPets": [
    {
      "id": "fox",
      "label": "Fox",
      "glb": "fox.glb",
      "scale": 1.0,
      "yOffset": 0
    }
  ]
}
```

3. Restart PixelPaw (or switch to it in the command box with `pet fox` or in Settings).

### Animation Clip Mapping (Optional)
If your `.glb` includes embedded animations, PixelPaw automatically looks for clip names containing:
- `idle` (default loop)
- `walk` / `run` / `hop`
- `happy` / `jump`
- `sleep`
- `alert`
