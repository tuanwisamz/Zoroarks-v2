import type { Metadata } from "next";
import { PowerPointToPdf } from "./PowerPointToPdf";

export const metadata: Metadata = { title: "PowerPoint to PDF" };

export default function PowerPointToPdfPage() {
  return <PowerPointToPdf />;
}
