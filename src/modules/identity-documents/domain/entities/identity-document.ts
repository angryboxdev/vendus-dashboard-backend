/**
 * Documentos de identificação aceites ao criar um colaborador. Os slugs são os
 * mesmos das categorias fixas do motor de documentos (módulo documents,
 * `IDENTIFICATION_DOCUMENT_CATEGORIES`), para o frontend poder guardar o
 * ficheiro na ficha sem tradução.
 */
export const IDENTITY_DOCUMENT_KINDS = ["cartao_cidadao", "titulo_residencia", "passaporte"] as const;
export type IdentityDocumentKind = (typeof IDENTITY_DOCUMENT_KINDS)[number];

export const isIdentityDocumentKind = (v: unknown): v is IdentityDocumentKind =>
  typeof v === "string" && (IDENTITY_DOCUMENT_KINDS as readonly string[]).includes(v);

/** Sexo como vem no documento (MRZ: M, F ou `<` = não indicado). */
export type DocumentSex = "M" | "F";

/**
 * O que o leitor (IA) devolve de um documento encontrado num ficheiro, tal como
 * impresso — ainda sem validação. Datas em `YYYY-MM-DD`; nacionalidade em
 * código de país (ISO alfa-3 da MRZ ou alfa-2).
 */
export interface RawDocumentReading {
  kind: IdentityDocumentKind | null;
  givenNames: string | null;
  surname: string | null;
  documentNumber: string | null;
  birthDate: string | null;
  sex: string | null;
  nationality: string | null;
  expiryDate: string | null;
  nif: string | null;
  niss: string | null;
  /** Linhas da zona de leitura ótica, se visíveis (2×44 no passaporte, 3×30 no CC/TR). */
  mrz: string[] | null;
}

/** Campos de um documento já validados e normalizados. */
export interface IdentityFields {
  firstName: string | null;
  lastName: string | null;
  documentNumber: string | null;
  birthDate: string | null;
  sex: DocumentSex | null;
  /** ISO 3166-1 alfa-2 (ex.: PT, BR, NP). */
  nationality: string | null;
  expiryDate: string | null;
  nif: string | null;
  niss: string | null;
}

/** Um documento lido de um ficheiro, pronto a mostrar e (depois de criar a ficha) a guardar. */
export interface ReadDocument {
  /** Índice do ficheiro no pedido (um ficheiro pode trazer mais de um documento). */
  fileIndex: number;
  fileName: string;
  kind: IdentityDocumentKind | null;
  fields: IdentityFields;
  /** A MRZ foi lida e os dígitos de controlo conferem. */
  mrzVerified: boolean;
  /** O nome veio da zona impressa (com acentos) e não só da MRZ (sem acentos, cortada). */
  namesFromPrint: boolean;
  warnings: string[];
}

/** Campos da ficha que a importação sabe preencher (nomes do módulo people). */
export const SUGGESTED_FIELDS = ["firstName", "lastName", "birthDate", "gender", "nationality", "idCardNumber", "nif", "niss"] as const;
export type SuggestedField = (typeof SUGGESTED_FIELDS)[number];

export interface FieldSource {
  value: string;
  fileIndex: number;
  kind: IdentityDocumentKind | null;
}

/** O mesmo campo com valores diferentes em documentos diferentes — escolhe a pessoa. */
export interface FieldConflict {
  field: SuggestedField;
  chosen: string;
  options: FieldSource[];
}

export interface IdentityImportResult {
  documents: ReadDocument[];
  /** Valor sugerido por campo (só os encontrados). `gender` vem como M/F. */
  suggested: Partial<Record<SuggestedField, string>>;
  /** De que documento veio cada sugestão. */
  sources: Partial<Record<SuggestedField, FieldSource>>;
  conflicts: FieldConflict[];
}
