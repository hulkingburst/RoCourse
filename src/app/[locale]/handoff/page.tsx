import type { Metadata } from "next";
import { FeedbackBanner } from "@/components/layout/feedback-banner";
import { HandoffClient } from "@/components/handoff/handoff-client";

export const metadata: Metadata = {
  title: "Progress handoff",
  robots: { index: false, follow: false },
};

export default function HandoffPage() {
  return (
    <>
      <FeedbackBanner />
      <HandoffClient />
    </>
  );
}
