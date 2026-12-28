import type { Metadata } from "next";
import { MergeTool } from "./MergeTool";

export const metadata: Metadata = { title: "Merge PDFs" };

export default function MergePage() {
  return <MergeTool />;
}
