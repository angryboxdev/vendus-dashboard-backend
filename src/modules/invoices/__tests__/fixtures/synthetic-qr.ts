import { readFileSync } from "node:fs";
import * as sharpNs from "sharp";
// sharp é CommonJS: em ESM (produção) chega como `default`; nos testes (CommonJS) é a própria função.
type SharpFn = typeof import("sharp");
const sharp: SharpFn = typeof sharpNs === "function" ? (sharpNs as unknown as SharpFn) : (sharpNs as unknown as { default: SharpFn }).default;
import { prepareZXingModule, writeBarcode } from "zxing-wasm/writer";

// O WebAssembly do gerador vem do pacote instalado, não da CDN por omissão da biblioteca.
const writerWasm = readFileSync(require.resolve("zxing-wasm/writer/zxing_writer.wasm"));
prepareZXingModule({ overrides: { wasmBinary: writerWasm.buffer.slice(writerWasm.byteOffset, writerWasm.byteOffset + writerWasm.byteLength) as ArrayBuffer } });

/**
 * Imagens de teste geradas (2026-12-13): QR da AT FICTÍCIOS desenhados em «fotografias» sintéticas — rodados,
 * inclinados, desfocados, com ruído, pequenos, em fundos carregados. Nenhum dado real.
 */

/** QR da AT fictício e denso como o de um talão real (campos A…S, hash e nº de certificado). */
export function fictitiousAtQr(over: Partial<Record<string, string>> = {}): string {
  const f: Record<string, string> = {
    A: "599999993", B: "999999990", C: "PT", D: "FS", E: "N", F: "20261213", G: "FS 70030142026001/072618",
    H: "J6JK9CSN-072618", I1: "PT", I3: "10.28", I4: "0.62", I7: "33.54", I8: "7.71", L: "0.30", N: "8.33", O: "52.45",
    Q: "dGVz", R: "2794", S: "TB;PT00000000000000000000000;513500.00", ...over,
  };
  return Object.entries(f).filter(([, v]) => v !== "").map(([k, v]) => `${k}:${v}`).join("*");
}

export async function qrPng(text: string, sizePx: number): Promise<Buffer> {
  const r = await writeBarcode(text, { format: "QRCode", sizeHint: sizePx });
  if (!r.image) throw new Error(`não gerou o QR: ${r.error}`);
  return sharp(Buffer.from(await r.image.arrayBuffer())).resize({ width: sizePx, kernel: "nearest" }).png().toBuffer();
}

export interface SceneOptions {
  /** Lado do QR em px na imagem final. */
  qrPx?: number;
  canvas?: { width: number; height: number };
  /** Rotação do QR (graus). */
  rotate?: number;
  /** Inclinação (perspetiva aproximada por cisalhamento). */
  shear?: number;
  blur?: number;
  /** Ruído de sensor (0–1). */
  noise?: number;
  /** Fundo: liso claro, escuro ou «carregado» (padrão de quadrados, como um banco de carro). */
  background?: "plain" | "dark" | "busy";
  /** Papel térmico desbotado: QR cinzento sobre cinzento. */
  faded?: boolean;
  jpegQuality?: number;
  /** Outros QR na mesma imagem (ex.: promoção). */
  extraQrs?: string[];
}

async function backgroundOf(kind: SceneOptions["background"], width: number, height: number): Promise<Buffer> {
  if (kind === "busy") {
    const cell = 24;
    const rects: string[] = [];
    for (let y = 0; y < height; y += cell) for (let x = 0; x < width; x += cell) if (((x + y) / cell) % 2 === 0) rects.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="#222"/>`);
    return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#777"/>${rects.join("")}</svg>`)).png().toBuffer();
  }
  const color = kind === "dark" ? { r: 40, g: 40, b: 45 } : { r: 235, g: 235, b: 230 };
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}

/** «Fotografia» sintética de um talão com o QR fictício. */
export async function photoWithQr(text: string, o: SceneOptions = {}): Promise<Buffer> {
  const qrPx = o.qrPx ?? 420;
  const { width, height } = o.canvas ?? { width: 1500, height: 2000 };
  // O talão: papel branco (ou desbotado) com margem à volta do QR (zona de silêncio).
  let qr = sharp(await qrPng(text, qrPx));
  if (o.faded) qr = qr.linear(0.35, 140);
  const paperPad = Math.round(qrPx * 0.25);
  let paper = sharp(await qr.png().toBuffer()).extend({ top: paperPad, bottom: paperPad, left: paperPad, right: paperPad, background: o.faded ? { r: 225, g: 222, b: 210 } : "#ffffff" });
  if (o.shear) paper = sharp(await paper.png().toBuffer()).affine([[1, o.shear], [0, 1]], { background: { r: 0, g: 0, b: 0, alpha: 0 } });
  if (o.rotate) paper = sharp(await paper.png().toBuffer()).rotate(o.rotate, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
  const paperBuf = await paper.png().toBuffer();
  const pm = await sharp(paperBuf).metadata();
  const composites: import("sharp").OverlayOptions[] = [{ input: paperBuf, left: Math.max(0, Math.round((width - pm.width!) / 2)), top: Math.max(0, Math.round(height * 0.55 - pm.height! / 2)) }];
  let top = 40;
  for (const extra of o.extraQrs ?? []) {
    composites.push({ input: await sharp(await qrPng(extra, 260)).extend({ top: 30, bottom: 30, left: 30, right: 30, background: "#fff" }).png().toBuffer(), left: 40, top });
    top += 360;
  }
  let img = sharp(await backgroundOf(o.background ?? "plain", width, height)).composite(composites);
  let buf = await img.png().toBuffer();
  if (o.blur) buf = await sharp(buf).blur(o.blur).png().toBuffer();
  if (o.noise) {
    const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, data[i]! + (rnd() - 0.5) * 255 * o.noise));
    buf = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer();
  }
  img = sharp(buf);
  return img.jpeg({ quality: o.jpegQuality ?? 85 }).toBuffer();
}
