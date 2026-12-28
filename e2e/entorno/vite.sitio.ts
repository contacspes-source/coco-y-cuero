import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import base from "../../sitio/vite.config";
import { configuracionLocal } from "./configuracion-local";

export default mergeConfig(base, {
  plugins: [configuracionLocal()],
  build: { outDir: fileURLToPath(new URL("../.dist", import.meta.url)) },
});
