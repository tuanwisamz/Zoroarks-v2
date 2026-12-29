import type { Metadata } from "next";
import { ConverterTool } from "./ConverterTool";

export const metadata: Metadata = { title: "Convert photos" };

export default function ImageConverterPage() {
  return <ConverterTool />;
}
