/**
 * QR codes de uma fotografia ou digitalização (JPG/PNG), lidos localmente — sem IA e sem rede
 * (2026-12-13). Devolve o texto de cada QR encontrado (pode haver vários: o da AT e outros, como
 * promoções); escolher o da AT é do domínio. Lista vazia quando não há QR legível.
 */
export interface ImageQrReaderPort {
  read(fileBuffer: Buffer, mimeType: string): Promise<string[]>;
}
