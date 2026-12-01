import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const proxy = Object.fromEntries(["/v1", "/files", "/node-content", "/node"].map(path => [path, "http://127.0.0.1:3001"]));
export default defineConfig({
  plugins: [react(), tsconfigPaths(), {
    name: "local-plotly",
    transformIndexHtml() {
      return [{ tag: "script", attrs: { src: "/plotly.min.js" }, injectTo: "head" as const }];
    },
    configureServer(server) {
      server.middlewares.use("/plotly.min.js", (_req, res) => {
        res.setHeader("Content-Type", "application/javascript");
        fs.createReadStream(require.resolve("plotly.js-dist-min")).pipe(res);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "plotly.min.js", source: fs.readFileSync(require.resolve("plotly.js-dist-min")) });
    },
  }],
  server: { fs: { allow: [".."] }, proxy },
});
