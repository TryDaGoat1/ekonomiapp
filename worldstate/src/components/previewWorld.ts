/** En delad förhandsvärld för startmeny och landsval (skapas en gång, ingen sparning). */
import { createWorld } from "@/engine/scenario";
import type { WorldState } from "@/engine/types";

let preview: WorldState | null = null;
export function getPreviewWorld(): WorldState {
  preview ??= createWorld("USA", 1);
  return preview;
}
