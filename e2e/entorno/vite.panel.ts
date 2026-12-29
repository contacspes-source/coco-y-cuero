import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import base from "../../panel/vite.config";
import { configuracionLocal } from "./configuracion-local";

export default mergeConfig(base, {
  plugins: [configuracionLocal()],
  build: { outDir: fileURLToPath(new URL("../.dist/panel", import.meta.url)) },
});
