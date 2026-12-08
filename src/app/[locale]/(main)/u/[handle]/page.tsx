import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getProfileVisibility, getPublicProfile } from "@/lib/users";
import { PublicProfileView } from "@/components/profile/public-profile";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string; locale: string }>;
}): Promise<Metadata> {
  const { handle, locale } = await params;
  const session = await auth();
  const profile = await getPublicProfile(handle, session?.user?.id);
  // Profiles are private by default, so they are never listed in search
  // results — not even when the learner makes one public. A shared link works;
  // an indexed page would make the handle and its stats discoverable.
  const robots = { index: false, follow: false } as const;
  if (!profile) {
    const t = await getTranslations({ locale, namespace: "userProfile" });
    const visibility = await getProfileVisibility(handle);
    return {
      title: visibility === "private" ? t("privateTitle") : t("notFoundTitle"),
      robots,
    };
  }
  const t = await getTranslations({ locale, namespace: "userProfile" });
  return {
    title: t("progressTitle", { name: profile.name }),
    description: t("progressDescription", {
      name: profile.name,
      completed: profile.stats.lessonsCompleted,
      total: profile.totalLessons,
    }),
    alternates: { canonical: `/u/${handle}` },
    robots,
  };
}

export default async function UserProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const session = await auth();
  const profile = await getPublicProfile(handle, session?.user?.id);
  if (!profile) {
    const visibility = await getProfileVisibility(handle);
    if (visibility !== "private") notFound();
    const t = await getTranslations("userProfile");
    return (
      <div className="mx-auto max-w-xl px-6 py-16 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("privateTitle")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("privateBody")}</p>
      </div>
    );
  }

  return <PublicProfileView profile={profile} />;
}
