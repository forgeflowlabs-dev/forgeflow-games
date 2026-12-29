/**
 * WORDS FOR THE SCENES [M8 SCENES]. Same rules as quests/storyText.js: short,
 * concrete, spoken by someone. "" as the speaker = a voice not yet met.
 *
 * What each of the fallen carries: Sera rode ahead and never looked back.
 * Idris could have saved himself and stopped. Maren asked what the Furnace
 * would eat, and is still waiting for the Echo to answer.
 */

export const SPEAKER = {
    echo: "The Echo", sera: "Sera", idris: "Idris", maren: "Maren",
};

export const SCENE_TEXT = {
    opening: {
        whole: "This was one world. We rode it from end to end.",
        names: "Sera in front. Idris. Maren. And me.",
        breaks: "Then it broke.",
        apart: "The lands pulled away, and the Drift ran in between.",
        rode: "We rode out to hold them together. Hundreds of us.",
        none: "None of us came home.",
        wakes: "Wait.",
        rides: "Someone is still riding.",
        ask: "Three of them are still out there. Help me find them.",
        first: "But first the anchors. Take them back from the Wardens.",
    },
    arrive: {
        sand: { place: "The Sundered Gate", under: "Sand", lines: [
            "This gate stood open to every land. You could smell bread from the ridge.",
            "Now look what it is keeping.",
        ] },
        ash: { place: "The Volcanic Plate", under: "Ash", lines: [
            "That is the Furnace. You could see it from every land, once.",
            "Stay close to me here. I have not told you everything.",
        ] },
    },
    meet: {
        sera: { under: "Wakecaster of the Cold", lines: [
            ["sera", "You are warm. I had forgotten that about people."],
            ["sera", "I am Sera. I always rode in front. It felt like winning."],
            ["sera", "When the ice opened I turned to warn the others. They were too far back to hear."],
            ["echo", "I should have called you in."],
            ["sera", "You did. I was too far ahead to hear it."],
            ["sera", "Look behind you now and then, rider. That is all I learned."],
        ] },
        idris: { under: "Wakecaster of the Sand", lines: [
            ["idris", "Sit, if you like. Everyone who gets this far is tired."],
            ["idris", "I am Idris. I came to this gate with forty people walking behind me."],
            ["idris", "It was closing. Alone, I would have made it through."],
            ["echo", "You never told me you stopped."],
            ["idris", "You never asked who they were. I still know all forty names."],
            ["idris", "Learn some names, rider. It makes the road mean something."],
        ] },
        maren: { under: "Wakecaster of the Ash", lines: [
            ["maren", "There is snow on your boots. So it is still falling somewhere."],
            ["maren", "I am Maren. My mother struck the first rivet in that Furnace."],
            ["maren", "Everyone sang when they lit it. I asked what it was going to eat."],
            ["echo", "I heard you ask."],
            ["maren", "You heard, and you kept singing."],
            ["maren", "Make it tell you the whole of it, rider. Then finish what we could not."],
        ] },
    },
};
