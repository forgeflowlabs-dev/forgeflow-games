# Two Card Poker - Credits & Attribution

- **Game design, rules engine, AI, online protocol, code**: ForgeFlow Games (built with Claude). Original design; no third-party rule text, casino brand, name or art.
- **Textures** (felt weave, leather and wood grain, carpet): generated in code with seeded noise at run time; nothing was downloaded, so no third-party texture licences apply.
- **Cards, felt, chips, table, dealer and opponent characters, UI icons**: drawn in code at run time (canvas textures, inline SVG, three.js primitives). No image or model files are shipped.
- **Sound effects** (`tcp_sfx.js`): synthesised with the Web Audio API. No sample files.
- **Lounge-jazz music** (the `poker` score in `runtime/3d/ffg_boardmusic.js`): composed and synthesised in code at run time.
- **Menu / click / victory sounds** (`assets/audio/*.ogg`): the same files that ship with the other ForgeFlow Games board games (created for ForgeFlow Games), reused with the project's permission.
- **three.js** (r172) - MIT licence, (c) three.js authors, loaded from the jsDelivr CDN.
- **Online play** relays public actions and encrypted card values through Supabase Realtime (free-tier broadcast); no game data is stored.
- **Fonts**: system fonts only.
- Play chips only: no real money, no ads, no purchases. No paid or licence-restricted assets are used.
