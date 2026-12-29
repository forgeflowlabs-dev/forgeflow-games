/**
 * WAYSIDE WORDS (lane CAMPAIGN): what is written on the posts between the
 * stones. Eight a land, read in order, one short story each. Pure data.
 */
export const POSTS = {
    cold: {
        name: "Post box", last: "All eight. Somebody waited for those letters.",
        lines: [
            "To Mother. The new road is fast. I will be home by lamp-lighting. Tomas.",
            "To Mother. The road is closed. I have a bed and soup. Do not wait up. Tomas.",
            "To Tomas. I have waited up. There is soup here too. Mother.",
            "To Mother. The ice sang all night. The captain says that is normal. Tomas.",
            "To Tomas. It is singing here. I put your blue coat by the fire. Mother.",
            "To Mother. We are leaving on foot. If you see a light, it is us. Tomas.",
            "To Tomas. I see a light. I am going out to meet you. Mother.",
            "Two pairs of boots by this post, side by side, pointing home.",
        ],
    },
    sand: {
        name: "Roadside stone", last: "All eight. He did go back, in the end.",
        lines: [
            "Here Haro the glassmaker dropped a crate. He says it was the camel.",
            "Here the camel disagreed.",
            "Forty steps north there is a well. Haro found it with his face.",
            "Haro wishes it known that the camel is called Princess, and is forgiven.",
            "Here Haro sold his last glass and bought a longer road.",
            "The sand took the well. Haro dug a new one, for whoever is next.",
            "Haro is old now. Princess is older. They are both going home slowly.",
            "This stone was cut by Haro's daughter. The well is still good.",
        ],
    },
    ash: {
        name: "Works board", last: "All eight. Somebody down there was proud of the work.",
        lines: [
            "Shift one. Furnace good. No injuries. Oskar's eyebrows do not count.",
            "Shift nine. We are told to burn hotter. We asked how hot. They said yes.",
            "Shift twenty. The floor is warm. The cat has moved upstairs.",
            "Shift thirty. Told them about the floor. They told us about the war.",
            "Shift forty. The cat has left the city. We should have voted for the cat.",
            "Shift forty-one. We banked the fire ourselves and sent the young ones out.",
            "Shift forty-two. Six of us stayed to hold the doors. Doors are holding.",
            "No more shifts. In chalk, small: tell the cat we are sorry.",
        ],
    },
};
/** Said by someone you got out of trouble; a new one each time round. */
export const THANKS = {
    cold: ["Oh! Thank you. I only stopped to tie my boot.", "I was counting them. I got to three and lost interest.", "You are the rider! My sister does not believe in you."],
    sand: ["I had them just where I wanted them. Near me. Thank you.", "Take this. It is only heavy if I carry it.", "Tell the watchman I was not on my own. He worries."],
    ash: ["They wanted my hammer. I offered it to them quickly.", "Good. I was about to start running, and I hate that.", "You should see the other one. You did? Good."],
};
export const WAY_UI = { read: "Read", of: " of 8", help: "Help!", helped: "Helped on the road", caught: "A loose light", over: "Over the top", all: "Every word of it" };
