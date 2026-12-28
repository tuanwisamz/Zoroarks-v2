import type { Metadata } from "next";
import { SplitTool } from "./SplitTool";

export const metadata: Metadata = { title: "Split PDFs" };

export default function SplitPage() {
  return <SplitTool />;
}
