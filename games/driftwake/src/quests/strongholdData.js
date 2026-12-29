/**
 * THE EIGHTEEN STRONGHOLDS [M10 MISSION]: what holds each ring anchor, and the
 * one thing it asks for that no other does. Rules in world/strongholds.js.
 *
 * `order` is the way round the ring that the mission proposes; any of them may
 * be taken at any time. A `phase` is done when its `op` is done AND its waves
 * are beaten. Waves are written short: "f6 r2" = six of kind f and two of r.
 *
 *   op      gate chains bell rite cages nests torches ledges keep embers engines twins hold: own ops
 *           chase carry vents loop: an activity of quests/journeysActs.js at the anchor
 *   what    said while the op is open (60 characters at most)
 *   chief   the captain's name, one to a stronghold: he fell once, and does not come back
 *   captain a unit key; he comes when the waves of his phase are beaten
 */
export const UNITS = Object.freeze({
    cold: { f: "rimeImp", r: "hoarfrostSprite", l: "frostStalker", c: "rimeboundCultist", s: "rimeSkierRaider", g: "glassRevenant", h: "hailPlateGuard" },
    sand: { f: "duneImp", r: "dustMage", l: "dustStalker", c: "scourScout", s: "windscourBandit", g: "scorpionHusk", h: "sandMummy" },
    ash: { f: "cinderImp", r: "smokeMage", l: "sootStalker", c: "sootAssassin", s: "scorchRaider", g: "scorchRaider", h: "cinderSentinel" },
});

export const LANDS = Object.freeze({
    cold: { chapter: 1, title: "The Cold", line: "Seven anchors hold this land. The Wardens have six of them.", tint: "#a8dcf5" },
    sand: { chapter: 2, title: "The Sand", line: "The Wardens here swore to guard these anchors. Now they starve them.", tint: "#f0c987" },
    ash: { chapter: 3, title: "The Ash", line: "The last seven. The Furnace is drinking from every one.", tint: "#ff9d78" },
});

