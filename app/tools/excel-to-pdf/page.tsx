import type { Metadata } from "next";
import { ExcelToPdf } from "./ExcelToPdf";

export const metadata: Metadata = { title: "Excel to PDF" };

export default function ExcelToPdfPage() {
  return <ExcelToPdf />;
}
