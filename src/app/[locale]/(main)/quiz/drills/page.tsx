import type { Metadata } from "next";
import { DrillClient } from "@/components/quiz/drill-client";
import { pageAlternates } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: "60-Second Luau Drill — Beat the Clock",
    description:
      "A timed sprint through hard Luau questions. Answer as many as you can in 60 seconds — your best score is saved to your profile.",
    alternates: pageAlternates("/quiz/drills", locale),
  };
}

export default function DrillsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10">
      <DrillClient />
    </div>
  );
}
