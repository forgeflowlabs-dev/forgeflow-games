/**
 * STORY TEXT — every word the meaning layer shows (_spec/QUEST_DESIGN.md).
 *
 * PURE DATA. No imports, no game logic, nothing on a frame path. The only
 * code in this file is the one-time deep freeze at the bottom, so no consumer
 * can mutate a shared string table by accident.
 *
 * VOICE (QUEST_DESIGN §1). The Echo is the remnant voice of the first
 * Wakecaster, living in the shrines. It speaks one to three short lines, never
 * more: spare, warm, a little sad, no exposition dumps, no modern slang.
 *
 * THE STORY UNDER THE LINES (so every lane writes toward the same truth):
 *   - One world, bound by anchor-stones, seven to a land. The first Wakecaster
 *     set them and carved the roads between the lands (Cold lore).
 *   - Six Wardens, two per land, were chosen to keep the anchors lit. They
 *     were guardians. When the world broke they held on alone, and the Drift
 *     whispered that letting go would be a mercy (Sand lore).
 *   - The Ash smiths built the Furnace to be one heart for every land. The
 *     first Wakecaster carved the wake that fed it every anchor's light. It
 *     cracked, and the world cracked with it. Some of that light became the
 *     Echo, so mending the Drift means giving it back, and the Echo ends (Ash
 *     lore, the ending).
 *
 * SECTIONS AND IDS. Every entry that can be persisted, emitted or looked up
 * carries a stable string `id`, unique across the whole object:
 *   intro                 'intro'                  3 lines (QUEST §6.1)
 *   steps[stepId]         'cold.1' .. 'ash.6'      title (<= 40), tracker (<= 60)
 *   stepOrder[realm]      step ids in chain order
 *   echo['echo.<step>']   'echo.cold.1' ..         lines spoken when that step
 *                                                  COMPLETES. echo.cold.1 is
 *                                                  exactly 2 lines (QUEST §6.3).
 *                                                  echo.ash.6 is the SAME frozen
 *                                                  array as ending.echo: the
 *                                                  ending is that step's beat,
 *                                                  so play it once.
 *   shrines[realm][shrineId]  'shrine.<realm>.<shrineId>'  name + ONE line,
 *                         spoken on the shrine's first activation in that realm.
 *                         Keys are world/shrine.js SHRINE_IDS, which are shared
 *                         by all three realms: shrines.sand.cold_spawn IS the
 *                         Sand spawn shrine.
 *   lore[realm][i]        'lore.<realm>.<1..12>'   12 per realm, in escalation
 *                                                  order; voice 'echo' or
 *                                                  'inscription'; 1-3 lines
 *   chronicle[realm]      'chronicle.<realm>'      the all-12 reward page
 *   bounties[realm][i]    'bounty.<realm>.<1..3>'  unit = combatData ENEMIES key;
 *                                                  index 2 is the relic bounty
 *   trials[realm][i]      'trial.<realm>.<1..3>'   landmark = world/landmarks.js
 *                                                  LANDMARK_TYPES key the name
 *                                                  refers to; index 2 is the
 *                                                  relic (gold) trial
 *   relics[id]            'relic.<name>'           effect = QUEST §4.2 verbatim
 *   boons[id]             'boon.<name>'            effect = QUEST §4.1 verbatim;
 *                                                  keyed by realm + kind
 *                                                  ('mini'|'realm', the
 *                                                  'boss:killed' kind) + pick
 *   boonPairs['<realm>.<kind>']   [boonIdA, boonIdB]
 *   arts[id]              'art.<slot>.<a|b>'       a = ride side, b = stand side
 *   shop[id], trails[id], driftmarks, hints[id], trackers[id], ui, ending
 *
 *   wardens, chapters, deeds, deedNames, loreEchoes, rides, returns, spells,
 *   lessons               lane STORY: see their own comments
 *
 * TEMPLATES. A few strings carry {tokens} for the consumer to fill:
 *   trackers.underLevel   {level}       trackers.bountyLastSeen  {place}
 *   ui.toasts.*           {title} {medal} {amount} {name}
 *   ui.side.*             {found} {total}
 *
 * TWO THINGS A CONSUMER MUST KNOW (see the lane report):
 *   1. QUEST §2's first draft was headed "18 steps, 6 per realm" but its own
 *      table gives Cold 8 steps (3 onboarding + 5). This file follows the
 *      table, 8 + 6 + 6 = 20, and §2's heading now says so.
 *   2. THE SIX WARDENS ARE THE SIX LIVE BOSSES (orchestrator decision,
 *      2026-09-30). The first QUEST §2 draft named the Cold MINI boss "the
 *      Shrinebreaker" and the Cold REALM boss "the Moraine Elder"; the game
 *      spawns neither that way. The live roster (combat/roster.js bossKind
 *      rows, read by combat/bossEncounters.js BOSS_BY_REALM) is:
 *        cold  mini  The Icewall            realm  Shrinebreaker
 *        sand  mini  Gatekeeper of Brass    realm  Warden of the Sundered Gate
 *        ash   mini  Furnace Guardian       realm  Volcanic Plate Knight
 *      Step titles (cold.5 "Break the Icewall", cold.7 "The Shrinebreaker"),
 *      lore.sand.8/9 and QUEST_DESIGN.md §2 now name those six. There is no
 *      Moraine Elder in the game. Boons stay keyed by realm + kind, never
 *      bossKey, so a roster rename can never orphan a boon pair.
 */

/* ------------------------------------------------------------------ *
 * The ending's three lines — shared by ending.echo and echo['echo.ash.6']
 * ------------------------------------------------------------------ */

const ENDING_ECHO = [
    "Every anchor burns. I can feel the shards turning home.",
    "Now the light goes back where it belongs, and I go with it. Do not be sad.",
    "Thank you for listening, Wakecaster. Ride on, and let the world remember your wake.",
];

/* ------------------------------------------------------------------ *
 * STORY
 * ------------------------------------------------------------------ */

