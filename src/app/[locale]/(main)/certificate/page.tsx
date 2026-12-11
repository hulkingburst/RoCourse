import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getCloudState } from "@/lib/sync-api";
import { ensureHandle } from "@/lib/users";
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

  const [state, handle] = await Promise.all([
    getCloudState(session.user.id),
    ensureHandle(session.user.id),
  ]);
  const completions = state.completions ?? [];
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
      initialCourseId={initialCourseId}
      initialSectionId={initialSectionId}
    />
  );
}
