import { ZxingImageQrReaderAdapter } from "../../adapters/out/zxing-image-qr-reader.adapter.js";
import { fictitiousAtQr, photoWithQr } from "../fixtures/synthetic-qr.js";

/**
 * O WebAssembly do zxing vem do pacote instalado, nunca da rede (2026-12-13): por omissão a biblioteca ia
 * buscá-lo a uma CDN. Com a rede cortada desde o arranque, a leitura tem de funcionar na mesma.
 */
describe("zxing sem rede", () => {
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    globalThis.fetch = (async (input: unknown) => {
      throw new Error(`rede proibida neste teste: ${String(input)}`);
    }) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  it("lê o QR de uma fotografia sem nenhum pedido à rede", async () => {
    const AT = fictitiousAtQr();
    // O gerador de imagens de teste também usa o zxing (escritor) — também tem de vir do pacote.
    const img = await photoWithQr(AT).catch((e: unknown) => {
      throw new Error(`o gerador de QR tentou a rede: ${String(e)}`);
    });
    expect(await new ZxingImageQrReaderAdapter().read(img, "image/jpeg")).toEqual([AT]);
  });
});
