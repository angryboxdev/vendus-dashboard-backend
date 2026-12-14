import { crc32, deflateSync } from "node:zlib";
import { ZxingImageQrReaderAdapter } from "../../adapters/out/zxing-image-qr-reader.adapter.js";
import { fictitiousAtQr, photoWithQr, type SceneOptions } from "../fixtures/synthetic-qr.js";

/**
 * Bateria adversarial do leitor de QR (F2, 2026-12-13): fotografias más e ficheiros maliciosos.
 * Medido antes de fixar: tudo abaixo lê em 20–240 ms; desfocagem extrema (sigma 5) é o limite físico.
 */
const reader = new ZxingImageQrReaderAdapter();
const AT = fictitiousAtQr();

describe("fotografias difíceis — lê o QR da AT", () => {
  const cases: [string, SceneOptions][] = [
    ["desfocada (sigma 3)", { blur: 3 }],
    ["ruído forte do sensor", { noise: 0.6 }],
    ["papel térmico desbotado e desfocado", { faded: true, blur: 1.5 }],
    ["tirada de lado (inclinação forte)", { shear: 0.5 }],
    ["QR pequeno na fotografia", { qrPx: 130 }],
    ["fundo escuro", { background: "dark" }],
    ["JPEG muito comprimido (qualidade 8)", { jpegQuality: 8 }],
    ["fotografia de 24 MP (reduzida antes de ler)", { canvas: { width: 6000, height: 4000 }, qrPx: 600 }],
    ["telemóvel 12 MP: fundo carregado, rodada, desfocada, com ruído", { canvas: { width: 3024, height: 4032 }, qrPx: 400, background: "busy", rotate: 12, blur: 1, noise: 0.15 }],
    ["tudo junto: rodada, inclinada, desbotada, desfocada, ruído, fundo carregado", { rotate: 17, blur: 1.5, noise: 0.2, background: "busy", shear: 0.15, faded: true }],
  ];
  // Gerar as imagens de 12–24 MP com ruído demora no Jest ~14 s (a leitura em si: < 1 s); com a suíte toda em
  // paralelo passou dos 30 s (2026-12-14) — folga larga, como nos outros testes pesados (deploy no Render).
  it.each(cases)("%s", async (_name, o) => {
    expect(await reader.read(await photoWithQr(AT, o), "image/jpeg")).toContain(AT);
  }, 60_000);

  it("desfocagem extrema (limite físico): sem QR, sem rebentar — a importação segue pela IA e avisa", async () => {
    expect(await reader.read(await photoWithQr(AT, { blur: 5 }), "image/jpeg")).toEqual([]);
  });
});

/** PNG com o cabeçalho a dizer 30 000 × 30 000 px (900 MP) e quase nada dentro: «bomba de descompressão». */
function pngBomb(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(30000, 0);
  ihdr.writeUInt32BE(30000, 4);
  ihdr[8] = 8; // bits
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.alloc(64))), chunk("IEND", Buffer.alloc(0))]);
}

describe("ficheiros maliciosos ou estragados — nunca rebenta nem esgota a memória", () => {
  it("bomba de descompressão (900 MP no cabeçalho) → recusada sem descodificar, num instante", async () => {
    const t0 = Date.now();
    expect(await reader.read(pngBomb(), "image/png")).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("bytes aleatórios com tipo de imagem → vazio", async () => {
    let seed = 42;
    const junk = Buffer.from(Array.from({ length: 50_000 }, () => (seed = (seed * 1103515245 + 12345) & 0xff)));
    expect(await reader.read(junk, "image/jpeg")).toEqual([]);
  });

  it("JPEG cortado a meio → vazio ou o QR (nunca uma exceção)", async () => {
    const jpg = await photoWithQr(AT);
    const half = await reader.read(jpg.subarray(0, Math.floor(jpg.length / 2)), "image/jpeg");
    expect(Array.isArray(half)).toBe(true);
  });

  it("imagem de 1 × 1 px → vazio", async () => {
    const onePx = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    expect(await reader.read(onePx, "image/png")).toEqual([]);
  });

  it("QR com texto enorme ou hostil é devolvido como texto (quem decide é o domínio)", async () => {
    const hostile = `A:<script>alert(1)</script>*B:'; DROP TABLE invoices;--*O:1e309`;
    expect(await reader.read(await photoWithQr(hostile), "image/jpeg")).toEqual([hostile]);
  });
});
