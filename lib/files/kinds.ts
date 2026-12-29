/** The words and file endings for what a tool takes. */
export interface FileKind {
  /** For counting: "3 PDFs are ready". */
  noun: string;
  choose: string;
  dropMore: string;
  accept: string;
}

const PDF_FILES = ".pdf,application/pdf";
const RAW_ENDINGS = ".cr3,.cr2,.crw,.nef,.nrw,.arw,.srf,.sr2,.dng,.raf,.orf,.rw2,.pef,.srw,.raw,.rwl,.3fr,.iiq,.erf,.mrw,.x3f";
const PHOTO_FILES = `.jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif,${RAW_ENDINGS}`;

export const fileKinds = {
  pdf: { noun: "PDF", choose: "Choose PDF files", dropMore: "Drop more PDF files here", accept: PDF_FILES },
  photo: { noun: "photo", choose: "Choose photos", dropMore: "Drop more photos here", accept: PHOTO_FILES },
  any: { noun: "file", choose: "Choose files", dropMore: "Drop more files here", accept: `${PDF_FILES},${PHOTO_FILES}` },
} as const satisfies Record<string, FileKind>;
