import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ACTIVATION, isAction } from "./scan.js";

export function trackActions(pi: ExtensionAPI): void {
  pi.events.on(ACTIVATION, (name) => {
    if (isAction(name)) pi.appendEntry(ACTIVATION, name);
  });
}
