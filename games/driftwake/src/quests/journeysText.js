/**
 * THE THREE JOURNEYS: WORDS AND SHAPE (lane CAMPAIGN). Pure data, frozen.
 *
 * Three Wakecasters who rode out along the Drift and never came home. Each did
 * one small, kind, wrong thing on the night the world broke, and together those
 * three things are why the Wardens turned:
 *   Sera   carried the Echo's order ("Hold. No one is coming.") and could not
 *          say it. She told them help was on its way. They waited for it.
 *   Idris  brought forty people to the gate. Thirty were through when the
 *          ground went. He called "all in", so the Warden would close it and
 *          save the thirty. The Warden had shut out ten, and was never told.
 *   Maren  knew the Furnace was eating the anchors. She told the Echo. The Echo
 *          asked for one more night, and she kept quiet.
 * The Drift never had to lie to a Warden. It only had to wait.
 *
 * VOICES. Sera: quick, joking, runs on, never quite finishes. Idris: short,
 * formal, counts everything. Maren: blunt, a smith, cross because she cares.
 * The Echo stays spare. Nobody says more than three lines at a time, and only
 * one short line while the rider is busy (`during`, `trouble`).
 *
 * They are met in a staged scene (cinema/sceneText.js: Sera rode in front,
 * Idris and his forty, Maren who asked what the Furnace would eat); part one's
 * `close` follows on from it, and `alone` is for a rider who gets no scene.
 *
 * A PART: {id, kind, title <= 40, tracker <= 60, at: places, open, during,
 *   trouble, close}. `open` is said as the part begins, `close` as it ends.
 *   kind   meet | ride | carry | chase | hold | cut | choice (journeysActs.js)
 * A choice's `later`: said by that rider when the realm's own Warden falls
 * after it (`warden`), and once more on the next shard (`on`).
 *   at     landmark types, stop by stop. The first of a journey is the one
 *          nearest the realm's first stone; each next one is the nearest of its
 *          type from the stop before (Journeys.places), so a changed map still
 *          gives rides of a sensible length
 */

