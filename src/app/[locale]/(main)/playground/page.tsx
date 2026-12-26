import type { Metadata } from "next";
import { PlaygroundClient } from "@/components/playground/playground-client";
import { pageAlternates } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: "Luau Playground — Run Luau Code Online",
    description:
      "Write and run Luau code in your browser. Experiment with Roblox scripting, functions, loops, tables and more — no Studio install needed.",
    alternates: pageAlternates("/playground", locale),
  };
}

export default function PlaygroundPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-10">
      <PlaygroundClient />
    </div>
  );
}
