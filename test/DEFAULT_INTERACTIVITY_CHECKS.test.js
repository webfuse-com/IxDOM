import "./test.js";

import { DEFAULT_INTERACTIVITY_CHECKS } from "../dist.lib/api.js";


test("DEFAULT_INTERACTIVITY_CHECKS", async () => {
    assertEqual(DEFAULT_INTERACTIVITY_CHECKS, {
        disconnected: true,
        modalBlocked: true,
        hidden: true,
        inert: true,
        disabled: true,
        invisible: true,
        unclickable: true,
        unrendered: true,
        collapsed: true,
        clipped: true,
        occluded: true,
        offScrolled: false,
        offViewport: false,
        ariaHidden: false,
        ariaDisabled: false,
        transparent: false
    }, "Invalid exposed checks");
});