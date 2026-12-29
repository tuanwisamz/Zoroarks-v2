import type { Metadata } from "next";
import { MarkdownTool } from "./MarkdownTool";

export const metadata: Metadata = { title: "PDF to Markdown" };

export default function PdfToMarkdownPage() {
  return <MarkdownTool />;
}
