import type { Metadata } from "next";
import { HandoffClient } from "@/components/handoff/handoff-client";

export const metadata: Metadata = {
  title: "Progress handoff",
  robots: { index: false, follow: false },
};

export default function HandoffPage() {
  return <HandoffClient />;
}