const J = {
    cold: {
        id: "sera", realm: "cold", name: "Sera", title: "The Last Post", tint: "#c9bcff",
        who: "Post rider of the Rime Shelf. The fastest of us, and the first to say so.",
        after: "cold.5",
        call: ["There is someone else out there. By the Lost Keel, going round and round.",
            "I know that wake. I had stopped hoping to see it."],
        parts: [
            { id: "sera.1", kind: "meet", title: "Someone Else's Wake", tracker: "Find the rider near the Lost Keel.",
                at: ["lostKeel"],
                close: ["I was the post rider, did it tell you that? Nine posts, one night, never late.",
                    "I had one delivery left. It has been a slow... I want to say week?",
                    "Come on. If I stand still I forget things. Keep up and I will tell you."],
                alone: ["Oh! You have legs. And a shadow. You are alive, that is so rude of you.",
                    "Sera. Post rider. I had one delivery left, and then I think I died? It has been a slow week.",
                    "Come on. If I stand still I forget things. Keep up and I will tell you."] },
            { id: "sera.2", kind: "ride", title: "Keep Up", tracker: "Ride beside Sera. Stay close.",
                at: ["lostKeel", "firstWake"],
                open: ["Ready? I am going to pretend you said yes."],
                during: ["Lean into it. There you go. Who taught you, a fence?",
                    "There were nine posts on this road. I could do it in one night.",
                    "I had a letter. An important one. I kept the bag shut the whole way.",
                    "I did open it, though. Just the once."],
                trouble: ["You are miles back! I will go round again.", "Take your time. I have been dead for ages."],
                close: ["That is the First Wake up there. We all used to touch it for luck before a long run.",
                    "I was carrying a letter from the old one, the one in your stones. For the Wardens.",
                    "And I have lost it. Which is not a thing I do."] },
            { id: "sera.3", kind: "chase", title: "Undelivered", tracker: "Catch the letter before it gets away.",
                at: ["firstWake"],
                open: ["There! That bit of glass with the light in it! That is my letter! Get it, get it, get it!"],
                during: ["It always goes left. It is a very left sort of letter.", "You touched it! I saw you touch it! It is only shy.", "It is getting tired. So am I, watching you."],
                trouble: ["It is over there, having a lovely time without us."],
                close: ["You got it. Look, the seal is still broken. I had hoped I dreamed that part.",
                    "Do not read it yet. Please. Let me get us somewhere first.",
                    "There are riders waiting on this. They have been waiting such a long time."] },
            { id: "sera.4", kind: "carry", title: "Night Post", tracker: "Carry the lantern. Slow down and it fades.",
                at: ["firstWake", "leaningWatch", "waitingRiders"],
                open: ["Take my lantern. It runs on wind. Ride fast and it burns, dawdle and it dies.",
                    "First the Leaning Watch, then on to the Waiting Riders. That was always the last stop."],
                during: ["Good, it likes you. It never liked my brother.",
                    "The Icewall used to hold the pass open for me. It would hum so I could find it in the dark.",
                    "Every post I passed, they called down: any news? Any news, Sera?"],
                trouble: ["It has gone out. It does that. Come back round and pick it up."],
                close: ["Here they are. My lot. They sat down to wait for news and the snow got to them first.",
                    "I came past here that night. They asked me too."] },
            { id: "sera.5", kind: "hold", title: "The Last Stop", tracker: "Stay in the ring while Sera's light catches.",
                at: ["waitingRiders"],
                open: ["I want them to have a light when they hear it. Stay in the ring with me? Something is coming up the road."],
                during: ["Half of it lit. Do not dare leave now.", "Nearly. They would have liked you. They liked anyone loud."],
                trouble: ["The light needs you in the ring!"],
                close: ["There. Now I can say it. The letter was only one line. 'Hold. No one is coming.'",
                    "I could not say that to them. So I said: hold on, help is right behind me. I said it at all nine posts.",
                    "The Wardens waited for that help until they broke. I did that. Because I wanted them to smile."] },
            { id: "sera.6", kind: "choice", title: "What Sera Said", tracker: "Decide with Sera what the letter becomes.",
                at: ["waitingRiders"],
                ask: "Sera is holding out the letter. What should she do with it?",
                options: [
                    { id: "deliver", name: "Deliver it", effect: "Surf speed +5%",
                        say: "Read it out, all nine posts, late or not. They deserve the truth from someone who loved them.",
                        fx: { surfSpeed: 1.05 }, reward: "Sera's Pace",
                        after: ["All right. All right! Nine posts, one night. I will do it properly this time.",
                            "Race you to the end of it, friend. You will lose."],
                        echo: "I wrote that letter. She carried the shame of it for me, all this time.",
                        later: { who: "Sera", warden: ["I read it the letter, right before. It put the stone down to listen. I thought you should know that."], on: ["Post for you! From the Rime Shelf. It says: nine posts told, nobody shouted, one of them hugged me."] },
                        outcome: "She rode the nine posts again and read the letter out at every one.",
                        ending: "Sera rides ahead of us, calling the true news at every post.", moment: "ahead" },
                    { id: "keep", name: "Make it true", effect: "Mana regeneration +12%",
                        say: "Help was right behind her. It was only late. You are here now, so let the promise stand.",
                        fx: { manaRegen: 1.12 }, reward: "Sera's Lantern",
                        after: ["You mean it was not a lie. It was just a very, very slow delivery.",
                            "Then take the lantern. I am going to sit with them a while. I have never tried sitting."],
                        echo: "Help is right behind me. I would like to have been the one who said that.",
                        later: { who: "Sera", warden: ["It asked me if help had come. I pointed at you. I have never pointed at anything so hard."], on: ["The lantern is still lit, in case you wondered. I am still sitting. I am getting quite good at it."] },
                        outcome: "She sat down with the waiting riders and told them that you had come.",
                        ending: "Sera sits with her riders, and the lantern is lit. Help came.", moment: "home" },
                ] },
        ],
    },

    sand: {
        id: "idris", realm: "sand", name: "Idris", title: "The Roll of Forty", tint: "#f0c987",
        who: "He walked forty people to the gate on the last night. He still calls their names.",
        after: "sand.3",
        call: ["Someone is calling names, out by the Hundred Spears.",
            "That is Idris. In all the years I knew him, he never once raised his voice."],
        parts: [
            { id: "idris.1", kind: "meet", title: "The Man With the List", tracker: "Find who is calling by the Hundred Spears.",
                at: ["hundredSpears"],
                close: ["I call the roll each night. Forty names. Some answer, if there is a light to answer by.",
                    "Two lamps have gone out. My knees are not what they were. I also have no knees.",
                    "Will you ride for me?"],
                alone: ["Halt. State your name. It is not on my list. Then you are not late.",
                    "Idris. I brought forty people to this gate. I call their names each night.",
                    "They cannot answer in the dark, and two lamps have gone out. Will you ride for me?"] },
            { id: "idris.2", kind: "carry", title: "Lamps for the Forty", tracker: "Carry the flame to both lamps. Do not slow.",
                at: ["hundredSpears", "watchSpire", "drownedRoofs"],
                open: ["Carry it at the gallop. A flame carried at a walk is an insult to the flame."],
                during: ["Tamar. Yusef. Old Benn, and his goat. We counted the goat. He insisted.",
                    "First lamp. Twenty names have come home to it. I will call the rest.",
                    "Hadi. The twins. Little Rook, who carried everyone's water and drank none."],
                trouble: ["The flame is down. Go back for it. We always go back."],
                close: ["Both lamps. Thirty have answered. I count thirty.",
                    "I told you I brought forty. You did not ask. That was polite of you.",
                    "We will ride to the gate now. I would like someone beside me when I look at it."] },
            { id: "idris.3", kind: "ride", title: "In Column", tracker: "Ride beside Idris to the Sundered Gate.",
                at: ["drownedRoofs", "sunderedGate"],
                open: ["Keep to my left. The left is for friends."],
                during: ["That night the ground opened behind us. We were strung out over half a mile.",
                    "Thirty were through the gate. I was at the back, with the slow ones.",
                    "The Warden stood on the wall. He could not see past the dust. He called: Idris, are they in?"],
                trouble: ["You have dropped out of line. I will wait. I am good at it."],
                close: ["That is the gate. It was taller.",
                    "Ten are still out here, under the sand, tied to the road. Listen. That counting is not mine."] },
            { id: "idris.4", kind: "cut", title: "The Counting Rite", tracker: "Ride through every cord before the count ends.",
                at: ["sunderedGate"],
                open: ["The Drift has knotted cords round them. It counts, and at the end of the count it keeps them.",
                    "Break the cords. It will tie more. Ride straight through, and do not stop to fight."],
                during: ["One cut. It has lost its place.", "Four are free. It is tying again. So are we.", "Eight. Benn. Rook. I can see their faces. Again."],
                trouble: ["It reached the end and began again. So do we."],
                close: ["Ten. There they are. Rook is holding someone's hand. Of course he is.",
                    "They want to come in. Hold the gate with me."] },
            { id: "idris.5", kind: "hold", title: "Hold the Gate", tracker: "Stay in the ring. Hold until they are through.",
                at: ["sunderedGate"],
                open: ["Stand here. Nothing passes but them. This is the order I should have given."],
                during: ["Five are through. Hold.", "Nine. Hold. Hold for the last one."],
                trouble: ["Back to your post, rider!"],
                close: ["All through. Now I will say it. If he had kept the gate open, the ground would have taken the thirty too.",
                    "So when he called, are they in, I called back: all in. Close it. And he trusted me, and he closed it.",
                    "In the morning he found who he had shut out. Nobody told him why. He never trusted a living voice again."] },
            { id: "idris.6", kind: "choice", title: "The Last Line", tracker: "Decide with Idris how the roll should end.",
                at: ["sunderedGate"],
                ask: "Idris has the roll open at the last line. What is written there?",
                options: [
                    { id: "truth", name: "What he did", effect: "Max health +8%",
                        say: "Thirty in, ten out, and who gave the order. Read it aloud at the gate, so the Warden can finally hear it.",
                        fx: { maxHp: 1.08 }, reward: "The Honest Roll",
                        after: ["Thirty in. Ten out. The gate was closed on my word, and my word was false.",
                            "There. That is heavier than I expected. And yet I can stand up straight."],
                        echo: "The Warden would have forgiven him, if anyone had told him. That should have been me.",
                        later: { who: "Idris", warden: ["He heard the roll. He said: ten, then. I can carry ten. It was the not knowing that was heavy."], on: ["A word from the gate. It stands open, and I have stopped counting who goes through."] },
                        outcome: "He wrote down what he did, and read it out at the gate where the Warden stood.",
                        ending: "Idris stands at the open gate and calls all forty, and forty answer.", moment: "ahead" },
                    { id: "name", name: "His own name", effect: "Spell cooldowns -6%",
                        say: "He stood outside with the ten. That makes forty-one. Call him in, and let him answer.",
                        fx: { cdMult: 0.94 }, reward: "At Ease",
                        after: ["Idris. ...Present.",
                            "I had not thought of that. No one has called me in for a very long time. I believe I am off duty."],
                        echo: "He counted everyone but himself. We were all like that. It was not as noble as it sounds.",
                        later: { who: "Idris", warden: ["He asked who gave the order. I said: a tired man who has gone off duty. He said he knew the feeling."], on: ["I slept last night. I did not know that was still allowed. That is my whole report."] },
                        outcome: "You called his name after the others. He answered it, and closed the book.",
                        ending: "Idris has closed the book. The watch is over, and he is home.", moment: "home" },
                ] },
        ],
    },

    ash: {
        id: "maren", realm: "ash", name: "Maren", title: "One More Night", tint: "#ff9d78",
        who: "Smith and Wakecaster. The Echo taught her to ride. She taught it nothing, and says so.",
        after: "ash.3",
        call: ["Someone has lit a forge at the Ember Vent. There is only one person it could be.",
            "She may not want to see you. She will certainly not want to see me."],
        parts: [
            { id: "maren.1", kind: "meet", title: "Smoke Where There Was None", tracker: "See who has lit a forge at the Ember Vent.",
                at: ["emberVent"],
                close: ["You are still here. Good. I do not like repeating myself.",
                    "I have one job left. I had a good coal for it, and it has bolted.",
                    "Fetch it. Then we can talk about your friend in the stones."],
                alone: ["Do not hover. Either come in or let the heat stay where it is.",
                    "Maren. I made half the boards your lot rode off on. And I know whose voice you have in your pocket.",
                    "I am finishing one job. I had a good coal and it has bolted. Fetch it and we can talk."] },
            { id: "maren.2", kind: "chase", title: "A Coal With Ideas", tracker: "Run down the living coal.",
                at: ["emberVent"],
                open: ["There it goes. Cut it off, do not trail after it. You are not a dog."],
                during: ["Closer. It is burning itself out.", "It came off the Furnace, that one. It never learned to stop."],
                trouble: ["Well, it has not gone far. Neither have you."],
                close: ["Good hands. Keep it moving, it likes to be carried.",
                    "The old one taught me to ride, you know. Did it mention me? No. I thought not.",
                    "My anvil is past the basalt. Go."] },
            { id: "maren.3", kind: "carry", title: "Keep It Hot", tracker: "Carry the coal to the Cold Anvil. Do not slow.",
                at: ["emberVent", "basaltColonnade", "coldAnvil"],
                open: ["If it goes dull, you were too slow. It is not complicated."],
                during: ["My mother built the Furnace. I kept it. I had my ear to that wall every day for a year.",
                    "It should have hummed. It was swallowing. You learn the difference.",
                    "I weighed the light going in. I weighed it coming out. There was no coming out."],
                trouble: ["Dead cold. Pick it up. Try that again with some feeling."],
                close: ["Still red. All right, you are not useless.",
                    "I worked it out, you know. Weeks before. It was eating the anchors. Every light the Wardens kept.",
                    "Help me with this and I will tell you who I told."] },
            { id: "maren.4", kind: "hold", title: "The Last Piece of Work", tracker: "Stay in the ring while Maren works the coal.",
                at: ["coldAnvil"],
                open: ["I need two minutes at the anvil and no company. You are going to see to the company."],
                during: ["It is taking the shape. Keep them off me.", "One more heat. Hold your ground."],
                trouble: ["If you leave the ring, the heat leaves with you!"],
                close: ["Done. It is a wedge. For splitting things that should never have been joined.",
                    "I told my teacher. I said, it is eating them, stop it tonight. And my teacher said: one more night. Do not frighten the Wardens.",
                    "So I said nothing. I went and had my supper. That was the night."] },
            { id: "maren.5", kind: "cut", title: "Unmaking", tracker: "Cut every cord the Furnace still has. Be quick.",
                at: ["brokenFurnace"],
                open: ["It still has lines out. It is still feeding, off nothing. Use the wedge. Ride through every cord."],
                during: ["That was one. Listen to it choke.", "It has thrown out more. Good. Let it spend what it has.", "Last of them. I have wanted to do this for so long."],
                trouble: ["It has hold again. It is stubborn. I built it stubborn."],
                close: ["Listen. Nothing. That is what it should have sounded like, the whole time.",
                    "The Wardens found out from the stones. Not from us. They felt their lights go one by one, and nobody would say why.",
                    "The Drift only told them what we would not. And the old one is listening right now, being very quiet."] },
            { id: "maren.6", kind: "choice", title: "What Maren Is Owed", tracker: "Decide with Maren what to ask of the Echo.",
                at: ["brokenFurnace"],
                ask: "Maren looks past you, at the voice in the stones. What does she ask of it?",
                options: [
                    { id: "answer", name: "An answer", effect: "All damage +6%",
                        say: "Make the Echo say it, out loud, here, where it happened. No more nights.",
                        fx: { dmgAll: 1.06 }, reward: "Maren's Wedge",
                        after: ["You told me. You were right, and I was afraid, and I asked you to be quiet. The world broke of that, Maren.",
                            "...There it is. Was that so hard. You stupid old thing. Come here."],
                        afterWho: ["The Echo", "Maren"],
                        echo: "I have been carrying that sentence longer than I carried anything. Thank you for making me put it down.",
                        later: { who: "Maren", warden: ["You did right by him. He was only ever told half of anything. So was I. We are done with that now."], on: ["The old one and I are on speaking terms. Mostly I speak. Go and finish it, rider."] },
                        outcome: "The Echo said it aloud, where it happened. Maren had waited a long time to hear it.",
                        ending: "Maren walks beside me. I told her the truth, and she stayed.", moment: "ahead" },
                    { id: "quiet", name: "Nothing at all", effect: "Damage to staggered foes +12%",
                        say: "It knows. She knows it knows. Let her put the hammer down and go home.",
                        fx: { dmgVsStaggered: 1.12 }, reward: "Maren's Hammer",
                        after: ["No. I do not need it said. I have watched it say it to you, a piece at a time, all the way here.",
                            "Take the hammer. I am going to let this forge go cold. You cannot imagine how good that sounds."],
                        afterWho: ["Maren", "Maren"],
                        echo: "She let me off. She never let anyone off. I will try to deserve it, in the time I have.",
                        later: { who: "Maren", warden: ["He is lying down. Good. So am I, nearly. Finish up and go home, rider."], on: ["The forge is cold. You can put your hand flat on it. Go and finish it, and then go and rest."] },
                        outcome: "She asked for nothing. She let the forge go cold, and slept.",
                        ending: "Maren's forge is dark and cool at last, and she is resting.", moment: "home" },
                ] },
        ],
    },
};

