import { tmpdir } from "node:os";
import { pdf as pdfToImg } from "pdf-to-img";
import sharp from "sharp";
import { createWorker, PSM, type Worker } from "tesseract.js";
import type { RawDocumentReading } from "../../domain/entities/identity-document.js";
import { IdentityReadFailedError } from "../../domain/errors.js";
import type { IdentityDocumentReaderPort } from "../../domain/ports/out/identity-documents.ports.js";
import { kindFromText, looksLikeMrzLine, pickPersonalNumbers, repairMrz } from "../../domain/services/ocr-text.js";
import { logFailure } from "./identity-reader.shared.js";

const WIDTH = 2400;
const MAX_PDF_PAGES = 4;
/** Liberta a memória do OCR depois de algum tempo sem uso. */
const IDLE_MS = 2 * 60_000;
/**
 * Leituras da faixa acima da MRZ onde o CC/TR imprime NIF e NISS: altura da
 * faixa (em linhas da MRZ), ampliação e limiar de contraste. As que deram
 * melhor resultado em fotos de telemóvel vêm primeiro; pára quando NIF e NISS
 * forem confirmados por duas leituras.
 */
const NUMBER_VARIANTS: { band: number; scale: number; threshold: number }[] = [4, 4.5, 5, 3.5].flatMap((band) =>
  [2, 1].flatMap((scale) => [80, 100, 110, 125].map((threshold) => ({ band, scale, threshold }))),
);

interface OcrLine {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Leitura local por OCR (tesseract.js), sem IA nem chave: nada sai do
 * servidor. Lê a MRZ (as linhas com «<»), validada pelos dígitos de controlo,
 * e no verso do CC/TR o NIF e o NISS impressos logo acima dela (só aceites se
 * passarem o dígito de controlo). Sem MRZ (ex.: só a frente), reconhece o tipo
 * pelo texto impresso para o ficheiro ir junto com o verso. Um só worker,
 * em fila, criado quando é preciso e libertado quando fica parado.
 */
export class LocalOcrIdentityReaderAdapter implements IdentityDocumentReaderPort {
  readonly available = true;
  private worker: Promise<Worker> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | null = null;

  constructor(private readonly today: () => string = () => new Date().toISOString().slice(0, 10)) {}

  read(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    const job = this.queue.then(() => this.readNow(file));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async readNow(file: { buffer: Buffer; mimeType: string }): Promise<RawDocumentReading[]> {
    try {
      const images: Buffer[] = [];
      if (file.mimeType === "application/pdf") {
        for await (const page of await pdfToImg(file.buffer, { scale: 2 })) {
          images.push(page as Buffer);
          if (images.length >= MAX_PDF_PAGES) break;
        }
      } else images.push(file.buffer);

      const out: RawDocumentReading[] = [];
      for (const img of images) {
        const r = await this.readImage(img);
        if (r) out.push(r);
      }
      return out;
    } catch (e) {
      logFailure("local_ocr", "read", e);
      throw new IdentityReadFailedError("unreadable");
    } finally {
      this.scheduleRelease();
    }
  }

  /** Uma imagem: procura a MRZ (rodando se a foto estiver de lado/invertida); sem MRZ, só o tipo. */
  private async readImage(input: Buffer): Promise<RawDocumentReading | null> {
    const w = await this.getWorker();
    let firstText = "";
    for (const angle of [0, 180, 90, 270]) {
      const buf = await sharp(input).rotate().rotate(angle).greyscale().normalize().resize({ width: WIDTH }).png().toBuffer();
      const { data } = await w.recognize(buf, {}, { blocks: true });
      const lines: OcrLine[] = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.map((l) => ({ text: l.text, bbox: l.bbox }))));
      if (angle === 0) firstText = data.text;
      const mrzLines = lines.filter((l) => looksLikeMrzLine(l.text));
      // Sem MRZ mas com texto legível do documento (ex.: a frente): não vale a pena rodar.
      if (mrzLines.length < 2 && angle === 0 && kindFromText(data.text)) break;
      if (mrzLines.length < 2) continue;
      const mrz = repairMrz(mrzLines.map((l) => l.text), this.today());
      if (!mrz) continue;
      const numbers = mrz.length === 3 ? await this.readPersonalNumbers(w, buf, mrzLines[0]!) : { nif: null, niss: null };
      return { ...empty(), kind: kindFromText(data.text), mrz, nif: numbers.nif, niss: numbers.niss };
    }
    const kind = kindFromText(firstText);
    return kind ? { ...empty(), kind } : null;
  }

  /** NIF/NISS: várias leituras só de dígitos da faixa acima da MRZ; ganha o mais lido que passa o controlo. */
  private async readPersonalNumbers(w: Worker, buf: Buffer, firstMrzLine: OcrLine): Promise<{ nif: string | null; niss: string | null }> {
    const meta = await sharp(buf).metadata();
    const h = firstMrzLine.bbox.y1 - firstMrzLine.bbox.y0;
    const left = Math.max(0, Math.round(firstMrzLine.bbox.x0));
    const width = (meta.width ?? WIDTH) - left;
    const texts: string[] = [];
    await w.setParameters({ tessedit_char_whitelist: "0123456789", tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    try {
      for (const v of NUMBER_VARIANTS) {
        const top = Math.max(0, Math.round(firstMrzLine.bbox.y0 - v.band * h));
        const height = Math.round(firstMrzLine.bbox.y0 - 0.8 * h) - top;
        if (height <= 0 || width <= 0) continue;
        let img = sharp(buf).extract({ left, top, width, height });
        if (v.scale > 1) img = img.resize({ width: width * v.scale });
        texts.push((await w.recognize(await img.threshold(v.threshold).png().toBuffer())).data.text);
        const found = pickPersonalNumbers(texts);
        if (found.nifVotes >= 2 && found.nissVotes >= 2) break;
      }
    } finally {
      await w.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: PSM.AUTO });
    }
    const { nif, niss } = pickPersonalNumbers(texts);
    return { nif, niss };
  }

  private getWorker(): Promise<Worker> {
    if (this.idle) clearTimeout(this.idle);
    // Dados do idioma guardados na pasta temporária (descarregados uma vez).
    this.worker ??= createWorker("eng", 1, { cachePath: tmpdir() });
    return this.worker;
  }

  private scheduleRelease(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      const w = this.worker;
      this.worker = null;
      void w?.then((x) => x.terminate()).catch(() => undefined);
    }, IDLE_MS);
    this.idle.unref();
  }
}

function empty(): RawDocumentReading {
  return { kind: null, givenNames: null, surname: null, documentNumber: null, birthDate: null, sex: null, nationality: null, expiryDate: null, nif: null, niss: null, mrz: null };
}
