"use client";
import MapView from "@/map/MapView";
import { getPreviewWorld } from "./previewWorld";

export default function MenuGlobe() {
  const w = getPreviewWorld();
  return <MapView world={w} rev={0} mode="alliances" focus="USA" perspective="them" selected={null} interactive={false} autoRotate />;
}