export const STORY = {

    /** QUEST §6.1 — the intro card over the key art, one sentence per line. */
    intro: {
        id: "intro",
        lines: [
            "The world broke, and what is left drifts apart as three shards: Cold, Sand, and Ash.",
            "The Wardens sworn to keep their anchor-shrines lit have turned, and they are tearing the anchors loose.",
            "You are the last Wakecaster, the last who can carve a wake between the shards and mend the Drift.",
        ],
    },

    /** QUEST §2 — the spine. Titles verbatim from the spec; trackers <= 60. */
    steps: {
        "cold.1": { id: "cold.1", realm: "cold", title: "The Last Wakecaster",
            tracker: "Touch the first anchor." },
        "cold.2": { id: "cold.2", realm: "cold", title: "Carve Your Wake",
            tracker: "Hold RMB to surf. Carve 150 m of wake." },
        "cold.3": { id: "cold.3", realm: "cold", title: "Answer the Drift",
            tracker: "Defeat 5 creatures of the Drift." },
        "cold.4": { id: "cold.4", realm: "cold", title: "Free Three Anchors",
            tracker: "Take 3 of the 6 held anchors." },
        "cold.5": { id: "cold.5", realm: "cold", title: "Break the Icewall",
            tracker: "Find its arena and break it." },
        "cold.6": { id: "cold.6", realm: "cold", title: "Free the Whole Ring",
            tracker: "Take all 6 held anchors." },
        "cold.7": { id: "cold.7", realm: "cold", title: "The Shrinebreaker",
            tracker: "Face the Warden of the Cold in its arena." },
        "cold.8": { id: "cold.8", realm: "cold", title: "Cross the Drift",
            tracker: "Step through the portal." },

        "sand.1": { id: "sand.1", realm: "sand", title: "Where the Sand Remembers",
            tracker: "Touch the first anchor of the Sand." },
        "sand.2": { id: "sand.2", realm: "sand", title: "Three Fires on the Dunes",
            tracker: "Take 3 of the 6 held anchors." },
        "sand.3": { id: "sand.3", realm: "sand", title: "The Gatekeeper of Brass",
            tracker: "Find the Gatekeeper's arena and break him." },
        "sand.4": { id: "sand.4", realm: "sand", title: "The Whole Watch",
            tracker: "Take all 6 held anchors." },
        "sand.5": { id: "sand.5", realm: "sand", title: "Warden of the Sundered Gate",
            tracker: "Face the Warden and his last command." },
        "sand.6": { id: "sand.6", realm: "sand", title: "Onward, Into Ash",
            tracker: "Step through the portal." },

        "ash.1": { id: "ash.1", realm: "ash", title: "The Burning Shard",
            tracker: "Touch the first anchor of the Ash." },
        "ash.2": { id: "ash.2", realm: "ash", title: "Stones That Still Burn",
            tracker: "Take 3 of the 6 held anchors." },
        "ash.3": { id: "ash.3", realm: "ash", title: "The Furnace Guardian",
            tracker: "Douse the Furnace Guardian's fire." },
        "ash.4": { id: "ash.4", realm: "ash", title: "What the Light Costs",
            tracker: "Take all 6 held anchors." },
        "ash.5": { id: "ash.5", realm: "ash", title: "The Volcanic Plate Knight",
            tracker: "Face the last Warden in his arena." },
        "ash.6": { id: "ash.6", realm: "ash", title: "Mend the Drift",
            tracker: "Go through the portal. Touch the first anchor." },
    },

    /** Chain order per realm — the index is the save's `quest.main.<realm>`. */
    stepOrder: {
        cold: ["cold.1", "cold.2", "cold.3", "cold.4", "cold.5", "cold.6", "cold.7", "cold.8"],
        sand: ["sand.1", "sand.2", "sand.3", "sand.4", "sand.5", "sand.6"],
        ash: ["ash.1", "ash.2", "ash.3", "ash.4", "ash.5", "ash.6"],
    },

    /**
     * The Echo on every step's COMPLETION. Each line leads toward the next
     * step, so the dialogue box doubles as the "what now" the tracker shows.
     */
    echo: {
        "echo.cold.1": { id: "echo.cold.1", step: "cold.1", lines: [
            "I am the Echo, all that is left of the first Wakecaster. Seven anchors hold this land, and the Wardens took six.",
            "Take them back with me. Rimefast is closest. See the storm that never moves? That is the place.",
        ] },
        "echo.cold.2": { id: "echo.cold.2", step: "cold.2", lines: [
            "There. The ground remembers you now. It has been a long time since it had anyone to remember.",
            "Careful. Something in the Drift heard that too.",
        ] },
        "echo.cold.3": { id: "echo.cold.3", step: "cold.3", lines: [
            "Look how thin they were. The Drift makes them out of whatever it finds, and it never feeds them.",
            "The ones at Rimefast are fed. The storm that never moves marks the place. Ride at it.",
        ] },
        "echo.cold.4": { id: "echo.cold.4", step: "cold.4", lines: [
            "Three anchors are ours. I can hear them talking to each other. It is mostly complaints.",
            "Something heavy has turned over in the ice. That is the Icewall, their Warden. It knows what we are doing.",
        ] },
        "echo.cold.5": { id: "echo.cold.5", step: "cold.5", lines: [
            "I chose the Wardens, every one. I walked up to that wall of ice and asked if it was busy.",
            "I remember when this one was kind. I would like you to know that it was.",
        ] },
        "echo.cold.6": { id: "echo.cold.6", step: "cold.6", lines: [
            "All six. Look at the sky, it has stopped sliding. The Cold holds, for now.",
            "The Shrinebreaker built this ring. It knows the sound of every stone in it. It will come to see who has been touching them.",
        ] },
        "echo.cold.7": { id: "echo.cold.7", step: "cold.7", lines: [
            "It lifted every anchor on this shelf by hand, and it never chipped one until the end.",
            "There is a door where it fell. Go through. I will be in the stones on the other side, saying your name so I do not lose it.",
        ] },
        "echo.cold.8": { id: "echo.cold.8", step: "cold.8", lines: [
            "Sand. I had forgotten how warm the world could be. I had forgotten warm.",
            "Find the first stone. I am there too, though I sound a little different in the dry.",
        ] },

        "echo.sand.1": { id: "echo.sand.1", step: "sand.1", lines: [
            "The Sand remembers everything it buries. Streets. Lamps. Somebody's left shoe. Me.",
            "Seven anchors here too, and the old watch holds six. Start at Scarab, before what lives under it gets out.",
        ] },
        "echo.sand.2": { id: "echo.sand.2", step: "sand.2", lines: [
            "Three lamps. This was a city once, and that is how it said goodnight.",
            "Somewhere in the dunes, brass is stirring. He was always first to the gate. He could not bear anyone to be kept waiting.",
        ] },
        "echo.sand.3": { id: "echo.sand.3", step: "sand.3", lines: [
            "He held that gate for a city that is only dust now.",
            "I think he was waiting for someone to tell him he could stop. It should have been one of us. We were all so busy.",
        ] },
        "echo.sand.4": { id: "echo.sand.4", step: "sand.4", lines: [
            "The whole watch is lit. If you look along the dunes you can see where the wall ran.",
            "The Warden has counted the lamps. He will meet you the old way, with his whole command standing behind him. They are not there. Do not tell him.",
        ] },
        "echo.sand.5": { id: "echo.sand.5", step: "sand.5", lines: [
            "He closed the gate when the world split. His people were on the other side of it.",
            "He has listened at that door ever since. Let him rest. The way to Ash is open.",
        ] },
        "echo.sand.6": { id: "echo.sand.6", step: "sand.6", lines: [
            "Ash. This is where it happened. You will want to ask me things.",
            "Ask me while we ride. I find it easier to be honest when I am moving.",
        ] },

        "echo.ash.1": { id: "echo.ash.1", step: "ash.1", lines: [
            "I have not stood on this shard since the day it broke. It looks smaller than what we did to it.",
            "The Furnace drinks from six of these anchors. Shut Cinderhold first. It feeds the thing most.",
        ] },
        "echo.ash.2": { id: "echo.ash.2", step: "ash.2", lines: [
            "I said I would tell you. We built one great fire here, to hold every land at once.",
            "It never stopped asking for more. Its keeper never stopped feeding it, because no one told it that it could.",
        ] },
        "echo.ash.3": { id: "echo.ash.3", step: "ash.3", lines: [
            "The fire goes quiet. It kept that forge burning longer than anyone can remember.",
            "No one ever told it to stop. I should have.",
        ] },
        "echo.ash.4": { id: "echo.ash.4", step: "ash.4", lines: [
            "Every anchor burns. I sound far away, I know. I am still here. There is only less of me to be here with.",
            "One Warden left. He was the first I ever named. He will not yield. I would have been ashamed of him if he did.",
        ] },
        "echo.ash.5": { id: "echo.ash.5", step: "ash.5", lines: [
            "Rest, old friend. You held the plates together as long as anyone could, and then for an age after that.",
            "The last door is open. It goes back to the first stone, where you found me. Come and find me again.",
        ] },
        /** The ending IS this step's beat — the same array as ending.echo. */
        "echo.ash.6": { id: "echo.ash.6", step: "ash.6", lines: ENDING_ECHO },
    },

    /**
     * QUEST §5 — one line on each shrine's first activation, 21 in all.
     * Cold wakes the Echo; Sand remembers the Wardens; Ash begins to spend it.
     * No line assumes an activation order.
     */
    shrines: {
        cold: {
            cold_spawn: { id: "shrine.cold.cold_spawn", name: "The First Stone",
                line: "Warm hands on cold stone. I had almost forgotten the feeling." },
            shrine_e: { id: "shrine.cold.shrine_e", name: "Rimefast Anchor",
                line: "Feel that? The shard leans back toward the others, just slightly." },
            shrine_ne: { id: "shrine.cold.shrine_ne", name: "Hoarlight Anchor",
                line: "I set this stone myself. My hands were younger then." },
            shrine_nw: { id: "shrine.cold.shrine_nw", name: "Palewind Anchor",
                line: "An anchor is only a stone that remembers where it belongs. I envy them that." },
            shrine_w: { id: "shrine.cold.shrine_w", name: "Deepdrift Anchor",
                line: "The Wardens tore at this one. They did not quite finish." },
            shrine_sw: { id: "shrine.cold.shrine_sw", name: "Sleetmoor Anchor",
                line: "Every stone you wake, I wake a little more with it." },
            shrine_se: { id: "shrine.cold.shrine_se", name: "Brightfrost Anchor",
                line: "Two riders were married at this stone. In a blizzard. Nobody heard the vows, so they shouted them." },
        },
        sand: {
            cold_spawn: { id: "shrine.sand.cold_spawn", name: "Gatefoot Stone",
                line: "Warm stone, even at the root. The Sand never lets go of the sun." },
            shrine_e: { id: "shrine.sand.shrine_e", name: "Brasswell Anchor",
                line: "The gate-watch lit this one every dusk. Their names are gone from the stone." },
            shrine_ne: { id: "shrine.sand.shrine_ne", name: "Sunward Anchor",
                line: "The Wardens swore their oaths with a hand on an anchor like this one." },
            shrine_nw: { id: "shrine.sand.shrine_nw", name: "Oathsand Anchor",
                line: "They were guardians once. Remember that, when you have to break them." },
            shrine_w: { id: "shrine.sand.shrine_w", name: "Dunewatch Anchor",
                line: "A Warden's mark, scratched deep. Even lost, they could not stop tending it." },
            shrine_sw: { id: "shrine.sand.shrine_sw", name: "Scarab Anchor",
                line: "Put your ear to it. The old road still runs under here, all the way to the gate. So do the scarabs." },
            shrine_se: { id: "shrine.sand.shrine_se", name: "Longshadow Anchor",
                line: "Every anchor you light, a Warden somewhere feels it, and remembers." },
        },
        ash: {
            cold_spawn: { id: "shrine.ash.cold_spawn", name: "The Cinder Stone",
                line: "Still warm. This ground has not cooled since the day it cracked." },
            shrine_e: { id: "shrine.ash.shrine_e", name: "Emberfall Anchor",
                line: "Each anchor you wake here takes a little of my voice. Do not stop for that." },
            shrine_ne: { id: "shrine.ash.shrine_ne", name: "Slagreach Anchor",
                line: "The smiths ate their lunch against this one. It was the only warm seat that did not bite." },
            shrine_nw: { id: "shrine.ash.shrine_nw", name: "Cinderhold Anchor",
                line: "The Furnace still pulls at this stone. I can feel it drinking." },
            shrine_w: { id: "shrine.ash.shrine_w", name: "Blackglass Anchor",
                line: "I carved a road of light through this valley once. I wish I had not." },
            shrine_sw: { id: "shrine.ash.shrine_sw", name: "Ashen Anchor",
                line: "When the last anchor burns, I will go into the stones. Not yet." },
            shrine_se: { id: "shrine.ash.shrine_se", name: "Last Light Anchor",
                line: "Whatever happens at the end, Wakecaster, you did this well." },
        },
    },

    /**
     * QUEST §3.4 — 36 shards, 12 per realm, in escalation order. Cold: the
     * anchors and the first Wakecaster. Sand: the Wardens were guardians.
     * Ash: what broke the world, and what mending it will cost the Echo.
     */
    lore: {
        cold: [
            { id: "lore.cold.1", title: "One World", voice: "echo", lines: [
                "There was one world, not three. You could have snow on your boots and sand in your bread.",
                "I once rode from the ice to the dunes in a day, because someone told me I could not.",
            ] },
            { id: "lore.cold.2", title: "The Anchor Verse", voice: "inscription", lines: [
                "Seven stones to a land, seven lights to hold it fast.",
                "Let none go dark while a Wakecaster lives.",
            ] },
            { id: "lore.cold.3", title: "What an Anchor Holds", voice: "echo", lines: [
                "An anchor does not hold a land down.",
                "It holds it close to the others, the way one hand holds another.",
            ] },
            { id: "lore.cold.4", title: "The First Wake", voice: "echo", lines: [
                "I was a child on a plank of river ice when the ground first answered me.",
                "The wake I carved that day is still under this snow.",
            ] },
            { id: "lore.cold.5", title: "Wake Glass", voice: "echo", lines: [
                "Carve a wake deep enough and the ground keeps it, as glass.",
                "We traded it, built with it, and wore it for luck.",
            ] },
            { id: "lore.cold.6", title: "The Wakecasters' Road", voice: "inscription", lines: [
                "Here rode the Wakecasters, who carved the roads between the lands.",
                "Follow their wake, traveller, and it will carry you home.",
            ] },
            { id: "lore.cold.7", title: "The Keel", voice: "echo", lines: [
                "My first board had a keel of river ice.",
                "I rode it until it was a sliver, and I kept the sliver.",
            ] },
            { id: "lore.cold.8", title: "Frost on the Stone", voice: "inscription", lines: [
                "When the anchor frosts over, the land is drifting.",
                "Light it, and ride for the next.",
            ] },
            { id: "lore.cold.9", title: "The Rime Shelf", voice: "echo", lines: [
                "The Rime Shelf was the first land I anchored.",
                "It was never the warmest. It was always home.",
            ] },
            { id: "lore.cold.10", title: "The Hush", voice: "echo", lines: [
                "The Drift began as a hush.",
                "One night every anchor dimmed at once, and by morning the Sand was further away.",
            ] },
            { id: "lore.cold.11", title: "The Wakecaster's Vow", voice: "inscription", lines: [
                "I carve so others may cross.",
                "I cross so none are left behind.",
            ] },
            { id: "lore.cold.12", title: "The Last Wakecaster", voice: "echo", lines: [
                "There were hundreds of us once, and we rode out along the Drift to hold the lands together.",
                "None came back but me, and I did not come back whole.",
                "Now there is only you.",
            ] },
        ],
        sand: [
            { id: "lore.sand.1", title: "The Six Keepers", voice: "echo", lines: [
                "The anchors needed keepers who would never sleep, so I asked the six who worried most.",
                "Every one of them said yes. I did not tell them how long. I did not know. I should have said so.",
            ] },
            { id: "lore.sand.2", title: "The Warden's Oath", voice: "inscription", lines: [
                "I will keep the light. I will keep the gate.",
                "I will keep watch until the world no longer needs me.",
            ] },
            { id: "lore.sand.3", title: "The Open Gate", voice: "echo", lines: [
                "This was a city built around a gate, and the gate stood open to every land.",
                "Traders rode in from the ice with Wake Glass in their packs.",
            ] },
            { id: "lore.sand.4", title: "Carved Above the Gate", voice: "inscription", lines: [
                "Here stands the Gatekeeper, clad in brass.",
                "He turns away no traveller in need, and lets no thief pass.",
            ] },
            { id: "lore.sand.5", title: "Brass and Children", voice: "echo", lines: [
                "The Gatekeeper was gentle with children.",
                "On feast days he knelt so they could polish his brass.",
            ] },
            { id: "lore.sand.6", title: "The Warden of the Gate", voice: "echo", lines: [
                "The Warden of the Gate could call a hundred spears with one raised blade.",
                "In all his years he never once needed to.",
            ] },
            { id: "lore.sand.7", title: "The Night of the Split", voice: "echo", lines: [
                "When the world broke, the gate broke with it.",
                "The Warden closed what was left. His own people were on the far side.",
            ] },
            { id: "lore.sand.8", title: "The Mason of the Cold", voice: "echo", lines: [
                "The Shrinebreaker was built to lift anchor-stones into place.",
                "It had the gentlest hands of anything I ever knew.",
            ] },
            { id: "lore.sand.9", title: "The Wall of the Glacier", voice: "echo", lines: [
                "The Icewall was old before I was born.",
                "It leaned its back against the glacier so the Cold's anchors would not slide.",
            ] },
            { id: "lore.sand.10", title: "The Whisper", voice: "echo", lines: [
                "The Drift never forces. It whispers that the pulling will stop if you only let go.",
                "Every Warden heard it, alone, for a very long time.",
            ] },
            { id: "lore.sand.11", title: "Scratched Beneath a Warden's Mark", voice: "inscription", lines: [
                "Still here. Still keeping. Still here.",
            ] },
            { id: "lore.sand.12", title: "Mercy", voice: "echo", lines: [
                "They do not hate the anchors.",
                "They believe the lands are in pain, and that letting them drift apart would be a kindness.",
            ] },
        ],
        ash: [
            { id: "lore.ash.1", title: "The Plate", voice: "echo", lines: [
                "The Plate was the richest of the lands, and the loudest. You could hear the hammers from the Sand.",
                "Its smiths worked stone as if it were wax. They charged as if it were gold.",
            ] },
            { id: "lore.ash.2", title: "The Furnace Stone", voice: "inscription", lines: [
                "Here we raise the Furnace: one heart to hold every land as one.",
                "Let no anchor ever burn alone again.",
            ] },
            { id: "lore.ash.3", title: "One Heart", voice: "echo", lines: [
                "Seven anchors to a land had always been enough.",
                "We wanted one heart for all of them. We wanted never to be afraid again.",
            ] },
            { id: "lore.ash.4", title: "The Wake of Light", voice: "echo", lines: [
                "The Furnace needed the light of every anchor, so I carved a wake to carry it here.",
                "It was the finest wake I ever made. I was proud of it.",
            ] },
            { id: "lore.ash.5", title: "The Guardian's Charge", voice: "inscription", lines: [
                "The Guardian feeds the Furnace. The fire must not go out.",
                "The fire must not go out.",
            ] },
            { id: "lore.ash.6", title: "The Crack", voice: "echo", lines: [
                "The Furnace drank every light we gave it and asked for more.",
                "When there was no more, it cracked, and the world cracked with it.",
            ] },
            { id: "lore.ash.7", title: "The First Warden", voice: "echo", lines: [
                "The Plate Knight was the first Warden I named.",
                "When the ground split, he drove his fists into it and held the plates together.",
            ] },
            { id: "lore.ash.8", title: "Holding", voice: "echo", lines: [
                "He is holding still, I think. Holding, and breaking, and holding.",
                "He cannot tell the two apart anymore.",
            ] },
            { id: "lore.ash.9", title: "Where the Light Went", voice: "echo", lines: [
                "The light we fed the Furnace did not vanish.",
                "Some of it sank into the stones. Some of it became me.",
            ] },
            { id: "lore.ash.10", title: "The Price of Mending", voice: "echo", lines: [
                "The anchors are dim because their light is gone.",
                "To mend the Drift it must be given back, and I am most of what is left of it.",
            ] },
            { id: "lore.ash.11", title: "Carved by the First", voice: "inscription", lines: [
                "When the last anchor burns, pour what remains of me into the stones.",
                "Do not wait for me to be ready. I will not be.",
            ] },
            { id: "lore.ash.12", title: "An Echo's End", voice: "echo", lines: [
                "Do not grieve for an echo.",
                "An echo only lasts while someone is listening, and you listened.",
            ] },
        ],
    },

    /** QUEST §3.4 — the journal page unlocked by all 12 shards of a realm. */
    chronicle: {
        cold: { id: "chronicle.cold", title: "Chronicle of the Rime Shelf", lines: [
            "Before the Drift there was one world, and the Wakecasters carved the roads that bound it.",
            "Seven anchor-stones held each land close to the others. I set the first of them here.",
            "One night every anchor dimmed, and by morning the lands had begun to drift apart.",
            "We rode out to hold them. I am all that came back, and I am only a voice.",
        ] },
        sand: { id: "chronicle.sand", title: "Chronicle of the Sundered Gate", lines: [
            "I chose six Wardens to keep the anchors lit, two for every land, and all of them said yes.",
            "They were guardians: of gates, of glaciers, of children polishing brass on feast days.",
            "When the world broke they held on alone, and the Drift told them that letting go was mercy.",
            "They are not cruel. They are tired. Breaking them is the kindest thing left to do.",
        ] },
        ash: { id: "chronicle.ash", title: "Chronicle of the Volcanic Plate", lines: [
            "We built the Furnace to be one heart for every land, and I carved the wake that fed it.",
            "It drank the light of every anchor and cracked, and the world cracked with it. That is the Drift.",
            "The light was not lost. It sank into the stones, and some of it became me.",
            "To mend the Drift the light must go home. When it does, I will go with it.",
        ] },
    },

    /**
     * QUEST §3.3 — three named elites per realm. `unit` is a real
     * combatData.ENEMIES key of that realm (never a boss row, never a unit
     * that shares a name with a Warden). Index 2 drops the realm's relic.
     */
    bounties: {
        cold: [
            { id: "bounty.cold.1", unit: "rimeImp", name: "Frostfang, the Starved",
                desc: "An imp that outlived its whole warren one winter. It has been hungry ever since." },
            { id: "bounty.cold.2", unit: "frostStalker", name: "Hollowdrift, Who Swims Below",
                desc: "Hunts under the powder, following the wakes of riders who never reach the next shrine." },
            { id: "bounty.cold.3", unit: "glacierBrute", name: "Old Hoarback",
                desc: "It wears three winters of rime like armour. Crack the shell, and it only gets angrier." },
        ],
        sand: [
            { id: "bounty.sand.1", unit: "windscourBandit", name: "Kesh the Grinning",
                desc: "Last of the dune bandit captains. He blinds you first and laughs about it after." },
            { id: "bounty.sand.2", unit: "sandMummy", name: "The Unburied Steward",
                desc: "It kept the gate-city's ledgers. It still collects from anyone who lingers too long." },
            { id: "bounty.sand.3", unit: "boneKnight", name: "The Oathbone Knight",
                desc: "Swore to guard the gate road until relieved. No one ever came to relieve him." },
        ],
        ash: [
            { id: "bounty.ash.1", unit: "scorchRaider", name: "Emberheel",
                desc: "Rides the slopes on burning bracers, faster than most can surf. Not faster than you." },
            { id: "bounty.ash.2", unit: "sootAssassin", name: "The Soot Widow",
                desc: "Waits in the heat-shimmer for one careless cast. Most of her quarry only ever made one." },
            { id: "bounty.ash.3", unit: "slagBrute", name: "Slagmaw, the Unquenched",
                desc: "Too heavy to throw and too hot to hold. Lure its charge into stone, then strike." },
        ],
    },

    /**
     * QUEST §3.2 — three Wake Trials per realm, each named for the landmark
     * it runs past (landmarks.js LANDMARK_TYPES label). The trial lane should
     * lay each line through or beside an instance of `landmark`, or the name
     * lies. Index 2 is the trial whose gold pays the realm's relic.
     */
    trials: {
        cold: [
            { id: "trial.cold.1", landmark: "rimeCircle", name: "Rime Circle Run",
                desc: "Thread the gates round the henge and down the long slope beyond it." },
            { id: "trial.cold.2", landmark: "frozenCrest", name: "Under the Frozen Crest",
                desc: "Ride the curl of the frozen wave and drop off its lip at speed." },
            { id: "trial.cold.3", landmark: "glacierGate", name: "Through the Glacier Gate",
                desc: "The oldest line on the Shelf, from the high snow down through the gate." },
        ],
        sand: [
            { id: "trial.sand.1", landmark: "sunkenColonnade", name: "Down the Sunken Colonnade",
                desc: "Follow the drowned avenue, pillar to pillar, as it sinks into the dunes." },
            { id: "trial.sand.2", landmark: "bleachedRibs", name: "Between the Bleached Ribs",
                desc: "Carve through the old carcass and out across the open sand." },
            { id: "trial.sand.3", landmark: "watchSpire", name: "The Watch Spire Descent",
                desc: "The couriers' run, from the tallest mark in the world to the valley floor." },
        ],
        ash: [
            { id: "trial.ash.1", landmark: "basaltColonnade", name: "Past the Basalt Colonnade",
                desc: "A fast line along the black columns. Do not touch them; they are still warm." },
            { id: "trial.ash.2", landmark: "emberVent", name: "The Ember Vent Line",
                desc: "Weave between the vents while the ground breathes smoke." },
            { id: "trial.ash.3", landmark: "calderaRim", name: "Round the Caldera Rim",
                desc: "The hardest ride on the Plate: all the way round the broken crater." },
        ],
    },

    /** QUEST §4.2 — twelve relics. `effect` is the spec's text, verbatim. */
    relics: {
        "relic.rimeHeart": { id: "relic.rimeHeart", realm: "cold", name: "Rime Heart",
            effect: "Chill lasts +1 s",
            flavor: "A heart of ice that never learned how to thaw." },
        "relic.frostglassLens": { id: "relic.frostglassLens", realm: "cold", name: "Frostglass Lens",
            effect: "bolt range +20%",
            flavor: "Ground from Wake Glass. Far things come near through it." },
        "relic.keelOfTheFirst": { id: "relic.keelOfTheFirst", realm: "cold", name: "Keel of the First",
            effect: "surf speed +6%",
            flavor: "A sliver of river ice from the first board. It still wants to ride." },
        "relic.warmHands": { id: "relic.warmHands", realm: "cold", name: "Warm Hands",
            effect: "mana regen +20%",
            flavor: "Mittens, darned many times. Someone loved the one who wore them." },
        "relic.brassBuckle": { id: "relic.brassBuckle", realm: "sand", name: "Brass Buckle",
            effect: "−15% damage taken from heavies",
            flavor: "Polished bright by children's hands, a long time ago." },
        "relic.sandGlass": { id: "relic.sandGlass", realm: "sand", name: "Sand Glass",
            effect: "spell cooldowns −8%",
            flavor: "The sand runs a little faster for those in a hurry." },
        "relic.duneRunner": { id: "relic.duneRunner", realm: "sand", name: "Dune Runner",
            effect: "surf jump +25%",
            flavor: "Worn by the couriers who rode the dune roads before the gate fell." },
        "relic.scorpionsPatience": { id: "relic.scorpionsPatience", realm: "sand", name: "Scorpion's Patience",
            effect: "+10% damage for 2 s after a dodge-surf",
            flavor: "Wait. Slip aside. Then strike." },
        "relic.emberCoil": { id: "relic.emberCoil", realm: "ash", name: "Ember Coil",
            effect: "bolts ignite, 3 dmg/s 2 s",
            flavor: "Wire from the Furnace's heart. It has never once cooled." },
        "relic.plateShard": { id: "relic.plateShard", realm: "ash", name: "Plate Shard",
            effect: "+15% max HP",
            flavor: "A splinter of the Knight's armour. Heavier than it looks." },
        "relic.furnaceCore": { id: "relic.furnaceCore", realm: "ash", name: "Furnace Core",
            effect: "vortex +20% duration",
            flavor: "A cinder from the Furnace. It turns slowly in your palm." },
        "relic.wakemender": { id: "relic.wakemender", realm: "ash", name: "Wakemender",
            effect: "motes heal +50%",
            flavor: "A Wakecaster's needle, for stitching torn wakes. And other torn things." },
    },

    /**
     * QUEST §4.1 — twelve boons, a pick-of-two per boss first kill. `effect`
     * is the spec's text, verbatim. Keyed by realm + kind + pick (0 = the
     * spec's left option), NOT by boss key — see the header, note 2.
     */
    boons: {
        "boon.rimeEdge": { id: "boon.rimeEdge", realm: "cold", kind: "mini", pick: 0,
            name: "Rime Edge", effect: "+8% frost damage",
            flavor: "Every cut leaves a little winter behind it." },
        "boon.deepChill": { id: "boon.deepChill", realm: "cold", kind: "mini", pick: 1,
            name: "Deep Chill", effect: "Chill stacks to 6",
            flavor: "Slower, and slower, and still." },
        "boon.glacialGuard": { id: "boon.glacialGuard", realm: "cold", kind: "realm", pick: 0,
            name: "Glacial Guard", effect: "+10% max HP",
            flavor: "The glacier's patience, worn like a coat." },
        "boon.frostNova": { id: "boon.frostNova", realm: "cold", kind: "realm", pick: 1,
            name: "Frost Nova", effect: "the Arc chills twice",
            flavor: "The cold arrives, and then it arrives again." },
        "boon.quickenedSpikes": { id: "boon.quickenedSpikes", realm: "sand", kind: "mini", pick: 0,
            name: "Quickened Spikes", effect: "Spikes cooldown −2 s",
            flavor: "The ground is quicker to answer you now." },
        "boon.tidalForce": { id: "boon.tidalForce", realm: "sand", kind: "mini", pick: 1,
            name: "Tidal Force", effect: "Wave knockback +30%, Wave damage +8%",
            flavor: "A wave with the whole Sand behind it." },
        "boon.sandstep": { id: "boon.sandstep", realm: "sand", kind: "realm", pick: 0,
            name: "Sandstep", effect: "+8% surf speed",
            flavor: "The dunes part a little for you." },
        "boon.sunder": { id: "boon.sunder", realm: "sand", kind: "realm", pick: 1,
            name: "Sunder", effect: "+12% damage to staggered foes",
            flavor: "Strike them while they are still falling." },
        "boon.cinderbrand": { id: "boon.cinderbrand", realm: "ash", kind: "mini", pick: 0,
            name: "Cinderbrand", effect: "+8% damage vs chilled",
            flavor: "Fire and frost, meeting in the same wound." },
        "boon.greatVortex": { id: "boon.greatVortex", realm: "ash", kind: "mini", pick: 1,
            name: "Great Vortex", effect: "Vortex radius +15%",
            flavor: "The storm remembers how large it used to be." },
        "boon.heartOfTheDrift": { id: "boon.heartOfTheDrift", realm: "ash", kind: "realm", pick: 0,
            name: "Heart of the Drift", effect: "+12% all damage",
            flavor: "The light the Furnace stole, turned to your purpose." },
        "boon.undyingWake": { id: "boon.undyingWake", realm: "ash", kind: "realm", pick: 1,
            name: "Undying Wake", effect: "once per fight, survive a lethal hit at 1 HP",
            flavor: "Not yet. The world still needs riding." },
    },

    /** The six pairs, `<realm>.<kind>` -> [pick 0, pick 1]. */
    boonPairs: {
        "cold.mini": ["boon.rimeEdge", "boon.deepChill"],
        "cold.realm": ["boon.glacialGuard", "boon.frostNova"],
        "sand.mini": ["boon.quickenedSpikes", "boon.tidalForce"],
        "sand.realm": ["boon.sandstep", "boon.sunder"],
        "ash.mini": ["boon.cinderbrand", "boon.greatVortex"],
        "ash.realm": ["boon.heartOfTheDrift", "boon.undyingWake"],
    },

    /** QUEST §4.3 — the shrine shop. `effect` is the spec's text; no prices
     *  here (numbers belong to the rewards lane and PROGRESSION_DESIGN). */
    /** progression/undertow.js — after the ending. */
    undertow: {
        title: "The Undertow",
        locked: "Still water, for now. Mend the Drift first.",
        about: "The Drift is mended, but the deep still pulls. Go down a tier and everything grows stronger. Fallen Wardens can be called back.",
        calm: "The Drift as you left it",
        pickTier: "Choose a tier above to call a Warden.",
        where: "Call it at the first shrine of its realm",
        waits: " waits. Go to it.",
        won: "{name} falls again",
        time: "{time} at tier {tier}",
        opened: "Tier {tier} is open",
        bounties: "The bounties walk again",
        wardens: {
            "cold.mini": "The Icewall", "cold.realm": "The Shrinebreaker",
            "sand.mini": "The Gatekeeper of Brass", "sand.realm": "The Warden of the Sundered Gate",
            "ash.mini": "The Furnace Guardian", "ash.realm": "The Volcanic Plate Knight",
        },
    },

    /** progression/arts.js: art.<slot>.a is the ride side, .b the stand side. */
    arts: {
        "art.bolt.a": { id: "art.bolt.a",
            name: "Carving Bolt",
            effect: "Bolts thrown at full speed hit 30% harder than standing ones, and still chill",
            flavor: "The faster you go, the colder it bites." },
        "art.bolt.b": { id: "art.bolt.b",
            name: "Third Shard",
            effect: "Every fourth bolt brings two smaller ones",
            flavor: "One for the wound, two for the way out." },
        "art.wave.a": { id: "art.wave.a",
            name: "Wakebreaker",
            effect: "Cast while surfing: costs only 8 mana and runs twice as far",
            flavor: "Your wake was always a weapon." },
        "art.wave.b": { id: "art.wave.b",
            name: "Riptide",
            effect: "Drags foes 4 m toward you and chills them twice",
            flavor: "What the tide takes, it brings back." },
        "art.spikes.a": { id: "art.spikes.a",
            name: "Shatterline",
            effect: "Stands for 8 seconds. Surf through and it bursts, up to four times",
            flavor: "Plant it. Then ride it down." },
        "art.spikes.b": { id: "art.spikes.b",
            name: "Anchor",
            effect: "Hits stance half again as hard. Breaking a stance gives back 4 seconds of cooldown",
            flavor: "Hold the ground, and the ground holds you." },
        "art.flow.a": { id: "art.flow.a",
            name: "Long Carve",
            effect: "While you surf fast, your spells recharge half again as fast",
            flavor: "Never the same water twice." },
        "art.flow.b": { id: "art.flow.b",
            name: "Stillwater",
            effect: "Stand still for a second: +12% damage, and it lasts 2 seconds after you move",
            flavor: "The deep places do not hurry." },
        "art.bloom.a": { id: "art.bloom.a",
            name: "Updraft",
            effect: "Cast while surfing: it throws you into a high jump, and you land with a burst",
            flavor: "Up is also a way through." },
        "art.bloom.b": { id: "art.bloom.b",
            name: "Cluster",
            effect: "Three smaller bursts rise instead of one",
            flavor: "Break one thing and three answer." },
        "art.vortex.a": { id: "art.vortex.a",
            name: "Eye of the Storm",
            effect: "Tighter. It strikes everything you ride into, and lasts far longer while you surf",
            flavor: "You are the quiet part." },
        "art.vortex.b": { id: "art.vortex.b",
            name: "Maelstrom",
            effect: "Cast it where you aim, up to 14 m away. It stays there",
            flavor: "Give the storm a home." },
        "art.capstone.a": { id: "art.capstone.a",
            name: "Biting Wake",
            effect: "The wake behind you cuts whatever stands in it for 2 seconds",
            flavor: "Everything you leave behind, leaves a mark." },
        "art.capstone.b": { id: "art.capstone.b",
            name: "Breaking Point",
            effect: "Brittle foes take 35% more damage instead of 20%",
            flavor: "One more crack is all it needs." },
    },

    shop: {
        "shop.vitality": { id: "shop.vitality", name: "Vitality",
            effect: "+4% max HP each", ranks: ["I", "II", "III", "IV", "V"],
            flavor: "Wake Glass, ground fine and taken with snowmelt." },
        "shop.wellspring": { id: "shop.wellspring", name: "Wellspring",
            effect: "+4% max mana each", ranks: ["I", "II", "III", "IV", "V"],
            flavor: "The shrines lend you a little of their depth." },
        "shop.trail": { id: "shop.trail", name: "Wake Trail",
            effect: "A new colour for your wake",
            flavor: "No use at all, except the joy of it." },
        "shop.slot3": { id: "shop.slot3", name: "Relic Slot 3",
            effect: "Unlock the third relic slot early",
            flavor: "Free once the Warden of the Sundered Gate falls." },
    },

    /** QUEST §4.3 — the six cosmetic wake trail colours. The id names the hue. */
    trails: {
        "trail.frost": { id: "trail.frost", name: "Frostlight",
            desc: "A pale blue wake, like the first frost on a window." },
        "trail.aurora": { id: "trail.aurora", name: "Aurora",
            desc: "Green light, the way the Cold sky used to dance." },
        "trail.brass": { id: "trail.brass", name: "Brassglow",
            desc: "Gold as a polished buckle in the noon sun." },
        "trail.dusk": { id: "trail.dusk", name: "Duskveil",
            desc: "The violet of the dunes just after sunset." },
        "trail.ember": { id: "trail.ember", name: "Emberline",
            desc: "Orange sparks that die slowly behind you." },
        "trail.garnet": { id: "trail.garnet", name: "Garnet",
            desc: "Deep red, like slag in the moment it cools." },
    },

    /** QUEST §4.4 — the post-cap pick, a one-click toast. Effects verbatim. */
    driftmarks: {
        id: "driftmarks",
        toast: "Driftmark earned. Choose one.",
        picks: {
            dmg: { id: "driftmark.dmg", name: "Keen Mark", effect: "+0.5% damage" },
            hp: { id: "driftmark.hp", name: "Hale Mark", effect: "+0.5% max HP" },
            surf: { id: "driftmark.surf", name: "Swift Mark", effect: "+0.3% surf speed" },
        },
    },

    // ================================================================= lane
    // STORY: the lines between the steps. Everything below is looked up by id;
    // the arc is the one above it. Cold: a voice waking, sure of itself, glad
    // of company. Sand: it remembers people, and what it asked of them. Ash: it
    // stops leaving things out, and grows light as it is spent.

    /** The six Wardens' own words. Shown by quests/storyDirector.js: `before`
     *  as the rider nears the arena, `phase` when the fight turns, `fall`. */
    wardens: {
        "cold.mini": { id: "warden.cold.mini", name: "The Icewall",
            before: "No further, little one. What is behind me is colder than I am.",
            phase: "Hold on, she said. Help is coming, she said. She was smiling when she said it.",
            fall: "So this is what it is, to lie down." },
        "cold.realm": { id: "warden.cold.realm", name: "The Shrinebreaker",
            before: "No one came to help me carry them. So I will carry them down again.",
            phase: "They are so heavy. Why will you not let me put them down?",
            fall: "My hands are empty. Thank you." },
        "sand.mini": { id: "warden.sand.mini", name: "The Gatekeeper of Brass",
            before: "Name your road, traveller. The gate is closed tonight.",
            phase: "All in, he told us. I counted the beds that night. I can count.",
            fall: "Is it morning? Then open the gate. Let the children in." },
        "sand.realm": { id: "warden.sand.realm", name: "The Warden of the Sundered Gate",
            before: "I closed this gate on my own people. It does not open for you.",
            phase: "Stand, all of you! One more night. We hold one more night.",
            fall: "Tell them it is open. Tell them I am sorry it took so long." },
        "ash.mini": { id: "warden.ash.mini", name: "The Furnace Guardian",
            before: "The fire must not go out. Stand away from the grate.",
            phase: "The smith put her ear to the wall and went away. She did not say what she heard.",
            fall: "Dark. How quiet it is. Was this always allowed?" },
        "ash.realm": { id: "warden.ash.realm", name: "The Volcanic Plate Knight",
            before: "One more night, I was told. I have held one more night. I have held all of them.",
            phase: "I have held since the first crack. I can hold against you.",
            fall: "You have it? You are sure? Then I will let go." },
    },

    /**
     * The six waits. A Warden sleeps until the rider is strong enough; the
     * chapter fills that wait with three deeds, and the third always wakes it.
     * tracker <= 60 with a two-figure level.
     */
    chapters: {
        "cold.5": { id: "chapter.cold.5", title: "What the Ice Kept",
            tracker: "The Icewall sleeps until you are level {level}.",
            open: ["The Icewall will not rise for a stranger. Let the Cold learn your name first.",
                "There are things near here I would like you to see."],
            close: ["It has heard enough. Listen. The ice is moving."] },
        "cold.7": { id: "chapter.cold.7", title: "The Mason's Road",
            tracker: "The Shrinebreaker works on until you are level {level}.",
            open: ["The Shrinebreaker was a mason. It does not look up from its work for anyone.",
                "Go and be someone it has to look at."],
            close: ["The hammering has stopped. It is looking for you."] },
        "sand.3": { id: "chapter.sand.3", title: "A Toll for the Gate",
            tracker: "The Gatekeeper will not see you before level {level}.",
            open: ["The Gatekeeper still asks a toll, and we have nothing he would take.",
                "The dunes are full of things people meant to come back for."],
            close: ["That will do. He used to let people through for less."] },
        "sand.5": { id: "chapter.sand.5", title: "The Old Command",
            tracker: "The Warden meets no one below level {level}.",
            open: ["He will only cross blades with someone he could have marched beside.",
                "So do what his soldiers did. Walk the roads, and clear them."],
            close: ["He has seen you. He is telling them all to stand."] },
        "ash.3": { id: "chapter.ash.3", title: "Something Brighter",
            tracker: "The Guardian sees only fire. Reach level {level}.",
            open: ["The Guardian looks at nothing but the fire. You will have to burn brighter.",
                "And there are things on this shard I have not told you. You may as well find them."],
            close: ["It has turned round. I think it takes you for fuel."] },
        "ash.5": { id: "chapter.ash.5", title: "Before the Last",
            tracker: "He will not feel you before level {level}.",
            open: ["Not yet. He has held this land up since it broke. He would not even feel you.",
                "Take a little longer. I do not mind. I would like a little longer."],
            close: ["That was the last of the waiting. Come. He is so tired."] },
    },

    /** What a deed is called in the tracker, and on the compass. */
    deedNames: {
        cache: "Open the cache by the {name}",
        shrine: "Wake the {name}",
        trial: "Ride the trial: {name}",
        bounty: "Hunt {name}",
        cacheLabel: "Relic cache",
    },

    /** The Echo on a deed done, anywhere, chapter or not. */
    deeds: {
        cache: {
            cold: ["Someone packed that away, sure they would be back for it.",
                "A rider's hoard. Take it. They would want it moving.",
                "Wake Glass remembers who carved it. That one was in a hurry.",
                "There is a note in with it. It says: mine, hands off. I am sure he would make an exception.",
                "Somebody buried that with a mitten on top, so they would know the spot. The mitten did not help."],
            sand: ["Traders buried their best when the gate closed. Only until spring, they said.",
                "Look how carefully it was wrapped. People always think they are coming back.",
                "The Sand gives things up, if you ask it gently.",
                "A spice box. Smell it. No, I suppose it has been too long. It was cinnamon.",
                "That was hidden from a husband, I think. She wrote him a very fair note about it."],
            ash: ["The smiths hid what they could before the crack. It was not much.",
                "Someone made that by hand, and whistled while they did it. I remember the whistling.",
                "Keep it. Nothing on this shard should be left to burn.",
                "That was a wedding gift. The card says: for when the work is done.",
                "An apprentice piece. Look, the corner is wrong. He kept it anyway. I like him."],
        },
        trial: {
            "trial.cold.1": "That is the line we taught the children. You took it faster.",
            "trial.cold.2": "I fell off that crest more times than I ever admitted.",
            "trial.cold.3": "The oldest line there is. For a moment I could hear the others behind you.",
            "trial.sand.1": "They raced down those pillars on feast days. The losers swept the steps.",
            "trial.sand.2": "Whatever those ribs belonged to, it would have liked you.",
            "trial.sand.3": "The couriers would have given you a cloak for that.",
            "trial.ash.1": "Those columns were old when the smiths came. Nobody ever rode them that close.",
            "trial.ash.2": "I rode that line the night before it all broke. I was not half as careful.",
            "trial.ash.3": "All the way round. I never finished it. I am glad I got to see it done.",
        },
        bounty: {
            "bounty.cold.1": "It was only ever hungry. It is not hungry now.",
            "bounty.cold.2": "Every rider who comes after you is safe from that one.",
            "bounty.cold.3": "Three winters it carried that ice. Someone should have told it about spring.",
            "bounty.sand.1": "He is not laughing now. I thought I would enjoy that more.",
            "bounty.sand.2": "The ledgers are closed. Nobody owes anything any more.",
            "bounty.sand.3": "Relieved, at last. I said the words for him. I hope he heard.",
            "bounty.ash.1": "You were faster. I never doubted it. I doubted it a little.",
            "bounty.ash.2": "She waited so long for one mistake. You did not make it.",
            "bounty.ash.3": "There. Something on this shard is finally cool enough to touch.",
        },
    },

    /** What the Echo says after an inscription is read. The other shards are
     *  its own words already. */
    loreEchoes: {
        "lore.cold.2": "We made every child learn that one. I can still hear them getting it wrong.",
        "lore.cold.6": "I cut those letters. The last word is crooked. My hands were cold.",
        "lore.cold.8": "Light it, and ride for the next. I kept to that until there was no next.",
        "lore.cold.11": "That was our vow. I kept half of it.",
        "lore.sand.2": "Until the world no longer needs me. We never told them when that would be.",
        "lore.sand.4": "He was so proud of that stone. He pretended not to read it as he passed.",
        "lore.sand.11": "Nobody ordered him to write that. Nobody was there to read it.",
        "lore.ash.2": "We meant it kindly. I would like someone to know that.",
        "lore.ash.5": "The order was one line. It carved the second one itself.",
        "lore.ash.11": "You were going to find that sooner or later. I wrote it for someone braver than me.",
    },

    /** Said once each on a long quiet ride, in order. */
    rides: {
        cold: ["There. Just ride. I had forgotten what it sounds like.",
            "You lean the way someone I knew used to lean. The name will not come.",
            "Do you hear that hum, under the snow? That is the old road.",
            "I was always cold, when I was alive. I would give a great deal to be cold.",
                "We used to sing to keep the pace. I had the worst voice on the Shelf. Ask anyone. Well.",
                "There were inns along here. One of them had a bear. It was not tame, it only liked soup.",
                "You do not talk much. That is all right. I have been saving it up.",
                "When you ride like that I can almost feel the wind on the side that used to be my face."],
        sand: ["I keep remembering people. There were so many of them here.",
            "The Wardens used to sing on the wall at night. Badly.",
            "I told them it was an honour. I think I even meant it.",
            "If I go quiet, I am only listening for them.",
                "There was a baker by the east lamp who gave the watch their bread for free. He said it was protection.",
                "They had forty words for wind here, and only one for sorry. They used it a lot.",
                "Every Warden I chose had someone to go home to. I thought that would make them careful. It only made them lonely.",
                "I asked the Warden of the Gate if he was afraid. He said, only of paperwork."],
        ash: ["You have been patient with me. I have not told you everything.",
            "It was my wake that fed the Furnace. You should know whose road you ride.",
            "I can feel myself getting thinner. It does not hurt.",
            "If there is an after, I hope it has snow in it.",
                "We toasted it, you know. The night we lit it. I made a speech. I would give anything not to remember the speech.",
                "People told me to stop. I remember thinking how tired they must be, to be so wrong.",
                "If you meet anyone who asks what I was like, say that I could ride. Start with that.",
                "I used to be afraid of being forgotten. Now I think that forgotten is only another word for finished."],
    },

    /** After a fall, back at the stone. */
    returns: ["The stone caught you. It always will.",
        "Get your breath. It will still be there.",
        "Falling is most of riding. Ask anyone. Ask me.",
        "That looked worse than it was. No, I am lying. It looked exactly as bad as it was.",
        "You are allowed to be angry with it. I always was.",
        "I kept your place. Nothing has moved. It is all still waiting to be hit.",
        "Try it from the other side. That is not wisdom, it is only what I would do next."],

    /** One plain line on what each spell does, in every realm. */
    spells: {
        bolt: { id: "spell.bolt", text: "Quick, and free. Hold it to keep throwing." },
        arc: { id: "spell.arc", name: "Frost Arc", text: "A wide cut that hits everything in front of you." },
        wave: { id: "spell.wave", text: "Rolls out ahead of you and throws foes back." },
        bloom: { id: "spell.bloom", text: "Bursts under a foe, and slows what it does not break." },
        spikes: { id: "spell.spikes", text: "Stuns what it catches. The best way to break a guard." },
        vortex: { id: "spell.vortex", text: "Lifts everything near you, then flings it away." },
    },

    /** Lessons: shown when needed, gone when done (quests/teachSystem.js).
     *  [..] is drawn as a key; {hold} is "Hold" or "Press". */
    lessons: {
        move: { id: "lesson.move", text: "[{move}] to walk, [{look}] to look around" },
        run: { id: "lesson.run", text: "[{run}] to run. Once more to walk" },
        surf: { id: "lesson.surf", text: "{hold} [{surf}] to ride the ground like a wave" },
        leap: { id: "lesson.leap", text: "[{jump}] while you ride: leap off a crest and fly" },
        climb: { id: "lesson.climb", text: "Too steep to ride. {letgo} [{surf}] and climb on foot" },
        rest: { id: "lesson.rest", text: "Badly hurt. [{interact}] at a lit stone to rest and heal" },
        bolt: { id: "lesson.bolt", text: "[{bolt}] throws a bolt. Hold it to keep throwing" },
        arc: { id: "lesson.arc", text: "[{arc}] casts {spell}. It hits everything in front of you" },
        spell: { id: "lesson.spell", text: "Try [{key}], {spell}" },
        lock: { id: "lesson.lock", text: "[{lock}] keeps your eyes on one foe. [{target}] picks another" },
        dodge: { id: "lesson.dodge", text: "It is about to strike. [{dodge}] to dodge" },
        map: { id: "lesson.map", text: "[{map}] opens the map. Every stone is on it" },
        journal: { id: "lesson.journal", text: "[{journal}] opens the journal. What you find is kept there" },
    },

    /** QUEST §6 — one-time prompts, persisted by id in quest.hintsSeen. */
    hints: {
        "hint.surf": { id: "hint.surf", text: "Hold RMB to surf" },
        "hint.bolt": { id: "hint.bolt", text: "LMB — Bolt" },
        "hint.arc": { id: "hint.arc", text: "1 — Frost Arc" },
        "hint.journal": { id: "hint.journal", text: "J — Journal, M — Map, E — Interact" },
    },

    /** Tracker lines that are not a step's own (all <= 60). */
    trackers: {
        postGame: { id: "tracker.postGame", text: "The world is whole. Ride on." },
        underLevel: { id: "tracker.underLevel", text: "Grow stronger — reach level {level}" },
        /** Under a Warden's level: what to do about it, nearest thing first. */
        growCache: { id: "tracker.growCache", text: "Reach level {level} — a relic cache lies near" },
        growTrial: { id: "tracker.growTrial", text: "Reach level {level} — ride a Wake Trial for gold" },
        growBounty: { id: "tracker.growBounty", text: "Reach level {level} — claim a bounty" },
        bountyLastSeen: { id: "tracker.bountyLastSeen", text: "Last seen near the {place}" },
    },

    /** QUEST §7 — the fixed UI words. Labels only; layout is the UI lane's. */
    ui: {
        speaker: "The Echo",
        toasts: {
            questComplete: "Quest Complete — {title}",
            shrineAwakened: "Shrine Awakened",
            relicFound: "Relic Found",
            loreFound: "Lore Shard Found",
            chronicle: "Chronicle Unlocked",
            bountyClaimed: "Bounty Claimed — {name}",
            trialMedal: "{medal} Medal — {name}",
            wakeGlass: "+{amount} Wake Glass",
            boonChosen: "Boon Chosen — {name}",
            artChosen: "Art Learned — {name}",
            deedDone: "Done — {have} of {need}",
        },
        /** The level card (ui/storyCards.js). */
        level: { kick: "Level {level}", spell: "New spell", stronger: "You are stronger",
            strongerText: "More life, more mana, harder blows.",
            art: "An Art is waiting", artText: "Choose how {name} changes. Any shrine will keep the choice for you.",
            learned: "Art learned", press: "Press [{key}]" },
        lore: { kick: "Lore shard {n} of {of}", keep: "Kept in your journal [{journal}]" },
        journalTabs: { main: "Main", side: "Side", lore: "Lore", stats: "Stats" },
        shrineMenu: { rest: "Rest", travel: "Travel", boons: "Boons",
            relics: "Relics", shop: "Shop", chronicle: "Chronicle",
            arts: "Arts", undertow: "Undertow" },
        side: {
            main: "Main quest",
            caches: "Relic caches found {found}/{total}",
            trials: "Wake Trials",
            bounties: "Bounties",
        },
        /** Save `trials.<id>.medal` 1..3 -> medals[medal - 1]; 0 = none yet. */
        medals: ["Bronze", "Silver", "Gold"],
        currency: "Wake Glass",
        locked: "???",
    },

    /** QUEST §9 — "Mend the Drift". */
    ending: {
        id: "ending",
        echo: ENDING_ECHO,
        card: "The Drift is mended.",
        playerTitle: "Wakecaster",
        credits: [
            { id: "credits.title", heading: "DRIFTWAKE", lines: [
                "A ForgeFlow Games production",
            ] },
            { id: "credits.team", heading: "Made by", lines: [
                "ForgeFlow Games",
            ] },
            { id: "credits.systems", heading: "The world and its systems", lines: [
                "Terrain, snow shading and live snow deformation",
                "The breaking-wave surf wake and its spray",
                "Sky, atmosphere, weather and light",
                "The Wakecaster's spells, from the Frost Arc to the Great Vortex",
                "Three realms: the Rime Shelf, the Sundered Gate and the Volcanic Plate",
                "Twenty-one shrines, forty-five landmarks and three wonders",
                "The enemy roster, the pack director and six Warden fights",
                "Progression, boons, relics, Wake Glass and Driftmarks",
                "Quests, relic caches, Wake Trials, bounties and lore",
                "Sound, voices and music",
            ] },
            { id: "credits.upstream", heading: "Built on SNOWFLOW", lines: [
                "A real-time snow rendering tech demo by Maksymilian Dendura",
                "Released under the MIT Licence",
            ] },
            { id: "credits.fx", heading: "Spell effect techniques", lines: [
                "Adapted from LinearAbiltyCastingThreeJS by mohamedachrefelouafi",
                "Released under the MIT Licence",
                "Shockwave rings, burst shells, telegraph and cast rings, the frost-arc decal",
            ] },
            { id: "credits.engine", heading: "Engine", lines: [
                "three.js r172, MIT Licence",
            ] },
            { id: "credits.art", heading: "Models", lines: [
                "Hero and enemy models generated with Meshy",
                "The Echo, Sera, Idris and Maren: from the Universal Base Characters",
                "and Modular Character Outfits by Quaternius, CC0",
            ] },
            { id: "credits.letters", heading: "Letters", lines: [
                "Cinzel, by the Cinzel Project Authors (SIL Open Font License)",
                "Barlow Condensed, by the Barlow Project Authors (SIL Open Font License)",
                "Driftwake Cut is a changed Cinzel",
            ] },
            { id: "credits.sound", heading: "Sound", lines: [
                "Kenney — Impact Sounds, RPG Audio, Sci-fi Sounds, CC0",
                "lentikula — Spell Impacts, CC0",
                "untamedpixels — 150 Combat Sound Effects, CC0",
                "Sonniss — #GameAudioGDC 2024 bundle",
            ] },
            { id: "credits.music", heading: "Music", lines: [
                "“Hollow Wave” by Forge Flow Labs",
            ] },
            { id: "credits.thanks", heading: "And you", lines: [
                "Thank you for riding, Wakecaster.",
            ] },
        ],
    },
};

/* ------------------------------------------------------------------ *
 * Freeze, once, all the way down — the "single frozen object" contract.
 * ------------------------------------------------------------------ */

(function deepFreeze(o) {
    Object.freeze(o);
    for (const k of Object.keys(o)) {
        const v = o[k];
        if (v && typeof v === "object" && !Object.isFrozen(v)) deepFreeze(v);
    }
})(STORY);
