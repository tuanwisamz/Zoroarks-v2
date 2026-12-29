import type { Metadata } from "next";
import { CompressTool } from "./CompressTool";

export const metadata: Metadata = { title: "Compress PDFs" };

export default function CompressPage() {
  return <CompressTool />;
}
