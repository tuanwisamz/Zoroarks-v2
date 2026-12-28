import type { Metadata } from "next";
import { CropTool } from "./CropTool";

export const metadata: Metadata = { title: "Crop a PDF" };

export default function CropPage() {
  return <CropTool />;
}
