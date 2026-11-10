# Research: building a Mumbai-like and a Bangalore-like city

Goal: two new procedural "countries" for Sasta City. One is a coastal megacity like Mumbai (dense, rich and poor side by side, Marathi/Hindi signage). The other is an inland tech city like Bangalore (green, lakes, Kannada/English signage). Everything below is meant to be built with the existing pipeline: `CityGen.ts`, instanced buildings and props, canvas textures, and Web Audio synthesis.

Naming rule: invent fictional names and avoid licensed replicas. Examples: "Mumbapuri" or "Bambai Nagar" for the Mumbai-like city and "Bengalooru Hills" or "Namma Nagara" for the Bangalore-like one. Districts get fictional names that sound right, such as "Sagar Drive", "Kolivada", "Chawl Lane", "Tech Village" and "Kere Park". Never use real brand names on shops, buses or vehicles.

---

## 1. What makes each city read instantly

| Cue | Mumbai-like | Bangalore-like |
|---|---|---|
| Geography | Long thin peninsula, sea on the west, creeks and mangroves, flat | Inland plateau at about 900 m, gentle hills, many lakes ("kere") |
| Skyline | Very tall glass towers next to low tin-roof slums; old Gothic and Art-Deco seafront | Mid-rise glass tech parks, low 2 to 4 storey houses with flat roofs, few super-tall towers |
| Signature drive | Seafront promenade curve at night (a "Queen's Necklace" of streetlights), cable-stayed sea bridge | Tree tunnels (rain trees, gulmohar with red flowers), flyover-heavy ring road, gridlocked junctions |
| Rail | Suburban local trains on ground-level corridors, crowds at doors, footbridges over tracks | Elevated metro viaducts on concrete pillars down the middle of main roads |
| Climate | Hot and humid; monsoon from June to September with heavy rain, waterlogging and potholes | Mild ("pleasant") weather, frequent cloud, short afternoon showers, cool evenings |
| Colours | Black-and-yellow taxis and autos, red buses, blue tarpaulin on slum roofs, sea haze | Green-and-yellow autos, blue-and-white buses, lots of green canopy, red laterite soil |

