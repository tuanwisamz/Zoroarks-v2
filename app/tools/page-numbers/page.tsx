import type { Metadata } from "next";
import { NumbersTool } from "./NumbersTool";

export const metadata: Metadata = { title: "Add page numbers" };

export default function PageNumbersPage() {
  return <NumbersTool />;
}
