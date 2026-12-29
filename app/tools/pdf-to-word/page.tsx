import type { Metadata } from "next";
import { WordTool } from "./WordTool";

export const metadata: Metadata = { title: "PDF to Word" };

export default function PdfToWordPage() {
  return <WordTool />;
}
