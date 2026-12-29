import type { Metadata } from "next";
import { WordToPdf } from "./WordToPdf";

export const metadata: Metadata = { title: "Word to PDF" };

export default function WordToPdfPage() {
  return <WordToPdf />;
}
