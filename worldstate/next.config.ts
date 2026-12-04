import type { NextConfig } from "next";

// Statisk export: spelet körs helt i webbläsaren (mock-AI, lokal sparning).
// När en riktig AI-leverantör kopplas in via serverroute tas `output: "export"` bort.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  reactStrictMode: true,
  outputFileTracingRoot: import.meta.dirname,
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
