# Elysium Realms - Credits & Attribution

- **Game design, rules engine, computer players, code**: ForgeFlow Games (built with Claude). The rules are an original
  tile-laying design (roads, cities, temples, fields, Realm Affinity, Wanderers, Guardian ranks). No third-party rule text or art.
- **Tile art, element glyphs, pieces, the realm (sky, meadow, hills, trees, motes)**: drawn and modelled in code at run time
  (canvas painting plus three.js primitives). No image or 3D model files are shipped for them.
- **Sound effects**: synthesised at run time with the Web Audio API (`elysium_sfx.js`). No sample files.
- **Music and menu music, UI click sounds** (`assets/audio/*.ogg`): the same tracks that ship with the other ForgeFlow Games
  board games (created for ForgeFlow Games); reused with the project's permission.
- **three.js** (r172) - MIT licence, (c) three.js authors, loaded from the jsDelivr CDN.
- **Online play** relays moves through Supabase Realtime (free-tier broadcast); no game data is stored.
- **Menu and how-to artwork, icons, table surfaces and props**: drawn in code (inline SVG, canvas textures, three.js primitives); no external files.
- No paid or licence-restricted assets are used.
