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
const WORD_FILES = ".doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const POWERPOINT_FILES = ".ppt,.pptx,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation";
const EXCEL_FILES = ".xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PHOTO_FILES = `.jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif,${RAW_ENDINGS}`;

export const fileKinds = {
  pdf: { noun: "PDF", choose: "Choose PDF files", dropMore: "Drop more PDF files here", accept: PDF_FILES },
  photo: { noun: "photo", choose: "Choose photos", dropMore: "Drop more photos here", accept: PHOTO_FILES },
  word: { noun: "Word document", choose: "Choose Word documents", dropMore: "Drop more Word documents here", accept: WORD_FILES },
  powerpoint: { noun: "presentation", choose: "Choose presentations", dropMore: "Drop more presentations here", accept: POWERPOINT_FILES },
  excel: { noun: "workbook", choose: "Choose Excel workbooks", dropMore: "Drop more Excel workbooks here", accept: EXCEL_FILES },
  any: {
    noun: "file",
    choose: "Choose files",
    dropMore: "Drop more files here",
    accept: [PDF_FILES, WORD_FILES, POWERPOINT_FILES, EXCEL_FILES, PHOTO_FILES].join(),
  },
} as const satisfies Record<string, FileKind>;