Sources: [Marine Drive](https://en.wikipedia.org/wiki/Marine_Drive,_Mumbai), [Bandra–Worli Sea Link](https://en.wikipedia.org/wiki/Bandra%E2%80%93Worli_Sea_Link), [Mumbai Suburban Railway](https://en.wikipedia.org/wiki/Mumbai_Suburban_Railway), [Namma Metro](https://en.wikipedia.org/wiki/Namma_Metro), [Lakes in Bangalore](https://en.wikipedia.org/wiki/Lakes_in_Bangalore), [Transport in Bengaluru](https://www.wikiwand.com/en/articles/Transport_in_Bengaluru).

---

## 2. Urban layout and density (procedural recipes)

### 2.1 Street hierarchy (both cities)
India's road hierarchy is much less regular than the US grid we have now. For `CityGen`:

- **Arterials**: 4 to 6 lanes with a median, often with a **flyover** (an elevated 2 to 4 lane deck on pillars) over the main junction. The service road under the flyover carries hawkers, parked autos and U-turns.
- **Main streets**: 2 to 4 lanes and no lane markings, or worn ones. Footpaths are 1.5 to 3 m wide, raised 25 to 30 cm, and constantly obstructed by stalls, parked bikes, transformer boxes and trees.
- **Gallis (lanes)**: 3 to 6 m wide, with buildings right up to the edge, overhead wires and water tanks on roofs. Only bikes, autos and handcarts can get through.
- **Junctions**: break the 4-way grid. Use 5 and 6-way junctions, offset T-junctions, and roundabouts ("circles") with a statue or fountain in the middle. Many junctions have a small temple or shrine on a traffic island.

Recipe: start from the existing grid, then jitter node positions by about 15% of block size, delete about 10% of edges, and insert diagonal roads. That produces wedge blocks and multi-way junctions. Keep the arterial grid clean so traffic AI still works. The chaos belongs to secondary streets, which can be "AI-lite": peds and bikes only.

### 2.2 Mumbai-like districts
1. **Seafront promenade ("Sagar Drive")**: a C-shaped curved 6-lane road with a wide pedestrian promenade and **tetrapod breakwaters** along the sea edge. Tetrapods are a cheap instanced mesh: 4 cones from a centre. Opposite the sea is a row of uniform 5 to 7 storey Art-Deco blocks in cream or pastel with rounded corners and horizontal "eyebrow" ledges. At night, sodium-orange lamps every 30 m give the "necklace" look. This is the money shot.
2. **Rich high-rise district**: 30 to 60 storey glass and concrete towers with podium car parks, on wider roads with security cabins at gates. Reuse the existing tall building generator with a teal or blue glass palette.
3. **Old town / fort area**: Gothic-revival civic buildings (stone colour, pointed arches, a central dome or clock tower; one big landmark station building), arcaded footpaths, and banyan trees.
4. **Chawls**: 3 to 5 storey long rectangular blocks around a courtyard with a **continuous open balcony corridor** on every floor, laundry lines, and a shared stair at one end. These make a good modular instanced piece, a repeating 3 m bay of balcony, door and window.
5. **Slum / informal settlement**: very dense 1 to 3 storey boxes of 3 to 4 m, with random height steps, **blue tarpaulin and corrugated metal roofs**, satellite dishes, and narrow alleys of 1 to 2 m that only peds can enter. Build it as one merged geometry per chunk with a vertex-colour palette, not separate meshes. Place these settlements next to rail lines and creeks, which is the realistic adjacency.
6. **Local train corridor**: 4 to 6 parallel ground-level tracks through the city, a **station every 1.5 to 2 km** with long platforms (about 270 m for 12-car trains, scaled down in-game) and covered roofs. **Foot over-bridges** cross the tracks, and level crossings are rare. Trains run every few minutes with people hanging out of open doors. Gameplay: ride the train between districts, or race a train.
7. **Sea bridge**: a long cable-stayed bridge with twin pylons across a bay. It links the rich district to the suburbs and doubles as a skill-jump and race location.
8. **Port / fishing village ("Kolivada")**: colourful wooden fishing boats, nets, drying racks, and the ferry terminal for the waterway link between countries.

### 2.3 Bangalore-like districts
1. **Tech park**: campus blocks of 6 to 15 storeys with green glass and white aluminium cladding, a security gate, boom barriers, landscaped lawns and big parking lots. Buses and cabs queue at shift change (9:00 and 18:00).
2. **Old market (pete)**: very dense, narrow streets of 2 to 3 storey shops with shutters and wall-to-wall signboards, and flower and vegetable markets.
3. **Residential layouts**: a regular grid ("Main / Cross" numbering such as "4th Cross, 2nd Main" makes good street names) with 2 to 4 storey independent houses, flat roofs, black water tanks, a compound wall and gate, and a coconut or rain tree out front.
4. **Lakes ("kere")**: irregular polygons of water with a walking path, a bund (embankment) road on one side, and reeds. One lake can get **floating white foam** as an easter egg, since polluted urban lakes famously foam. Use a particle billboard.
5. **Metro**: an elevated viaduct down the median of an arterial, 10 to 13 m up, with pillars every 25 to 30 m. Stations bridge the road every 1 to 1.5 km. Two lines in purple and green. Instance the pillars.
6. **Ring road and flyovers**: the "jam" district, with a big multi-level junction where traffic AI is deliberately dense. A signature "worst junction" makes a good mission location.
7. **Palace and gardens**: a large botanical garden park with a glasshouse, and a granite government building with a big dome.

### 2.4 Trees and green (Bangalore especially)
- Use an instanced tree with a wide flat umbrella canopy (rain tree), plus a variant with red-orange flowers (gulmohar) and a coconut palm. Alternate them along avenues every 8 to 10 m so the canopy closes over the road.
- Coconut palms dominate in the coastal Mumbai-like city.

---

## 3. Vehicles to model (generic, original designs)

All of these are original low-poly designs. Do not replicate any manufacturer's shape or badges.

| Vehicle | Shape notes | Livery | Handling (relative to our sedan) |
|---|---|---|---|
| **Autorickshaw** (3-wheeler) | One front wheel, two rear; open sides; canvas-style canopy with a curved roof; handlebar steering; bench seat for 3 | Mumbai-like: black body with yellow upper/canopy (same black-and-yellow scheme as taxis). Bangalore-like: green body with yellow upper and black canopy (the CNG livery). | Top speed about 50 to 60 km/h, slow acceleration, very tight turn radius, tips on hard turns at speed (gameplay!) |
| **Black-and-yellow taxi** | Small boxy 1960s-style 4-door sedan with a roof sign | Lower half black, upper half yellow | Soft suspension, low top speed |
| **City bus** | Single-decker plus a **double-decker** variant (Mumbai-like) | Mumbai-like: red. Bangalore-like: blue and white (ordinary), darker blue (AC) | Heavy, slow steering, big body roll |
| **Scooter / commuter motorbike** | Step-through scooter and a 100 to 150 cc commuter bike, often carrying 2 to 4 people or a gas cylinder | Random solid colours | Reuse the bike physics with lower power |
| **Hatchback** | Small tall-boy 5-door hatch, the most common car | White, silver, red, grey | Light, nimble |
| **Compact SUV / MPV** | Boxy, high roof, roof rails | White, black | Taller centre of mass |
| **Truck with painted art** | Long-nose or flat-nose truck with a tall decorated wooden cargo body, a cab "crown" and a bumper skirt | Hand-painted rear: "HORN OK PLEASE", "USE DIPPER AT NIGHT", flowers, eyes, a lotus; tassels and a black "evil-eye" charm hanging behind | Heavy, slow |
| **Tempo / small pickup** | 3-wheel or 4-wheel mini goods carrier | Blue, yellow | |
| **Handcart (thela)** | 2 bicycle wheels and a wooden flatbed, pushed by a ped | Fruit, veg, or a chai kettle on top | Prop that peds push; ragdolls when hit |
| **Bicycle with dabba crates** | Tiffin-delivery bicycle | | Mission vehicle |
| **Fishing boat / ferry** | Wooden hull with flags; ferry with a passenger deck | Bright blue, red, yellow, many flags | Reuse the boat config |

Animals as traffic obstacles: **cows** lying in the road (immovable, honk to make them move slowly) and **stray dogs** (fast; they chase bikes). These make cheap instanced animated meshes.

Mumbai-like note: in the real city, autos are not allowed in the southern island city, only in the suburbs, while taxis run everywhere. Copying that rule makes districts feel different: the rich seafront has taxis, and the suburbs have autos.

Sources: [Taxis of India](https://en.wikipedia.org/wiki/Taxis_of_India) (black-and-yellow livery, bottom half black and upper half yellow; autos banned in the island city), [Kaali-peeli Premier taxis retired 30 Oct 2023](https://www.newsbytesapp.com/news/mumbai/6-decade-long-journey-ends-for-mumbai-s-iconic-kaali-peeli-taxis/story) (so the vintage taxi is now "nostalgic", which makes it a good rare vehicle), [Bengaluru autos changed from black-and-yellow to green-and-yellow when they moved to CNG/LPG](https://www.deccanherald.com/india/karnataka/bengaluru/autos-off-roads-today-2566723), [BMTC blue/white colour code](https://www.drivespark.com/four-wheelers/2019/bmtc-buses-colour-code-blue-white-bangalore-027296.html), [Mumbai e-autos to be blue and white](https://www.latestly.com/india/news/mumbai-e-auto-rickshaws-to-be-blue-and-white-in-colour-with-green-number-plates-1235884.html/amp) (an optional "new" variant), [Horn OK Please](https://en.wikipedia.org/wiki/Horn_OK_Please), [Truck art in South Asia](https://en.wikipedia.org/wiki/Truck_art_in_South_Asia), [Mumbai dabbawalas](https://en.wikipedia.org/wiki/Dabbawala).

---

## 4. People and behaviour (AI tweaks)

Traffic AI parameters per country, as a `CountryTrafficProfile` passed to `ai/Traffic.ts`:

| Parameter | US-like (now) | Indian cities |
|---|---|---|
| Lane discipline | Strict | Lateral offset noise of ±0.8 m; vehicles drift between lanes. Bikes **filter between cars** and stop ahead of the stop line. |
| Honking | Rare, only when blocked | Constant: honk when overtaking, at junctions, and when anything is ahead within 15 m. Roughly 1 honk/s per 10 cars nearby. Pitch varies by vehicle class. |
| Gap acceptance | 2.5 s | 0.8 to 1.2 s; vehicles nose into gaps |
| Red-light compliance | ~100% | ~85% at night, ~95% by day. Bikes creep forward. |
| Wrong-way driving | Never | 1 to 3% of bikes on short stretches near U-turns |
| Pedestrians | At crossings | Cross **anywhere**, mid-block. They walk on the road when footpaths are blocked. Vehicles slow but don't fully stop. |
| Density | Medium | High in markets and junctions. Spawn gridlock "jam zones" at peak hours (9 to 10 and 18 to 20 in-game). |
| Vehicle mix | Cars | About 45% two-wheelers, 15% autos, 25% cars, 5% buses, 5% trucks and tempos, 5% handcarts and cycles. Cows and dogs as random obstacles. |

Street life props, all instanced:
- **Chai stall**: a cart with a kettle and steam particles, 3 to 4 standing peds holding cups.
- **Vada-pav / chaat cart**, **fruit cart**, **flower seller** (marigold garlands), **shoe-shine** spot on the footpath, **newspaper and magazine stall**, **paan shop** (a tiny wooden kiosk with hanging packets), **phone-recharge shop** (a small shutter shop with a bright vinyl board).
- **Hawker rows** on footpaths: a tarp canopy on bamboo poles, 2 m deep, which pushes peds onto the road.
- Overhead **cable bundles** between poles, water tanks on roofs, and AC units on facades.
- **Festival dressing** (seasonal toggle):
  - Mumbai-like: **Ganesh Chaturthi pandals**, temporary bamboo-and-fabric pavilions with lights, an idol stage and loudspeakers. A procession event pushes a crowd and a decorated truck to the sea for immersion. Use orange and red fabric with marigold strings.
  - Bangalore-like: a Kannada festival flag in yellow and red stripes on poles in November, and **Dasara** lighting on the palace landmark (thousands of bulbs).
  - Both: **Diwali** with clay lamps, string lights on every balcony, and fireworks particles at night.
- **Monsoon** (Mumbai-like weather state):
  - Heavy rain plus **waterlogging zones** in dips and subways: water planes rise to 0.3 to 0.6 m. Cars slow down and stall if the water is deeper than 0.5 m, and bikes push through.
  - **Potholes** are decals plus small negative bumps in a heightfield, or invisible small colliders. They add suspension jolts and bike wobble.
  - Umbrellas on peds, and plastic sheets over hawker stalls.

Sources: [Ganesh Chaturthi](https://en.wikipedia.org/wiki/Ganesh_Chaturthi), [Mysore Dasara](https://en.wikipedia.org/wiki/Mysore_Dasara), [Climate of Mumbai](https://en.wikipedia.org/wiki/Climate_of_Mumbai), [Vada pav](https://en.wikipedia.org/wiki/Vada_pav), [Darshini (Bangalore self-service eateries)](https://en.wikipedia.org/wiki/Darshini).

---

## 5. Signage

### 5.1 Scripts
- **Devanagari**, used for Marathi (the Mumbai-like city's official language) and Hindi. It is an abugida, and letters hang from a **top line (shirorekha)**. Shop boards are usually Marathi or Hindi on top with English below.
- **Kannada script**, used in the Bangalore-like city. Its letters are rounded, with no top line. Karnataka requires Kannada to be prominent, so put **Kannada on top or larger, with English below**.
- Both scripts need **OpenType shaping** (conjuncts, vowel signs that reorder). Never place glyphs one by one. Let the browser's text engine shape them through Canvas 2D `fillText` with a loaded webfont, and the conjuncts come out right.

Sources: [Devanagari](https://en.wikipedia.org/wiki/Devanagari), [Kannada script](https://en.wikipedia.org/wiki/Kannada_script).

### 5.2 Sign strings (Devanagari)
The **Lang** column says which language the string is in. **M** = Marathi, **H** = Hindi, **M/H** = the same in both. English transliteration is given so the English line can be printed below.

| # | Text | Lang | Translit. | Meaning / use |
|---|---|---|---|---|
| 1 | चहा | M | chaha | Tea (Marathi) |
| 2 | चाय | H | chai | Tea (Hindi) |
| 3 | दवाखाना | M/H | davakhana | Clinic |
| 4 | रुग्णालय | M | rugnalay | Hospital |
| 5 | किराणा दुकान | M | kirana dukan | Grocery store |
| 6 | वडा पाव | M/H | vada pav | Snack cart |
| 7 | पाणीपुरी | M | panipuri | Street snack |
| 8 | हॉटेल | M | hotel | Restaurant/eatery (in India "hotel" often means a cheap restaurant) |
| 9 | मिठाई | M/H | mithai | Sweet shop |
| 10 | औषधालय | M/H | aushadhalay | Pharmacy (formal) |
| 11 | केशकर्तनालय | M | keshkartanalay | Barber / hair salon (formal Marathi) |
| 12 | बँक | M | bank | Bank (Marathi spelling; Hindi is बैंक) |
| 13 | पोलीस ठाणे | M | police thane | Police station |
| 14 | रेल्वे स्थानक | M | railve sthanak | Railway station |
| 15 | बस थांबा | M | bas thamba | Bus stop |
| 16 | शाळा | M | shala | School |
| 17 | येथे वाहन लावू नये | M | yethe vahan lavu naye | No parking here |
| 18 | हळू चला | M | halu chala | Go slow |
| 19 | धीरे चलें | H | dheere chalen | Drive slowly |
| 20 | सावधान | M/H | savdhan | Caution |
| 21 | प्रवेश | M/H | pravesh | Entry |
| 22 | स्वागत आहे | M | swagat aahe | Welcome |
| 23 | पेट्रोल पंप | M/H | petrol pump | Fuel station |
| 24 | गणपती बाप्पा मोरया | M | Ganpati Bappa Morya | Festival banner chant |
| 25 | बुरी नज़र वाले तेरा मुँह काला | H | buri nazar wale tera munh kala | Classic truck-back slogan ("evil eye, your face be blackened") |

Truck backs also carry English: "HORN OK PLEASE", "USE DIPPER AT NIGHT", "BLOW HORN", "WAIT FOR SIDE".

### 5.3 Sign strings (Kannada)

| # | Kannada | Translit. | Meaning / use |
|---|---|---|---|
| 1 | ಹೋಟೆಲ್ | hotel | Eatery |
| 2 | ದರ್ಶಿನಿ | darshini | Self-service tiffin eatery (very Bangalore) |
| 3 | ಫಿಲ್ಟರ್ ಕಾಫಿ | filter kaafi | Filter coffee |
| 4 | ತಿಂಡಿ | tindi | Snacks/tiffin |
| 5 | ಊಟ ಸಿದ್ಧ | oota siddha | "Meals ready" board |
| 6 | ದೋಸೆ | dose | Dosa |
| 7 | ಇಡ್ಲಿ | idli | Idli |
| 8 | ಬೇಕರಿ | bekari | Bakery |
| 9 | ದಿನಸಿ ಅಂಗಡಿ | dinasi angadi | Grocery shop |
| 10 | ತರಕಾರಿ | tarakari | Vegetables |
| 11 | ಹಣ್ಣು | hannu | Fruit |
| 12 | ಹೂವಿನ ಅಂಗಡಿ | hoovina angadi | Flower shop |
| 13 | ಔಷಧಿ ಅಂಗಡಿ | aushadhi angadi | Medical/pharmacy shop |
| 14 | ಆಸ್ಪತ್ರೆ | aaspatre | Hospital |
| 15 | ಬ್ಯಾಂಕ್ | byank | Bank |
| 16 | ಪೊಲೀಸ್ ಠಾಣೆ | police thaane | Police station |
| 17 | ಬಸ್ ನಿಲ್ದಾಣ | bus nildaana | Bus stand |
| 18 | ಮೆಟ್ರೋ ನಿಲ್ದಾಣ | metro nildaana | Metro station |
| 19 | ರೈಲು ನಿಲ್ದಾಣ | railu nildaana | Railway station |
| 20 | ಶಾಲೆ | shaale | School |
| 21 | ಸ್ವಾಗತ | swaagata | Welcome |
| 22 | ಎಚ್ಚರಿಕೆ | eccharike | Caution |
| 23 | ನಿಧಾನವಾಗಿ ಚಲಿಸಿ | nidhaanavaagi chalisi | Drive slowly |
| 24 | ಪ್ರವೇಶ / ನಿರ್ಗಮನ | pravesha / nirgamana | Entry / Exit |
| 25 | ವಾಹನ ನಿಲುಗಡೆ ನಿಷೇಧಿಸಲಾಗಿದೆ | vaahana nilugade nishedhisalaagide | No parking |
| 26 | ಪೆಟ್ರೋಲ್ ಬಂಕ್ | petrol bunk | Fuel station (local usage) |

Spelling was checked against standard usage, but have a native Marathi or Hindi speaker and a native Kannada speaker proof-read the final strings before release. That is cheap insurance, because mis-shaped Indic text is very visible to players from those regions. Keep all strings in `src/world/signs/strings.ts` as data, so fixes need no code change.

Fictional shop names to mix in (no real brands): "Shri Ganesh Kirana Stores", "Laxmi Sweets", "Sagar Hotel", "Annapoorna Darshini", "Namma Bekari", "Maruti Cycle Mart". Common devotional and first names on shop boards make them feel real.

### 5.4 Free fonts (all on Google Fonts and verified under SIL OFL 1.1 in the `google/fonts` repo `ofl/` tree)

| Font | Script | Style / use |
|---|---|---|
| **Noto Sans Devanagari** | Devanagari | Clean official and government signs, station boards |
| **Mukta** | Devanagari + Latin | Modern shop boards, good bold weights |
| **Baloo 2** | Devanagari + Latin | Round, friendly, chunky hand-painted look (chai stalls, autos) |
| **Yatra One** | Devanagari | Display face for truck art and festival banners |
| **Kalam** | Devanagari + Latin | Handwritten (chalkboard menus, wall graffiti) |
| **Tiro Devanagari Marathi** | Devanagari | Serif with Marathi-specific letter forms (heritage buildings) |
| **Noto Sans Kannada** | Kannada | Official and metro signs |
| **Baloo Tamma 2** | Kannada + Latin | Round, hand-painted shop boards |
| **Anek Kannada** / **Anek Devanagari** | Each script | Variable-width; condensed widths fit long shop names |
| **Hind Mysuru** | Kannada + Latin | Neutral text sans |
| **Hubballi** | Kannada | Informal and display |

OFL 1.1 allows bundling and embedding in a game, including commercial use. The conditions: keep the licence text with the font, don't sell the font on its own, and if a font's `OFL.txt` declares a **Reserved Font Name**, don't ship a modified version (subsets count as modifications) under that name. Check the first lines of each `OFL.txt`. If a font declares an RFN, give the subset a new internal family name such as `SastaDeva`; the CSS/FontFace name is ours anyway. Store the woff2 files and their `OFL.txt` under `public/fonts/` and list them in `public/textures/CREDITS.md` (or add a `public/fonts/CREDITS.md`).

Sources: [Google Fonts catalogue metadata](https://fonts.google.com/metadata/fonts) (the family list above was filtered by `devanagari`/`kannada` subsets), [google/fonts OFL tree](https://github.com/google/fonts/tree/main/ofl), [SIL OFL FAQ](https://openfontlicense.org/ofl-faq/), [Noto Sans Kannada on Fontsource](https://fontsource.org/fonts/noto-sans-kannada/about).

### 5.5 Rendering signs to textures (implementation notes)
1. **Self-host and subset**: run `pyftsubset Font.ttf --text-file=strings.txt --layout-features='*' --flavor=woff2`. You must keep `--layout-features='*'`, or conjunct shaping breaks. Expect 15 to 40 KB per subset font. This keeps the "only textures are downloaded" rule honest. Note that subsetting with `--text-file` keeps only glyphs reachable from those strings, so re-run it whenever strings change. Make that an `npm run fonts` script.
2. Load with `new FontFace(name, 'url(/fonts/x.woff2)')`, then `await face.load()` and `document.fonts.add(face)`. Only after that, draw to an `OffscreenCanvas` or `<canvas>`. Drawing before the font loads silently falls back to a system font (tofu boxes or wrong shaping).
3. Build **one sign atlas per country** (for example 2048×2048), with all board textures packed when the district builds (`City.buildDistrict`). Then use one `InstancedMesh` of quads with a per-instance UV-offset attribute. The result is one draw call for all shop boards in a chunk.
4. Board styles as parameter sets: background colour, border, font, optional painted-on "ghost" of an older sign, and a grime overlay of multiplied noise. Hand-painted boards get a slight per-letter rotation jitter: draw word by word, never per glyph, so shaping holds.
5. Night: emissive boards (backlit flex) for richer shops, and a strip of small LED bulbs around chai stalls. Use bloom (the existing pipeline).
6. Add a unit test that every string renders a non-zero `measureText` width with the expected font. Run it in a browser test or a jsdom-free check of `strings.ts` (NFC normalisation, no stray Latin).

---

## 6. Colour and material palettes

Hex values to start from (tweak in a debug panel):

**Mumbai-like**
- Art-Deco seafront: cream `#EDE3C8`, pastel pink `#E8B9A8`, mint `#BFD8C2`, with stained, weathered trim `#8C7B65`
- Gothic civic stone: `#B9A27E`, roof red `#8E3B2E`, dome green-copper `#6F9C8A`
- Slum roofs: tarp blue `#2F6DB5`, rust `#8A4B2A`, galvanised grey `#9EA3A6`; walls in brick `#9C5A3C` and unpainted cement `#A9A49A`
- Chawls: faded yellow `#D8C58A` and faded blue `#9DB4C8` with black monsoon streaks (vertical dark gradient decals below every ledge, which is cheap and very effective)
- Taxi and auto: black `#111111` and yellow `#F2C200`; bus red `#C1272D`
- Sea at dusk: haze `#C9B79C`, water `#4E6E73`

**Bangalore-like**
- Canopy greens `#3E6B2F` and `#5C8A3A`, gulmohar flowers `#E2492B`
- Tech park glass `#3D6C6A` and white cladding `#E6E8E6`
- Granite government buildings `#8C8580`, laterite soil `#9E4B2C`
- Auto green `#1E7B3A`, yellow `#F2C200`, black canopy; bus blue `#2A6FB0` and white
- Metro lines: purple `#7B3F98` and green `#2E9A47`
- Festival flags: yellow `#FFD200` and red `#D2232A`

**Both**: marigold `#F59E0B`, saffron `#FF9933`, and chai-stall steel. Add dust in the atmosphere: lower fog density in Bangalore and higher humidity haze in Mumbai, by pushing the existing environment fog colour toward warm grey.

---

## 7. Sounds to synthesize (Web Audio, `src/audio/`)

| Sound | Synthesis recipe |
|---|---|
| **Car and bike horns** | 2 detuned square or saw oscillators (car about 400 + 500 Hz; bike about 2 to 3 kHz beep through a band-pass), 60 to 300 ms bursts, frequently doubled ("peep-peep"). Trucks use a **multi-tone musical horn**: a 3 to 4 note sequence of square waves, a well-known Indian truck feature. |
| **Autorickshaw engine** | Two-stroke putter: a pulse train at 25 to 45 Hz with harsh harmonics through a band-pass at about 300 Hz, plus random amplitude jitter. Its idle is a distinctive "tuk-tuk". |
| **Scooter** | Higher-pitched buzzing saw at 80 to 150 Hz, low-pass filtered |
| **Temple bell** | Additive inharmonic partials (ratios 1, 2.0, 2.76, 5.4, 8.9), each with exponential decay over 2 to 4 s and a sharp strike transient. Ring every few seconds near shrines. |
| **Conch (festival)** | A sawtooth at about 350 Hz with slow vibrato, swelling up and down |
| **Train** | Rail clatter as filtered noise bursts at a speed-dependent rhythm (da-dum da-dum), a two-tone electric horn, and the **station announcement chime**: a 3-note rising "ding-dong-ding" of sine plus a soft attack, followed by a babble of formant-filtered noise for "speech" so no voice files are needed |
| **Pressure cooker whistle** (residential easter egg) | A band-passed noise burst rising in pitch |
| **Crowd and market** | Layered pink noise through speech-band formants (300 Hz to 3 kHz), randomly modulated, plus occasional vendor-call "shouts" (short formant sweeps) |
| **Monsoon rain** | Reuse the rain system with heavier, louder density, plus tin-roof drumming: random short high-passed clicks near slum chunks |
| **Festival dhol drum** | Low membrane hit (sine at 80 Hz with a pitch drop) alternating with a high slap (noise plus a 400 Hz sine), in the 8-beat dhol-tasha rhythm |
| **Radio** | Add a "filmi" station to `radioLogic.ts`: harmonium-like reed (a square wave with a low-pass and slow vibrato), tabla-ish percussion (pitched membrane hits), and pentatonic or raga-like scales (Bhairav- or Yaman-flavoured note sets). Add a Carnatic-flavoured station for the Bangalore-like city. |

---

## 8. Suggested build order (small slices)

1. `CountryProfile` data (palette, traffic profile, sign atlas, building generator weights, weather table), with a debug dropdown to switch the current city to a profile. This gives the most look-change per hour.
2. Sign atlas plus fonts and strings, with a unit test on the strings.
3. Autorickshaw (new vehicle config) and the traffic mix and honk profile.
4. Mumbai-like signature district: seafront curve, tetrapods, Art-Deco row, night lamps.
5. Chawl and slum generators.
6. Local train line plus stations (reuse the traffic spline follower).
7. Bangalore-like: tree avenues, lakes, elevated metro, tech park.
8. Festival and monsoon toggles.
