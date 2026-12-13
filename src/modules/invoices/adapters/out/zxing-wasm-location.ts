import { createRequire } from "node:module";
import { useLocalZxingWasm } from "./zxing-image-qr-reader.adapter.js";

/** Liga o zxing ao WebAssembly do pacote instalado (ESM: raiz de composição e processo de leitura de PDF). */
export function configureLocalZxingWasm(): void {
  useLocalZxingWasm(createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm"));
}
