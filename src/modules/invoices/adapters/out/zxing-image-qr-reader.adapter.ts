import * as sharpNs from "sharp";
// sharp é CommonJS: em ESM (produção) chega como `default`; nos testes (CommonJS) é a própria função.
type SharpFn = typeof import("sharp");
const sharp: SharpFn = typeof sharpNs === "function" ? (sharpNs as unknown as SharpFn) : (sharpNs as unknown as { default: SharpFn }).default;
import { readFileSync } from "node:fs";
import { prepareZXingModule, readBarcodes, type ReaderOptions } from "zxing-wasm/reader";
import type { ImageQrReaderPort } from "../../domain/ports/out/image-qr-reader.port.js";

/**
 * Leitor de QR para fotografias (2026-12-13): zxing-cpp em WebAssembly. Mediu-se numa fotografia real de
 * um talão (QR denso, papel térmico, fundo carregado): o jsqr não lia nem com 68 recortes; o zxing lê a
 * imagem inteira em 50–300 ms. Corre no próprio processo, com a imagem limitada em tamanho.
 */
const OPTIONS: ReaderOptions = {
  formats: ["QRCode"],
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  maxNumberOfSymbols: 8,
};

/** Acima disto a imagem é reduzida antes de ler (protege a memória; ~16 MP chega para um QR legível). */
export const MAX_DECODE_PIXELS = 16_000_000;
/** Imagens maiores do que isto (largura × altura) são recusadas sem descodificar (bomba de descompressão). */
export const MAX_INPUT_PIXELS = 100_000_000;

export interface RgbaImage {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/**
 * O WebAssembly vem do próprio pacote, nunca da rede (2026-12-13): por omissão o zxing-wasm vai buscá-lo a
 * uma CDN (fastly.jsdelivr.net) — código descarregado em tempo de execução e uma falha da CDN parava a
 * leitura do QR. A raiz de composição (ESM) indica o caminho; em CommonJS (testes) resolve-se aqui.
 */
let localWasm: string | null = null;
export function useLocalZxingWasm(wasmPath: string): void {
  localWasm = wasmPath;
  // Os bytes diretamente: o carregador usa sempre `fetch` (mesmo para um caminho local), por isso não há pedido nenhum.
  const bytes = readFileSync(wasmPath);
  prepareZXingModule({ overrides: { wasmBinary: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer } });
}
function ensureLocalWasm(): void {
  if (localWasm) return;
  if (typeof require === "function") return useLocalZxingWasm(require.resolve("zxing-wasm/reader/zxing_reader.wasm"));
  throw new Error("zxing-wasm sem o caminho local do WebAssembly (chamar useLocalZxingWasm na raiz de composição)");
}

/** QR codes numa imagem RGBA já descodificada (também usado nas páginas dos PDF). */
export async function decodeQrsFromRgba(img: RgbaImage, extra: Partial<ReaderOptions> = {}): Promise<string[]> {
  ensureLocalWasm();
  const results = await readBarcodes({ data: img.data, width: img.width, height: img.height, colorSpace: "srgb" }, { ...OPTIONS, ...extra });
  return unique(results.filter((r) => r.isValid && r.text).map((r) => r.text));
}

const unique = (xs: string[]) => [...new Set(xs)];

async function toRgba(input: import("sharp").Sharp): Promise<RgbaImage> {
  const { data, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
}

export class ZxingImageQrReaderAdapter implements ImageQrReaderPort {
  /** Nunca lança: imagem estragada, cortada ou hostil → sem QR (a importação segue pela IA e avisa). */
  async read(fileBuffer: Buffer, mimeType: string): Promise<string[]> {
    if (!mimeType.startsWith("image/")) return [];
    try {
      return await this.decode(fileBuffer);
    } catch (e) {
      console.warn("[invoices] fotografia sem QR legível (imagem estragada?):", e instanceof Error ? e.message : e);
      return [];
    }
  }

  private async decode(fileBuffer: Buffer): Promise<string[]> {
    // Cabeçalho primeiro (barato): ficheiro que não é imagem ou imagem gigante → sem QR, sem descodificar.
    const meta = await sharp(fileBuffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" }).metadata().catch(() => null);
    if (!meta?.width || !meta.height || meta.width * meta.height > MAX_INPUT_PIXELS) return [];
    // failOn «none»: um JPEG cortado (envio interrompido) ainda dá a parte que chegou — o QR pode estar lá.
    const base = () => sharp(fileBuffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" }).rotate();
    const scale = Math.min(1, Math.sqrt(MAX_DECODE_PIXELS / (meta.width * meta.height)));
    const sized = () => (scale < 1 ? base().resize({ width: Math.round(meta.width! * scale) }) : base());

    // 1.ª tentativa: a imagem como está (a maior parte das fotografias lê-se aqui).
    const found = await decodeQrsFromRgba(await toRgba(sized()));
    if (found.length) return found;
    // 2.ª: tons de cinzento com contraste esticado (papel térmico desbotado, pouca luz).
    const enhanced = await decodeQrsFromRgba(await toRgba(sized().greyscale().normalise().toColourspace("srgb")), { binarizer: "GlobalHistogram" });
    if (enhanced.length) return enhanced;
    // 3.ª: reduzida (QR muito grande na fotografia ou com ruído do sensor).
    const w = Math.round(meta.width * scale);
    if (w > 1600) return decodeQrsFromRgba(await toRgba(sized().resize({ width: 1600 }).greyscale().normalise().toColourspace("srgb")));
    return [];
  }
}
