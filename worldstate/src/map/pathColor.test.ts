import { describe, expect, test } from "vitest";
import { MAP, PATH_COLORS, pathColor } from "./modes";

describe("vägfärg för arméer", () => {
  test("blå förflyttning över vårt blå land blir grön", () => {
    expect(pathColor("move", [MAP.player])).toBe(PATH_COLORS.moveAlt);
    expect(pathColor("move", ["#5aa0e0"])).toBe(PATH_COLORS.moveAlt);
  });
  test("blå förflyttning över ett brunt land förblir blå", () => {
    expect(pathColor("move", ["#8a5a4e"])).toBe(PATH_COLORS.move);
  });
  test("rött anfall mot ett rött land blir svart, annars rött", () => {
    expect(pathColor("attack", ["#e0524f"])).toBe(PATH_COLORS.attackAlt);
    expect(pathColor("attack", ["#5f7a48"])).toBe(PATH_COLORS.attack);
  });
  test("utan länder under vägen används grundfärgen", () => {
    expect(pathColor("move", [])).toBe(PATH_COLORS.move);
  });
});
