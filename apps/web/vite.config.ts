import { existsSync, readdirSync } from "node:fs";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const dataDir = normalize(join(root, "public", "data"));

/**
 * Lists the optional data files (synthetic holdings per agreement, the MCP transcript) at build
 * time, so the app only requests files that exist and never logs a 404 for a missing one.
 */
function optionalData(): Plugin {
  const id = "virtual:optional-data";
  const resolved = `\0${id}`;
  const scan = (): { holdings: string[]; transcript: boolean } => {
    const holdingsDir = join(dataDir, "holdings");
    const holdings = existsSync(holdingsDir)
      ? readdirSync(holdingsDir)
          .filter((file) => file.endsWith(".json"))
          .map((file) => file.slice(0, -".json".length))
          .sort()
      : [];
    return { holdings, transcript: existsSync(join(dataDir, "mcp-transcript.json")) };
  };
  return {
    name: "ima-optional-data",
    resolveId: (source) => (source === id ? resolved : undefined),
    load: (moduleId) => (moduleId === resolved ? `export default ${JSON.stringify(scan())};` : undefined),
    configureServer(server) {
      const refresh = (file: string): void => {
        if (!normalize(file).startsWith(dataDir)) return;
        const mod = server.moduleGraph.getModuleById(resolved);
        if (mod !== undefined) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", refresh);
      server.watcher.on("unlink", refresh);
    },
  };
}

export default defineConfig({
  root,
  base: process.env.VITE_BASE ?? "/ima-rulebook/",
  plugins: [react(), tailwindcss(), optionalData()],
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 700 },
});
