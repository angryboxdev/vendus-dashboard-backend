import * as sharpNs from "sharp";
// sharp é CommonJS: em ESM (produção) chega como `default`; nos testes (CommonJS) é a própria função.
type SharpFn = typeof import("sharp");
const sharp: SharpFn = typeof sharpNs === "function" ? (sharpNs as unknown as SharpFn) : (sharpNs as unknown as { default: SharpFn }).default;
import { MAX_DECODE_PIXELS, ZxingImageQrReaderAdapter, decodeWithScaleLadder, scaleLadder } from "../../adapters/out/zxing-image-qr-reader.adapter.js";
import { fictitiousAtQr, photoWithQr } from "../fixtures/synthetic-qr.js";

const reader = new ZxingImageQrReaderAdapter();
const AT = fictitiousAtQr();

describe("QR da AT em fotografias (zxing, 2026-12-13) — imagens sintéticas, dados fictícios", () => {
  it("fotografia simples", async () => {
    expect(await reader.read(await photoWithQr(AT), "image/jpeg")).toEqual([AT]);
  });

  it.each([90, 180, 270, 17, -33])("QR rodado %s°", async (rotate) => {
    expect(await reader.read(await photoWithQr(AT, { rotate }), "image/jpeg")).toContain(AT);
  });

  it("fundo carregado (padrão escuro à volta do talão)", async () => {
    expect(await reader.read(await photoWithQr(AT, { background: "busy" }), "image/jpeg")).toContain(AT);
  });

  it("vários QR na imagem (promoção + AT): devolve todos, a escolha é do domínio", async () => {
    const found = await reader.read(await photoWithQr(AT, { extraQrs: ["https://promo.example.invalid/x"] }), "image/jpeg");
    expect(found).toEqual(expect.arrayContaining([AT, "https://promo.example.invalid/x"]));
  });

  it("PNG também", async () => {
    const png = await sharp(await photoWithQr(AT)).png().toBuffer();
    expect(await reader.read(png, "image/png")).toContain(AT);
  });

  it("sem QR → lista vazia", async () => {
    const plain = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#eee" } }).jpeg().toBuffer();
    expect(await reader.read(plain, "image/jpeg")).toEqual([]);
  });

  it("ficheiro que não é imagem (ou corrompido) → lista vazia, sem rebentar", async () => {
    expect(await reader.read(Buffer.from("isto não é um jpg"), "image/jpeg")).toEqual([]);
    const jpg = await photoWithQr(AT);
    expect(await reader.read(jpg.subarray(0, 200), "image/jpeg")).toEqual([]);
  });

  it("PDF não passa por aqui", async () => {
    expect(await reader.read(Buffer.from("%PDF-1.7"), "application/pdf")).toEqual([]);
  });
});

describe("escada de escalas (2026-12-14) — um talão real lia a 3100 px e falhava a 3000, 2000 e 1600 px", () => {
  it("começa no máximo de píxeis e desce 12% de cada vez até 600 px", () => {
    const widths = scaleLadder(3213, 5712);
    expect(widths[0]! * Math.round(widths[0]! * 5712 / 3213)).toBeLessThanOrEqual(MAX_DECODE_PIXELS + 6000);
    expect(widths.at(-1)).toBeGreaterThanOrEqual(600);
    expect(widths.length).toBeGreaterThanOrEqual(12);
    for (let i = 1; i < widths.length; i++) expect(widths[i]! / widths[i - 1]!).toBeCloseTo(0.88, 2);
  });

  it("imagem pequena: só a própria largura", () => {
    expect(scaleLadder(640, 480)).toEqual([640]);
  });

  it("para no primeiro degrau que lê", async () => {
    const jpg = await photoWithQr(AT);
    let calls = 0;
    const meta = await sharp(jpg).metadata();
    const found = await decodeWithScaleLadder(() => (calls++, sharp(jpg)), meta.width!, meta.height!);
    expect(found).toContain(AT);
    expect(calls).toBe(1);
  });

  it("sem QR: tenta todos os degraus (e o contraste no fim) e devolve vazio", async () => {
    const plain = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#ddd" } }).jpeg().toBuffer();
    let calls = 0;
    expect(await decodeWithScaleLadder(() => (calls++, sharp(plain)), 2000, 1500)).toEqual([]);
    expect(calls).toBeGreaterThanOrEqual(scaleLadder(2000, 1500).length + 1);
  });
});
