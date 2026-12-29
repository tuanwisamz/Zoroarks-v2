import type { Metadata } from "next";
import { ExcelTool } from "./ExcelTool";

export const metadata: Metadata = { title: "PDF to Excel" };

export default function PdfToExcelPage() {
  return <ExcelTool />;
}
