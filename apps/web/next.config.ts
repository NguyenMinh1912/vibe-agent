import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep native addons (node-pty's prebuilt .node binary) out of the
  // Next.js server bundle so they resolve via require() at runtime
  // instead of being parsed by the bundler.
  serverExternalPackages: ["@homebridge/node-pty-prebuilt-multiarch"],
};

export default nextConfig;
