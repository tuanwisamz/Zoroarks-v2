export type ToolGroup = "Convert to PDF" | "Convert from PDF" | "Images" | "Organize" | "Optimize" | "Edit";

export interface Tool {
  id: string;
  name: string;
  description: string;
  group: ToolGroup;
  /** False until the tool passes the checklist in docs/FEATURES.md. */
  ready: boolean;
}

export const toolGroups: ToolGroup[] = ["Convert to PDF", "Convert from PDF", "Images", "Organize", "Optimize", "Edit"];

/** All 19 tools, in the order of docs/FEATURES.md. */
export const tools = [
  { id: "word-to-pdf", name: "Word to PDF", description: "Turn DOC and DOCX files into PDFs", group: "Convert to PDF", ready: false },
  { id: "powerpoint-to-pdf", name: "PowerPoint to PDF", description: "One slide becomes one page", group: "Convert to PDF", ready: false },
  { id: "excel-to-pdf", name: "Excel to PDF", description: "Fit wide sheets to the page", group: "Convert to PDF", ready: false },
  { id: "pdf-to-word", name: "PDF to Word", description: "Get a document you can edit", group: "Convert from PDF", ready: false },
  { id: "pdf-to-powerpoint", name: "PDF to PowerPoint", description: "One page becomes one slide", group: "Convert from PDF", ready: false },
  { id: "pdf-to-excel", name: "PDF to Excel", description: "Take tables out of a PDF", group: "Convert from PDF", ready: false },
  { id: "pdf-to-markdown", name: "PDF to Markdown", description: "Keep headings, lists and tables", group: "Convert from PDF", ready: false },
  { id: "image-converter", name: "Image converter", description: "Turn HEIC, CR3 and other photos into JPG or PNG", group: "Images", ready: false },
  { id: "merge", name: "Merge", description: "Join several PDFs in your order", group: "Organize", ready: true },
  { id: "split", name: "Split", description: "Cut a PDF by page range", group: "Organize", ready: false },
  { id: "remove-pages", name: "Remove pages", description: "Delete the pages you choose", group: "Organize", ready: false },
  { id: "extract-pages", name: "Extract pages", description: "Save chosen pages as a new PDF", group: "Organize", ready: false },
  { id: "reorder-pages", name: "Reorder pages", description: "Drag pages into a new order", group: "Organize", ready: false },
  { id: "rotate", name: "Rotate", description: "Turn some pages or the whole file", group: "Organize", ready: false },
  { id: "crop", name: "Crop", description: "Trim the margins", group: "Organize", ready: false },
  { id: "compress", name: "Compress", description: "Make a PDF smaller", group: "Optimize", ready: false },
  { id: "repair", name: "Repair", description: "Recover pages from a damaged PDF", group: "Optimize", ready: false },
  { id: "ocr", name: "OCR", description: "Make scanned pages searchable, in English", group: "Optimize", ready: false },
  { id: "page-numbers", name: "Page numbers", description: "Choose the position, size and first number", group: "Edit", ready: false },
] as const satisfies readonly Tool[];

export type ToolId = (typeof tools)[number]["id"];
