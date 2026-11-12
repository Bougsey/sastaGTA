# Asset licences

Every 3D asset in the game, with its licence checked at the source. Only CC0 or project-owned assets are used so far. Nothing here needs attribution, but credit is given anyway.

| Asset | File in the game | Creator | Source | Licence | Commercial use | Modification | Attribution needed | Format | Triangles |
|---|---|---|---|---|---|---|---|---|---|
| Man (body, rig) | `public/models/characters/man.glb` | Quaternius | https://quaternius.itch.io/universal-base-characters (free Standard pack) | CC0 1.0 | Yes | Yes | No | GLB, rigged, 12 clips | about 6,500 |
| Woman (body, rig) | `public/models/characters/woman.glb` | Quaternius | same pack | CC0 1.0 | Yes | Yes | No | GLB, rigged | about 7,500 |
| Hair (short parted, long), eyebrows, eyes | inside the two files above | Quaternius | same pack | CC0 1.0 | Yes | Yes | No | GLB | included above |
| Animations: Idle, Walk, Run, Aim, Death, Sprint, Punch, Talk, Dance, Sit, Swim, Drive | inside `man.glb`, shared by all characters | Quaternius | https://quaternius.itch.io/universal-animation-library (free Standard pack) | CC0 1.0 | Yes | Yes | No | glTF animation | n/a |
| Auto-rickshaw | `public/assets3d/vehicles/auto.glb` | Sasta City project (built in Blender) | `assets-src/auto.blend` | Project-owned | Yes | Yes | No | GLB | 4,436 |
| Cow | `public/assets3d/animals/cow.glb` | Sasta City project (built in Blender) | `assets-src/cow.blend` | Project-owned | Yes | Yes | No | GLB, vertex colours | about 3,700 |
| Suburban houses (10 types) | `public/assets3d/buildings/american/suburban/*.glb` | Kenney | https://kenney.nl/assets/city-kit-suburban | CC0 1.0 | Yes | Yes | No | GLB + one colour-map texture | about 1,200 each |

## Asset library (collected, licence-checked, not all in the game yet)
463 CC0 models from Kenney are filed in `assets-library/kenney/` with each kit's `License.txt`. The full list, with source and licence per file, is `assets-library/asset-manifest.json`.

| Kit | Models | What is in it | Source |
|---|---|---|---|
| car-kit | 50 | Sedan, SUV, taxi, police car, ambulance, fire truck, delivery van, garbage truck, pickup truck, tractor, race cars, wheels and debris parts | https://kenney.nl/assets/car-kit |
| city-kit-commercial | 41 | Shops, offices, 5 skyscrapers, awnings, parasols, low-detail versions for distance | https://kenney.nl/assets/city-kit-commercial |
| city-kit-suburban | 40 | 21 houses, fences, driveways, paths, planters, trees | https://kenney.nl/assets/city-kit-suburban |
| city-kit-industrial | 37 | Factories, warehouses, chimneys, tanks, shipping containers, water tower, solar panels | https://kenney.nl/assets/city-kit-industrial |
| city-kit-roads | 95 | Road pieces, bridges, street lights, electricity poles and wires, construction barriers, dumpster, signs | https://kenney.nl/assets/city-kit-roads |
| food-kit | 200 | Food and drink items, plates, crates, barrels (for stalls, shops, restaurants) | https://kenney.nl/assets/food-kit |

How each licence was checked
- Kenney kits: each asset page states CC0, and the `License.txt` inside each zip confirms it (Creative Commons Zero). Checked 12 Nov 2026.
- Quaternius packs: the itch.io store page lists "Asset license: Creative Commons Zero v1.0 Universal", and the `License` text file inside each downloaded zip says the same. Checked 11-12 Nov 2026.
- Clothes on the two characters were made in Blender for this project (the base bodies come in underwear): shirt, trousers, shoes and a longer kurta-style top are material zones on the original mesh.

Rules for adding assets
- CC0 first, then CC BY (record the credit here). Never NC, ND or unclear licences. Never anything ripped from another game.
- Editing a copyrighted model does not make it free. Check the licence of each asset, not of the site.
- Paid assets are listed with their price for the owner to decide; they are never bought automatically.