/**
 * HOW A RING STONE WAKES. The first dark stone of a land, the second, and so on,
 * each ask for something different (journeysWays.js). `go` is the tracker line
 * before it starts, `live` while it runs; `say` is one line from the Echo.
 */
const W = {
    carry: {
        go: "Take the light waiting at the last stone.", live: "Carry the light to the {name}. Do not slow down.",
        cold: "This next one has no fire left. Take some from me, and hurry. I burn quickly in the wind.",
        sand: "The gate-watch carried the flame from lamp to lamp, at a run. They bet on it.",
        ash: "These stones have forgotten fire that is not hungry. Bring it a gentle one.",
        lost: "The light has slipped away. Ride back through it.",
    },
    chase: {
        go: "Ride to the {name}.", live: "Its light has run off. Catch it.", back: "You have its light. Bring it back to the {name}.",
        cold: "Oh, it has bolted. It has been alone too long. Go after it, gently. Well. Quickly.",
        sand: "That stone's light was always restless. The watch used to chase it for sport.",
        ash: "It is running from us. The last hands that came for it were ours.",
        lost: "It has stopped to see if you are still coming.",
    },
    hold: {
        go: "Ride to the {name}.", live: "Stay in the ring while the {name} wakes.",
        cold: "It is slow to wake, and it is loud about it. Stay close. We will have company.",
        sand: "This one wakes the way the city did, a street at a time. Give it a minute, and guard it.",
        ash: "Everything here can smell a fire being lit. Stand by it until it can stand alone.",
        lost: "Come back to the ring. It is guttering.",
    },
    cut: {
        go: "Ride to the {name}.", live: "Cords bind the {name}. Ride through each one in time.",
        cold: "See the cords? Something has been tying this one down. Ride through them, before the knot closes.",
        sand: "They have roped it like a stray. Cut it loose. Quick now, they are nearly done.",
        ash: "The Furnace still has lines on this stone. Break them. I will not feel a thing. That was a lie, but do it.",
        lost: "The knot has closed. It will have to begin again, and so will we.",
    },
    ride: {
        go: "The Echo is waiting at the last stone. Join it.", live: "Ride beside the Echo to the {name}.",
        cold: "This one will not hear me from here. I will ride there with you. I have not ridden in a long time.",
        sand: "Ride with me a while? I want to see if I still can. Do not laugh.",
        ash: "This is the road I took that last night. Stay beside me. I would rather not ride it alone again.",
        lost: "I am still here. I will wait for you.",
    },
};

