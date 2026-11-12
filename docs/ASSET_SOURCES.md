# Asset sources and status

## In the game now
| Asset | Status |
|---|---|
| Man, woman (rigged, animated) | Live. Used for the player and pedestrians on High quality only. Medium and Low keep the light instanced people. |
| Auto-rickshaw | Live in the Indian cities. |
| Cow | Live in the Indian cities. |
| Suburban houses (Kenney, 10 types) | In the US city's suburbs on Medium and High quality. |
| 463 Kenney models | Collected in `assets-library/`, ready to use; only the houses are in the game so far. |

## Sources checked
| Source | Licence | What it is good for | Access | Used yet |
|---|---|---|---|---|
| Quaternius (quaternius.com, itch.io) | CC0 | Rigged humans, animations, low-poly cars, buildings, nature | Free download through itch.io, no account | Yes (humans, animations) |
| Poly Haven | CC0 | Realistic props (trash bags, bins, barrels, crates, electricity poles), textures, skies | Free, built into the Blender add-on | Not yet |
| Kenney | CC0 | Low-poly city, car and prop kits | Free direct download | Yes (6 kits collected, houses in game) |
| ambientCG | CC0 | Road, wall, concrete, metal textures | Free | Not yet |
| Poly Pizza | CC0 / CC BY per model | Low-poly models | Needs an API key (owner must create it) | No |
| Sketchfab | Varies per model | Specific models such as Indian vehicles | Needs the owner's login and API key; each licence must be checked | No |
| Mixamo | Adobe terms, free | Character animations | Needs an Adobe login | No |
| MakeHuman / MPFB | CC0 output | Custom human bodies | Free Blender extension | Not yet |
| Fab, CGTrader | Varies, many paid | Production-quality models | Needs an account | No |
| Hunyuan3D, Meshy, Tripo, Hyper3D | Paid or needs a strong PC | AI-generated models | Not usable for free on this PC | No |

## Gaps (no suitable free asset found, build in Blender)
Indian vehicles (scooter, city buses, hatchback, police jeep), Indian buildings (chawl, shopfront rows, slum shacks, temple, mosque), street stalls (chai, pani puri, coconut, momo), Indian clothing as separate garments (saree, turban, burqa) for the new human models.

## Download folders
Original downloads are kept outside git in `assets-src/_downloads/` (large). Blender working files are in `assets-src/`. Game-ready files are in `public/models/characters/` and `public/assets3d/`.
