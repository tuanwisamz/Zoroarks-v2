"use client";

import { Help } from "@/components/Fields";
import { OfficeScreen } from "@/components/OfficeScreen";

export function WordToPdf() {
  return (
    <OfficeScreen
      app="word"
      title="Word to PDF"
      description="Turn Word documents into PDFs that look the same everywhere."
      help={<Help>Compare the PDF with your document before you share it. A page may end at a different line.</Help>}
    />
  );
}
