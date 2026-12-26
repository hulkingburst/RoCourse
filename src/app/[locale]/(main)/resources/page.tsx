import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Plus } from "lucide-react";
import { getAcceptedResources } from "@/lib/resources";
import { ResourcesCatalog } from "@/components/resources/resources-catalog";
import { Button } from "@/components/ui/button";
import { pageAlternates } from "@/lib/seo";

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: "Free Roblox Scripts, Assets & Tools",
    description:
      "Hand-picked community resources for Roblox development: scripts, asset packs, UI modules and more. Every item is reviewed before it's listed.",
    alternates: pageAlternates("/resources", locale),
  };
}

export default async function ResourcesPage() {
  const t = await getTranslations("resources");
  const resources = await getAcceptedResources();

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("pageTitle")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("pageIntro")}</p>
        </div>
        <Button asChild>
          <Link href="/submit">
            <Plus className="h-4 w-4" />
            {t("submitAction")}
          </Link>
        </Button>
      </div>
      <ResourcesCatalog resources={resources} />
    </div>
  );
}
