// Things the simulation did that the map shows as animation: volleys of arrows, cannon shots,
// hits on walls, men falling. Not saved; the renderer takes them each frame.

export type FxKind = "arrows" | "bolts" | "bullets" | "ball" | "stone" | "wallHit" | "breach" | "fall";

export interface Fx {
  kind: FxKind;
  /** shooter (or wall) position, km */
  x0: number; y0: number;
  /** where it lands: centre and spread (km) */
  x1: number; y1: number; r: number;
  /** how many to draw (projectiles or men) */
  n: number;
  owner: string;
  src?: number; // formation id of the shooter
  hit?: boolean; // a shot that struck (wall or men)
  ang?: number; // a line of fire: its direction; r is then half its length
}

export const fx: Fx[] = [];

export function pushFx(e: Fx): void {
  fx.push(e);
  if (fx.length > 600) fx.splice(0, fx.length - 600);
}
