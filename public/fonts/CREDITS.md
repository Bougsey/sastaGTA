# Font credits

Used to draw shop and street signs in the Indian cities (canvas textures, see
`src/world/signs/SignAtlas.ts`). Loaded with the FontFace API only when an Indian city loads.

| File | Font | Licence | Source |
|---|---|---|---|
| `NotoSansDevanagari-Bold.woff2` | Noto Sans Devanagari, Bold (700), Devanagari subset | SIL Open Font License 1.1 (`OFL-NotoSansDevanagari.txt`) | Google Fonts (fonts.gstatic.com), Copyright 2022 The Noto Project Authors |
| `NotoSansKannada-Bold.woff2` | Noto Sans Kannada, Bold (700), Kannada subset | SIL Open Font License 1.1 (`OFL-NotoSansKannada.txt`) | Google Fonts (fonts.gstatic.com), Copyright 2022 The Noto Project Authors |

The files are the unmodified Google Fonts unicode-range subsets. Neither font declares a
Reserved Font Name; in code they are registered under our own family names (`SastaDeva`,
`SastaKannada`). Latin text on the boards uses the system sans-serif.
