import type { Metadata } from "next";
import { RotateTool } from "./RotateTool";

export const metadata: Metadata = { title: "Rotate PDFs" };

export default function RotatePage() {
  return <RotateTool />;
}
