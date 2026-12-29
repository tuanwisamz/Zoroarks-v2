"use client";

import { useState } from "react";
import { Choice, Help } from "@/components/Fields";
import { OfficeScreen } from "@/components/OfficeScreen";
import type { SheetMode } from "@/engines/office/to-pdf";

const modes: Record<SheetMode, string> = {
  fit: "Fit all columns on the page",
  excel: "Same as Excel prints it",
  "one-page": "Each sheet on one page",
};

const explained: Record<SheetMode, string> = {
  fit: "Wide sheets become smaller and turn sideways. Sheets that already fit stay the same.",
  excel: "Columns that do not fit go to a page of their own.",
  "one-page": "Each page becomes as large as its sheet. Good for reading on a screen, not for printing.",
};

export function ExcelToPdf() {
  const [mode, setMode] = useState<SheetMode>("fit");
  return (
    <OfficeScreen
      app="excel"
      title="Excel to PDF"
      description="Turn workbooks into PDFs, with wide sheets made to fit."
      sheets={mode}
      choices={
        <>
          <Choice label="Wide sheets" options={modes} value={mode} onChange={setMode} />
          <Help>{explained[mode]}</Help>
        </>
      }
      help={<Help>Every sheet is included, except hidden ones.</Help>}
    />
  );
}
