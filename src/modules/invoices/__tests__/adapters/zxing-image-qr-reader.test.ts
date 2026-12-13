import * as sharpNs from "sharp";
// sharp é CommonJS: em ESM (produção) chega como `default`; nos testes (CommonJS) é a própria função.
type SharpFn = typeof import("sharp");
const sharp: SharpFn = typeof sharpNs === "function" ? (sharpNs as unknown as SharpFn) : (sharpNs as unknown as { default: SharpFn }).default;
import { ZxingImageQrReaderAdapter } from "../../adapters/out/zxing-image-qr-reader.adapter.js";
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