/** The panel over the spell bar while an activity runs (journeysUi.js). */
const PANEL = {
    ride: { name: "Side by side", help: "Stay close together", bad: "Too far away" },
    carry: { name: "The light", help: "Speed keeps it burning", bad: "It is going out. Faster" },
    chase: { name: "Runaway", help: "Steer inside its turns and touch it", bad: "It is getting away" },
    hold: { name: "Kindling", help: "Stay in the ring. Each foe you beat feeds it", bad: "Get back inside the ring" },
    cut: { name: "The knot", help: "Ride through the glowing cords", bad: "The knot is closing" },
    fetch: "Pick the light up again", again: "Again", done: "Done", wait: "Ride to the light to begin",
};

export const JOURNEY_UI = {
    kicker: "Journey", part: "Part {n} of {of}", main: "Main quest", tab: "Journeys",
    follow: "Follow this journey", unfollow: "Follow the main quest instead", followed: "Following",
    locked: "Someone you have not met yet", lockedHint: "{realm}: bring down its first Warden",
    done: "Finished", choice: "You chose", gave: "It left you",
    pick: "Choose with ← → and Enter, or click", later: "Esc: think about it first",
    prompt: "Slow down beside {name} to answer", complete: "Journey finished: {title}",
    elsewhere: "Return to {realm} to go on",
    choosing: "Both are kind. They are not the same.",
};

/** The Echo, once all three are settled, on the way to the last Warden. */
export const JOURNEY_ALL = {
    id: "journey.all",
    lines: ["Sera, and Idris, and Maren. One kind lie, one false count, one quiet supper.",
        "The Drift never had to deceive the Wardens. We had done it already, a little each, out of love.",
        "You are the first who went back and asked. I wanted you to know what that is worth."],
};

(function freeze(o) {
    Object.freeze(o);
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object" && !Object.isFrozen(o[k])) freeze(o[k]);
})([J, W, PANEL, JOURNEY_UI, JOURNEY_ALL]);

export const JOURNEYS = J;
export const WAY_TEXT = W;
export const ACT_PANEL = PANEL;

for (const r in J) for (const p of J[r].parts) {
    if (p.title.length > 40 || p.tracker.length > 60) throw new Error("journeysText: " + p.id + " is too long for the tracker");
}
