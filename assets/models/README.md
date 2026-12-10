# PixelPaw 3D Models (`assets/models/`)

PixelPaw loads rigged `.glb` models using Three.js `GLTFLoader` and drives their skeletal animations via `AnimationMixer`, mapped by `assets/models/pets.json`.

Included CC0 models:
- `cat.glb` — Rigged & skinned cat with 15 animation clips (`idle`, `walk`, `run`, `sit`, `lie`, `sleep`, `stretch`, `yawn`, `groom`, `jump`, `happy`, `curious`, `alert`, `eat`, `meow`)
- `dog.glb` — Rigged & skinned dog (`idle`, `walk`, `run`, `sit`, `sleep`, `happy`, `alert`)
- `bird.glb` — Rigged & skinned bird (`idle`, `walk`, `run`, `sleep`, `happy`, `alert`)

## Swapping or Adding Your Own `.glb` Cat / Pet

1. Place your rigged `.glb` file in `assets/models/`, e.g. `my-cat.glb`.
2. Add or edit an entry in `assets/models/pets.json`:

```json
{
  "id": "siamese",
  "label": "Siamese Cat",
  "glb": "my-cat.glb",
  "scale": 1.0,
  "bones": {
    "head": "Head",
    "neck": "Neck",
    "spine": "Spine",
    "tail": ["Tail1", "Tail2"],
    "sockets": {
      "head": "HeadSocket",
      "face": "FaceSocket",
      "neck": "NeckSocket",
      "back": "BackSocket"
    }
  },
  "animations": {
    "idle": "Idle_Clip",
    "walk": "Walk_Clip",
    "run": "Run_Clip",
    "sleep": "Sleep_Clip"
  }
}
```

3. If your custom `.glb` does not have `HeadSocket` / `NeckSocket` / `BackSocket`, PixelPaw automatically falls back to attaching outfits to the named `head`, `neck`, or `spine` bone!
4. If a `.glb` file is missing or fails to load, PixelPaw gracefully falls back to its built-in procedural 3D pet.
