"use client";
import dynamic from "next/dynamic";
import { useGame } from "@/store/game";
import StartMenu from "./StartMenu";

// Kartan och spelvyn kräver webbläsaren (WebGL) – ingen serverrendering.
const CountrySelect = dynamic(() => import("./CountrySelect"), { ssr: false });
const GameScreen = dynamic(() => import("./GameScreen"), { ssr: false });

export default function GameRoot() {
  const screen = useGame((s) => s.screen);
  if (screen === "select") return <CountrySelect />;
  if (screen === "game") return <GameScreen />;
  return <StartMenu />;
}
