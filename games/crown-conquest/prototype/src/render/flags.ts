// Heraldic flags generated from a FlagDesign, as SVG markup or onto a canvas.

import { TINCTURES, type Charge, type FlagDesign } from "../data/kingdoms";

const CHARGES: Record<Exclude<Charge, "none">, string> = {
  lion: "M30 52c-2-8 2-13 6-15-4-2-6-6-4-11 3 1 5 3 6 6 2-5 7-8 12-7-2 3-2 6 0 8 3 3 2 8-2 10l4 6c2 3 0 6-3 5l-4-5c-2 3-5 4-8 4l-1 6h-4l1-6c-2-1-3-2-3-1z",
  eagle: "M40 16c3 0 5 3 4 6l6-4 12 4-8 4 8 6-12 0 4 8-8-2-2 10 4 6h-6l-2-4-2 4h-6l4-6-2-10-8 2 4-8-12 0 8-6-8-4 12-4 6 4c-1-3 1-6 4-6z",
  cross: "M34 14h12v18h18v12H46v20H34V44H16V32h18z",
  star: "M40 14l6 16h17l-14 10 5 17-14-10-14 10 5-17-14-10h17z",
  crown: "M18 50h44l4-26-12 10-14-18-14 18-12-10zM18 54h44v6H18z",
  tower: "M28 62V30h-4V18h6v6h6v-6h8v6h6v-6h6v12h-4v32zM36 62V50h8v12z",
  fleur: "M40 12c6 6 6 14 0 22-6-8-6-16 0-22zM38 34c-8-4-16 0-16 8 6-2 10 0 14 4zM42 34c8-4 16 0 16 8-6-2-10 0-14 4zM30 40h20v5H30zM38 45h4v14h-4z",
  sword: "M38 10h4v36h-4zM30 46h20v4H30zM38 50h4v8h-4zM36 58h8v4h-8z",
  key: "M40 12a8 8 0 100 16 8 8 0 000-16zM38 28h4v28h-4zM42 44h8v4h-8zM42 52h6v4h-6z",
  crescent: "M44 14a24 24 0 100 48 20 20 0 110-48z",
  roundel: "M40 22a16 16 0 100 32 16 16 0 000-32z",
};

function divisionSvg(d: FlagDesign): string {
  const a = TINCTURES[d.t1], b = TINCTURES[d.t2];
  switch (d.div) {
    case "plain": return `<rect width="80" height="76" fill="${a}"/>`;
    case "pale": return `<rect width="80" height="76" fill="${a}"/><rect x="40" width="40" height="76" fill="${b}"/>`;
    case "fess": return `<rect width="80" height="76" fill="${a}"/><rect y="38" width="80" height="38" fill="${b}"/>`;
    case "quarterly": return `<rect width="80" height="76" fill="${a}"/><rect x="40" width="40" height="38" fill="${b}"/><rect y="38" width="40" height="38" fill="${b}"/>`;
    case "bend": return `<rect width="80" height="76" fill="${a}"/><path d="M0 0h20l60 56v20h-20L0 20z" fill="${b}"/>`;
    case "cross": return `<rect width="80" height="76" fill="${a}"/><path d="M33 0h14v31h33v14H47v31H33V45H0V31h33z" fill="${b}"/>`;
    case "saltire": return `<rect width="80" height="76" fill="${a}"/><path d="M0 0h12l28 28L68 0h12v10L50 38l30 28v10H68L40 48 12 76H0V66l30-28L0 10z" fill="${b}"/>`;
    case "chevron": return `<rect width="80" height="76" fill="${a}"/><path d="M0 56L40 20l40 36v14L40 34 0 70z" fill="${b}"/>`;
    case "bordure": return `<rect width="80" height="76" fill="${b}"/><rect x="8" y="8" width="64" height="60" fill="${a}"/>`;
  }
}

export function flagSvg(d: FlagDesign, w = 40, h = 38, shape: "banner" | "shield" = "banner"): string {
  const charge = d.charge !== "none" ? `<path d="${CHARGES[d.charge]}" fill="${TINCTURES[d.tc]}" stroke="rgba(0,0,0,.35)" stroke-width="1"/>` : "";
  const clip = shape === "shield" ? `<clipPath id="sh"><path d="M2 2h76v34c0 22-18 34-38 38C20 70 2 58 2 36z"/></clipPath>` : `<clipPath id="sh"><path d="M0 0h80v76H0z"/></clipPath>`;
  const id = `f${Math.random().toString(36).slice(2, 8)}`;
  return `<svg class="flag" width="${w}" height="${h}" viewBox="0 0 80 76" aria-hidden="true"><defs>${clip.replace('id="sh"', `id="${id}"`)}</defs><g clip-path="url(#${id})">${divisionSvg(d)}${charge}</g>${shape === "shield" ? `<path d="M2 2h76v34c0 22-18 34-38 38C20 70 2 58 2 36z" fill="none" stroke="#2b2116" stroke-width="3"/>` : `<rect x="1" y="1" width="78" height="74" fill="none" stroke="#2b2116" stroke-width="2"/>`}</svg>`;
}

const imgCache = new Map<string, HTMLImageElement>();
/** Flag bitmap for canvas use (cached). */
export function flagImage(d: FlagDesign): HTMLImageElement {
  const key = JSON.stringify(d);
  let img = imgCache.get(key);
  if (!img) {
    img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(flagSvg(d, 80, 76).replace('class="flag" ', 'xmlns="http://www.w3.org/2000/svg" '));
    imgCache.set(key, img);
  }
  return img;
}
