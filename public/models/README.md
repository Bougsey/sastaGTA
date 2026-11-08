# Drop-in character model

Put a rigged, animated character here as **`character.glb`** and set `"character": true` in
`manifest.json` (next to this file). The game picks it up on the next load and uses it for the player
and the pedestrians. The procedural humans remain the fallback.

## What the file needs
- glTF binary (`.glb`) containing a skinned mesh and its skeleton.
- Animation clips named so they match these patterns (case-insensitive):
  | Purpose | Name contains |
  |---|---|
  | idle  | `idle`, `stand`, `breath` |
  | walk  | `walk` |
  | run   | `run`, `jog`, `sprint` |
  | aim   | `aim`, `pistol`, `rifle`, `shoot`, `gun` |
  | death | `death`, `dying`, `die`, `dead` |

  Missing clips fall back to the closest available one.
- A right-hand bone named like `RightHand` / `mixamorigRightHand` / `hand_r`. The gun attaches to it.
- Any real-world scale. The model is normalized to 1.78 m tall automatically.

## Free sources (no payment needed)
- **Mixamo** (mixamo.com): free with an Adobe account. Pick a character, then download it plus
  the *Idle*, *Walking*, *Running*, *Pistol Idle* and *Dying* animations as FBX ("with skin" for the
  first one, "without skin" for the rest). Combine and export to `.glb` with Blender (free):
  File ▸ Import ▸ FBX for each, rename the actions, then File ▸ Export ▸ glTF 2.0 (.glb).
- **MakeHuman** (makehumancommunity.org): free, open-source and the most realistic option. Its output is CC0.
  Export a model, auto-rig and animate it on Mixamo, then convert as above.
- **Quaternius** (quaternius.com) and **Kenney** (kenney.nl): CC0 animated character packs that already
  ship as glTF. They're stylized rather than photo-real, but they work straight away.
- **Sketchfab** (sketchfab.com): filter by *Downloadable* plus a free license (CC0 / CC-BY), then search
  "rigged human animated". Download the glTF/glb version. CC-BY requires crediting the author.

Always check the license on the page you download from.
