import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getVerifiedCompletions } from "@/lib/completions";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import { getCloudState } from "@/lib/sync-api";
import { ensureHandle } from "@/lib/users";
import { isPublicProfileVisible } from "@/lib/account";
import { getCompletedSectionCertificates } from "@/lib/certificates";
import { findAlmostCompleteSections } from "@/lib/section-completion";
import { getCourseStructure } from "@/lib/lessons";
import { CertificateClient } from "@/components/certificate/certificate-client";
import { CertificateEmptyState } from "@/components/certificate/certificate-empty";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "certificate" });
  return {
    title: t("metadataTitle"),
    description: t("metadataDescription"),
    robots: { index: false, follow: true },
    alternates: { canonical: "/certificate" },
  };
}

export default async function CertificatePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { course, section } = await searchParams;
  const initialCourseId = typeof course === "string" ? course : null;
  const initialSectionId = typeof section === "string" ? section : null;

  const session = await auth();
  if (!session?.user?.id) {
    return <CertificateEmptyState signedIn={false} />;
  }

  const [state, handle, isPublic] = await Promise.all([
    getCloudState(session.user.id),
    ensureHandle(session.user.id),
    isPublicProfileVisible(session.user.id),
  ]);
  // The date on a certificate is the lesson record that earned it, not the
  // page load time and not a stored row that may have drifted. The stored row
  // is the fallback when the saved progress has no matching completion.
  const derivedDates = new Map(
    getVerifiedCompletions(sanitizeSnapshot(state.progress)).map((completion) => [
      completion.courseId,
      completion.completedAt,
    ])
  );
  const completions = (state.completions ?? []).map((completion) => ({
    ...completion,
    completedAt: derivedDates.get(completion.courseId) ?? completion.completedAt,
  }));
  const sections = await getCompletedSectionCertificates(
    session.user.id,
    state.progress
  );
  if (completions.length === 0 && sections.length === 0) {
    const almost =
      findAlmostCompleteSections(
        getCourseStructure(),
        state.progress?.lessons ?? null
      )[0] ?? null;
    return <CertificateEmptyState signedIn almost={almost} />;
  }

  const name =
    session.user.name ??
    (session.user.email ? session.user.email.split("@")[0] : null) ??
    "Learner";

  return (
    <CertificateClient
      name={name}
      completions={completions.map((completion) => ({
        courseId: completion.courseId,
        title: completion.title,
        completedAt: completion.completedAt,
      }))}
      sections={sections}
      handle={handle}
      isPublic={isPublic}
      initialCourseId={initialCourseId}
      initialSectionId={initialSectionId}
    />
  );
}
