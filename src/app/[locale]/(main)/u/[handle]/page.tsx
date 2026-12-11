import * as React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getPublicProfile } from "@/lib/users";
import { PublicProfileView } from "@/components/profile/public-profile";

export const dynamic = "force-dynamic";

// Metadata and the page render in the same request; the cache keeps the profile
// build to one read instead of two.
const readPublicProfile = React.cache(
  (handle: string, viewerId?: string | null) =>
    getPublicProfile(handle, viewerId)
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string; locale: string }>;
}): Promise<Metadata> {
  const { handle, locale } = await params;
  const session = await auth();
  const profile = await readPublicProfile(handle, session?.user?.id);
  // Profiles are public by default but never listed in search results. A
  // shared link works; an indexed page would make the handle and its stats
  // discoverable.
  const robots = { index: false, follow: false } as const;
  if (!profile) {
    // Private and unknown handles are deliberately indistinguishable: the same
    // 404 page and title, so the route is not an enumeration oracle.
    const t = await getTranslations({ locale, namespace: "userProfile" });
    return { title: t("notFoundTitle"), robots };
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
  const profile = await readPublicProfile(handle, session?.user?.id);
  // A private handle takes the same path as a missing one, so both render the
  // identical not-found page and the route stays closed as an oracle.
  if (!profile) notFound();

  return <PublicProfileView profile={profile} />;
}
