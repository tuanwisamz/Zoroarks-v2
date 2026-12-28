import type { Metadata } from "next";
import { ExtractTool } from "./ExtractTool";

export const metadata: Metadata = { title: "Extract pages" };

export default function ExtractPagesPage() {
  return <ExtractTool />;
}
