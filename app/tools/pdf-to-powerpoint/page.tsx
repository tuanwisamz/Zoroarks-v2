import type { Metadata } from "next";
import { PowerPointTool } from "./PowerPointTool";

export const metadata: Metadata = { title: "PDF to PowerPoint" };

export default function PdfToPowerPointPage() {
  return <PowerPointTool />;
}
