import path from "node:path";

import type { NextConfig } from "next";

export default {
  output: "export",
  // The site uses the clot drawing, shipped bot templates, and Allo font from other workspaces.
  transpilePackages: ["@clots/character", "@clots/client-runtime"],
  turbopack: { root: path.join(import.meta.dirname, "../..") },
} satisfies NextConfig;
