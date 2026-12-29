/** Words of the one mission [M10 MISSION]. Plain, short, and said once. */
export const CHAPTER_KEYS = Object.freeze(["cold", "sand", "ash"]);

/** Said by the Echo when a run is loaded into a land where nothing has been taken yet (a new land is opened by echo.<land>.1). */
export const CHAPTER_SAY = Object.freeze({
    cold: ["Seven anchors hold this land together. The Wardens turned on them, and garrisoned six.",
        "Take them back, one at a time. Rimefast is closest. See the dark storm standing there? That is the place."],
    sand: ["Seven anchors here too, and a storm standing over each that is held.",
        "The old road runs under Scarab. Start there, before what lives in it gets out."],
    ash: ["This is the last land. The Furnace drinks from every anchor it can reach.",
        "Cinderhold feeds it most. Shut that one first, and it will notice us."],
});

export const START = Object.freeze({
    cold: { title: "Take back the seven anchors", why: "They hold the land together. The Wardens hold them.", what: "Touch the first anchor" },
    sand: { title: "Take back the anchors of the Sand", why: "The gate-watch swore to guard them, then turned.", what: "Touch the first anchor" },
    ash: { title: "Take back the last seven anchors", why: "The Furnace is drinking them dry.", what: "Touch the first anchor" },
});

export const WARDEN = Object.freeze({
    mini: { why: "Three anchors are free, and that woke a Warden.", ride: "Ride to the Warden's arena", fight: "Beat the Warden" },
    realm: { why: "Every anchor is free. The one who took them is coming.", ride: "Ride to the last Warden here", fight: "Beat the Warden" },
});

export const SAY = Object.freeze({
    ride: "Ride to ",
    surf: "Hold the right mouse button and ride to ",
    kills: "Defeat the Drift in your way",
    free: " is free",
    more: "You need to be stronger for the Warden. Take another anchor",
    portal: { why: "This land holds again. The next one is still breaking.", what: "Step through the portal" },
    end: { why: "Every anchor is awake. One thing is left to do.", what: "Ride to the First Stone and touch it" },
    story: "Someone who rode with the Echo is still out here.",
    done: { title: "The world holds", why: "All the anchors are yours.", what: "Ride where you like" },
});

/**
 * The things beside the road. None is drawn on the land or the map until it has
 * been spoken of; each is spoken of once, when this many ring anchors are free.
 */
export const OFFERS = Object.freeze({
    lines: { at: 1, say: "See the lines of light on the ground now? Ride along one and it will throw you forward. They are quick roads, nothing more." },
    caches: { at: 2, say: "With the storm gone I can feel old caches in the snow. Open one if you pass it. The things inside will help you." },
    trials: { at: 3, say: "Riders used to race here. If you want to, there is a post at the start of each course. It will tell you the prize." },
    bounties: { at: 4, say: "Some of the Drift have names now. Hunt one if you like a hard fight. They pay well." },
});