export const HOLDS = Object.freeze({
    cold: {
        order: ["shrine_e", "shrine_ne", "shrine_nw", "shrine_w", "shrine_sw", "shrine_se"],
        shrine_e: {
            name: "Rimefast", chief: "Hroth Who Shut the Gate", twist: "gate", title: "Break the gate at Rimefast",
            why: "Imps walled in the nearest anchor. It is the weakest hold they have.",
            say: "They built a gate. Nobody told them about surfing. Hit it fast.",
            phases: [
                { op: "gate", what: "Surf into the ice gate at full speed" },
                { waves: ["f7", "f7 r2"], captain: "rimeSkierRaider" },
            ],
            gift: { name: "Rimefast's Wind", desc: "You surf 3% faster", fx: { surfSpeed: 1.03 } },
        },
        shrine_ne: {
            name: "Hoarlight", chief: "Old Splinter", twist: "chains", title: "Cut Hoarlight loose",
            why: "Three ice pillars chain this anchor down.",
            say: "I set this stone with my own hands. Shoot the pillars. Bring it back.",
            phases: [
                { op: "chains", what: "Shoot the chain pillars until they fall", waves: ["f7 r2", "f5 l2", "f7 r2"] },
                { captain: "glacierBrute", waves: ["f3"] },
            ],
            gift: { name: "Hoarlight's Edge", desc: "Your spells hit 6% harder", fx: { dmgAll: 1.06 } },
        },
        shrine_nw: {
            name: "Palewind", chief: "The Ninth Lantern", twist: "bell", title: "Silence the bell at Palewind",
            why: "Its bell calls the Drift from miles around. It will not stop ringing.",
            say: "Every time that bell rings, more come. Shoot the bell first.",
            phases: [
                { op: "bell", what: "Shoot the bell. Each ring calls more of them", waves: ["f8 l1", "f7 r2 l1"] },
                { captain: "blizzardAssassin", waves: ["f4 l2"] },
            ],
            gift: { name: "Palewind's Breath", desc: "Mana returns 12% faster", fx: { manaRegen: 1.12 } },
        },
        shrine_w: {
            name: "Deepdrift", chief: "Brannoch the Quiet", twist: "rite", title: "Stop the rite at Deepdrift",
            why: "Four cultists are singing the anchor to death.",
            say: "They are nearly through the verse. Break the circle before they finish.",
            phases: [
                { waves: ["f8 r2"] },
                { op: "rite", what: "Strike down the four singers before the rite ends", waves: ["f7 l2"] },
                { captain: "hailPlateGuard", waves: ["f4 r2"] },
            ],
            gift: { name: "Deepdrift's Calm", desc: "You carry 10% more mana", fx: { maxMana: 1.1 } },
        },
        shrine_sw: {
            name: "Sleetmoor", chief: "Ysmir Coldhand", twist: "thief", title: "Run down the thief of Sleetmoor",
            why: "The anchor's spark was stolen. Without it the stone stays dark.",
            say: "That one has the spark. It is quick. You are quicker.",
            phases: [
                { waves: ["f6 l2", "f4 s2"] },
                { op: "chase", act: { touches: 3 }, what: "Catch the thief on your board, three times", done: "You have the spark" },
                { captain: "rimeSkierRaider", waves: ["s3 f6"] },
            ],
            gift: { name: "Sleetmoor's Hurry", desc: "Spells are ready 6% sooner", fx: { cdMult: 0.94 } },
        },
        shrine_se: {
            name: "Brightfrost", chief: "Mother Hoar", twist: "cages", title: "Free the people of Brightfrost",
            why: "Five people are frozen in the yard. They came here for a wedding.",
            say: "They are alive in there. Ride through the ice. It breaks, they do not.",
            phases: [
                { op: "cages", what: "Surf through the ice to free the people inside", waves: ["f6 r2", "f5 l2"] },
                { captain: "glacierBrute", waves: ["f5 c2", "f4 r2"] },
            ],
            gift: { name: "Brightfrost's Vow", desc: "You have 8% more health", fx: { maxHp: 1.08 } },
        },
    },
    sand: {
        order: ["shrine_sw", "shrine_se", "shrine_e", "shrine_ne", "shrine_nw", "shrine_w"],
        shrine_sw: {
            name: "Scarab", chief: "Ishme the Unburied", twist: "nests", title: "Close the burrows at Scarab",
            why: "The old road under this anchor is full of scarabs, and they dig upward.",
            say: "They come up out of the road. Ride over each hole and cave it in.",
            phases: [
                { op: "nests", what: "Surf over each burrow to cave it in", waves: ["f9 g2"] },
                { captain: "scorpionHusk", waves: ["f8 g2", "g3 l2"] },
            ],
            gift: { name: "Scarab's Shell", desc: "You have 8% more health", fx: { maxHp: 1.08 } },
        },
        shrine_se: {
            name: "Longshadow", chief: "Sefu Longshadow", twist: "hold", title: "Take Longshadow and hold it",
            why: "It is lightly guarded. The Warden feels every anchor you wake, and he answers.",
            say: "That was too easy. He felt it. Stay by the anchor, they are all coming here.",
            phases: [
                { waves: ["f4 s2"] },
                { op: "hold", need: 55, what: "Stay by the anchor until it wakes", waves: ["f7 s2", "l2 f5", "s2 r2", "f7 s2"] },
                { captain: "duneBrute" },
            ],
            gift: { name: "Longshadow's Patience", desc: "Mana returns 12% faster", fx: { manaRegen: 1.12 } },
        },
        shrine_e: {
            name: "Brasswell", chief: "The Brass Reeve", twist: "torches", title: "Light the watch at Brasswell",
            why: "The gate-watch lit four fires here every dusk. The anchor waits for them.",
            say: "Four fires, all burning at once. The wind takes them, so do not stop to admire one.",
            phases: [
                { waves: ["f6 r2"] },
                { op: "torches", need: 26, what: "Surf past all four fire bowls before the first dies", waves: ["s3 f3"] },
                { captain: "duneSentinel", waves: ["f5 r2", "s3 l2"] },
            ],
            gift: { name: "Brasswell's Watch", desc: "Your bolts fly 12% further", fx: { boltRange: 1.12 } },
        },
        shrine_ne: {
            name: "Sunward", chief: "Khatun Redveil", twist: "duel", title: "Answer the champion of Sunward",
            why: "Wardens swore their oaths here. Its champion still fights alone, by the old rule.",
            say: "No crowd this time. He wants it fair. I would not promise him the same.",
            phases: [
                { captain: "boneKnight", duel: true, what: "Beat the champion in single combat" },
                { waves: ["s4 f7", "l3 r2 s3"], what: "They broke the oath. Defeat them all" },
            ],
            gift: { name: "Sunward's Oath", desc: "Your spells hit 6% harder", fx: { dmgAll: 1.06 } },
        },
        shrine_nw: {
            name: "Oathsand", chief: "The Brothers of Oathsand", twist: "twins", title: "Break the brothers of Oathsand",
            why: "Two brothers swore that neither would fall alone. It is still true.",
            say: "One gets up while the other stands. Wear both down, then finish them together.",
            phases: [
                { waves: ["f9 l2", "s3 r2"] },
                { op: "twins", unit: "duneBrute", need: 14, what: "Fell both brothers within 14 seconds", waves: ["f6 r1"] },
            ],
            gift: { name: "Oathsand's Bond", desc: "Heavy blows hurt you 10% less", fx: { heavyTaken: 0.9 } },
        },
        shrine_w: {
            name: "Dunewatch", chief: "The Tallyman", twist: "ledges", title: "Blind the lookouts of Dunewatch",
            why: "Lookouts on the walls call down fire on anyone who crosses the sand.",
            say: "They have seen you. Keep moving, and shoot them off the walls.",
            phases: [
                { op: "ledges", what: "Keep moving. Shoot the fire bowls on the walls", waves: ["f5 s2", "f5 c2"] },
                { captain: "hourglassAutomaton", waves: ["s3 r2", "l3 f4"] },
            ],
            gift: { name: "Dunewatch's Eye", desc: "Spells are ready 6% sooner", fx: { cdMult: 0.94 } },
        },
    },
    ash: {
        order: ["shrine_nw", "shrine_ne", "shrine_e", "shrine_se", "shrine_sw", "shrine_w"],
        shrine_nw: {
            name: "Cinderhold", chief: "Vharok Cinderjaw", twist: "vents", title: "Choke the vents of Cinderhold",
            why: "The Furnace drinks from this anchor through its vents.",
            say: "Hear it swallow? Ride over the vents and shut its throat.",
            phases: [
                { waves: ["f9 s2"] },
                { op: "vents", act: { n: 5, field: 25 }, what: "Surf over each vent before it bursts", more: "More vents are opening. Shut these too" },
                { captain: "slagBrute", waves: ["f6 r2", "s3 l2"] },
            ],
            gift: { name: "Cinderhold's Quiet", desc: "You carry 10% more mana", fx: { maxMana: 1.1 } },
        },
        shrine_ne: {
            name: "Slagreach", chief: "Dame Slag", twist: "engines", title: "Wreck the engines of Slagreach",
            why: "Three engines feed the anchor to the Furnace, each with its own crew.",
            say: "Smiths built those to last. Kill the crew, then hit the engine at full speed.",
            phases: [
                { op: "engines", what: "Clear each engine's crew, then ram the engine" },
                { captain: "slagBrute", waves: ["s4 f6", "r2 l3"] },
            ],
            gift: { name: "Slagreach's Weight", desc: "Your spells hit 6% harder", fx: { dmgAll: 1.06 } },
        },
        shrine_e: {
            name: "Emberfall", chief: "Orrin Halfburned", twist: "embers", title: "Catch the embers of Emberfall",
            why: "The anchor burst. Its fire is falling back to the ground, a piece at a time.",
            say: "Look up. Those are pieces of it. Catch them before they go cold.",
            phases: [
                { waves: ["f6 s2"] },
                { op: "embers", need: 7, what: "Surf to each ember where it falls, before it cools", waves: ["l3 f5", "s3 f4"] },
                { captain: "scorchWarden", waves: ["f7 r2"] },
            ],
            gift: { name: "Emberfall's Spark", desc: "Your wave hits 15% harder", fx: { waveDmg: 1.15 } },
        },
        shrine_w: {
            name: "Blackglass", chief: "Sister Clinker", twist: "loop", title: "Bind the lights of Blackglass",
            why: "The Echo's old road of light broke up here, and its pieces lead riders astray.",
            say: "I made those lights. Draw your wake around them, all the way round. They will remember.",
            phases: [
                { waves: ["f7 l2", "s3 r2"] },
                { op: "loop", act: { n: 4, field: 26 }, what: "Draw a closed wake around the drifting lights" },
                { captain: "sootAssassin", waves: ["c2 f5", "l3 s2"] },
            ],
            gift: { name: "Blackglass Road", desc: "You surf 3% faster", fx: { surfSpeed: 1.03 } },
        },
        shrine_sw: {
            name: "Ashen", chief: "The Bellows King", twist: "keep", title: "Keep the fires of Ashen alive",
            why: "Ash smothers everything here. Four fires must burn until the anchor catches.",
            say: "The ash is falling on the fires. Keep them all lit. I will do the rest, slowly.",
            phases: [
                { waves: ["f6 s2", "l3 f3"] },
                { op: "keep", need: 60, what: "Keep all four fires burning. Ride past to feed them", waves: ["f6 r1", "s3 f3", "l3 f3"] },
                { captain: "cinderSentinel", waves: ["s3 r2"] },
            ],
            gift: { name: "Ashen's Warmth", desc: "You have 8% more health", fx: { maxHp: 1.08 } },
        },
        shrine_se: {
            name: "Last Light", chief: "The Last Stoker", twist: "carry", title: "Carry fire to Last Light",
            why: "There is no fire left in this anchor. It has to come from one you freed.",
            say: "Take it from the last stone you lit. It lives on speed. So do you.",
            phases: [
                { op: "carry", act: {}, what: "Carry the flame to the anchor. Do not slow down" },
                { waves: ["f7 s3", "l3 r3", "s4 f4"] },
                { captain: "scorchWarden", waves: ["c2 r2 f4"] },
            ],
            gift: { name: "Last Light's Flame", desc: "Mana returns 12% faster", fx: { manaRegen: 1.12 } },
        },
    },
});

/** "f6 r2" -> [["rimeImp", 6], ["hoarfrostSprite", 2]] */
export function wave(realm, s) {
    return s.split(" ").map((q) => [UNITS[realm][q[0]], +q.slice(1)]);
}
/** All of a stronghold's foes that come in waves, and its captains. */
export function sizeOf(realm, id) {
    let n = 0;
    for (const p of HOLDS[realm][id].phases) { for (const w of p.waves || []) for (const q of wave(realm, w)) n += q[1]; if (p.captain) n++; }
    return n;
}
for (const r in HOLDS) for (const id of HOLDS[r].order) {
    const h = HOLDS[r][id];
    if (h.title.length > 40 || h.phases.some((p) => p.what && p.what.length > 60)) throw new Error("strongholdData: too long, " + r + " " + id);
}
