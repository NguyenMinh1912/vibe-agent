import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep these out of the Next.js server bundle so they resolve via
  // require() at runtime instead of being parsed by the bundler:
  //  - node-pty ships a native prebuilt .node binary.
  //  - @xterm/headless / @xterm/addon-serialize are CommonJS and declare a
  //    `module` field pointing at a browser build; externalizing forces the
  //    correct CJS (headless) entry on the server.
  serverExternalPackages: [
    "@homebridge/node-pty-prebuilt-multiarch",
    "@xterm/headless",
    "@xterm/addon-serialize",
  ],
};

export default nextConfig;
