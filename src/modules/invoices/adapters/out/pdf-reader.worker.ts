import { pdf as pdfToImg } from "pdf-to-img";
import { PdfjsContentReaderAdapter } from "./pdfjs-content-reader.adapter.js";
import { configureLocalZxingWasm } from "./zxing-wasm-location.js";

// Último recurso do QR nas páginas: WebAssembly do pacote instalado, nunca de uma CDN.
configureLocalZxingWasm();

/**
 * Ponto de entrada do processo filho lançado por `IsolatedPdfContentReaderAdapter`: executa operações do
 * leitor de PDF (uma de cada vez) e devolve cada resultado por IPC; fica «quente» até o pai o fechar. Corre fora do servidor para que um PDF que
 * bloqueie o processador ou esgote a memória só mate este processo.
 */
export type PdfWorkerRequest =
  | { op: "read"; buffer: Uint8Array; mimeType: string }
  | { op: "readBarcode"; buffer: Uint8Array; maxPages: number }
  | { op: "extractLogo"; buffer: Uint8Array }
  /** Páginas do PDF em PNG, para a leitura por IA (2026-12-05: fora do servidor — memória). */
  | { op: "renderPages"; buffer: Uint8Array; scale: number; maxPages: number };

export type PdfWorkerResponse = { ok: true; result: unknown } | { ok: false; error: string };

async function handle(req: PdfWorkerRequest): Promise<unknown> {
  const reader = new PdfjsContentReaderAdapter();
  const buffer = Buffer.from(req.buffer);
  switch (req.op) {
    case "read":
      return reader.read(buffer, req.mimeType);
    case "readBarcode":
      return reader.readBarcode(buffer, req.maxPages);
    case "extractLogo":
      return reader.extractLogo(buffer);
    case "renderPages": {
      const pages: Uint8Array[] = [];
      for await (const page of await pdfToImg(buffer, { scale: req.scale })) {
        pages.push(new Uint8Array(page as Buffer));
        if (pages.length >= req.maxPages) break;
      }
      return pages;
    }
  }
}

// Fica a servir pedidos (um de cada vez, com id) até o pai o fechar: arrancar um processo novo para cada
// leitura era o passo mais caro. Sai quando o pai desliga (ou o mata por tempo, memória ou inatividade).
process.on("message", (req: PdfWorkerRequest & { id?: number }) => {
  void handle(req)
    .then((result): PdfWorkerResponse => ({ ok: true, result }))
    .catch((e: unknown): PdfWorkerResponse => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
    .then((response) => process.send?.({ ...response, id: req.id }));
});
process.on("disconnect", () => process.exit(0));
