import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [viteSingleFile()],
  // Function names survive minification. These bundles are inlined into a
  // `ui://` resource and served to an opaque-origin iframe, so a
  // `sourceMappingURL` can never resolve — the browser stack in a
  // `report_ui_error` is all anyone gets, and without this every frame in it
  // is a single letter. Costs a few hundred bytes gzipped.
  esbuild: { keepNames: true },
  build: {
    outDir: "dist",
    rollupOptions: {
      input: process.env.INPUT,
    },
  },
});
