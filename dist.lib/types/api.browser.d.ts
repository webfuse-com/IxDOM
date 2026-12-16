import { DEFAULT_INTERACTIVITY_CHECKS, checkInteractivity } from "./check-interactivity.js";
import { filterInteractive } from "./filter-interactive.js";
declare global {
    interface Window {
        IxDOM: {
            DEFAULT_INTERACTIVITY_CHECKS: typeof DEFAULT_INTERACTIVITY_CHECKS;
            checkInteractivity: typeof checkInteractivity;
            filterInteractive: typeof filterInteractive;
        };
    }
}
