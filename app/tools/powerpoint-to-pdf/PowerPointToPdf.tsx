"use client";

import { Help } from "@/components/Fields";
import { OfficeScreen } from "@/components/OfficeScreen";

export function PowerPointToPdf() {
  return (
    <OfficeScreen
      app="powerpoint"
      title="PowerPoint to PDF"
      description="Turn presentations into PDFs. One slide becomes one page."
      help={<Help>Animations and videos become still pictures. Hidden slides and notes are left out.</Help>}
    />
  );
}
