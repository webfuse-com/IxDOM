import { DEFAULT_INTERACTIVITY_CHECKS, checkInteractivity } from "./check-interactivity.js";
import { filterInteractive } from "./filter-interactive.js";
import { exposeClosedShadowRoots } from "./util.dom.js";
import { observeScrollEvents } from "./util.scroll.js";
exposeClosedShadowRoots();
observeScrollEvents();
window.IxDOM = {
  DEFAULT_INTERACTIVITY_CHECKS,
  checkInteractivity,
  filterInteractive
};
