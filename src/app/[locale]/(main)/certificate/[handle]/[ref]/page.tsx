import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getShareableCertificate } from "@/lib/certificates";
import { courseTitleKey } from "@/lib/course-titles";
import { CertificateShared } from "@/components/certificate/certificate-shared";

export const dynamic = "force-dynamic";

const PRIVATE_ROBOTS = { index: false, follow: false } as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; handle: string; ref: string }>;
}): Promise<Metadata> {
  const { locale, handle, ref } = await params;
  const t = await getTranslations({ locale, namespace: "certificateShare" });
  const session = await auth();
  const certificate = await getShareableCertificate(handle, ref, session?.user?.id);
  if (!certificate) {
    return { title: t("notFoundTitle"), robots: PRIVATE_ROBOTS };
  }

  const course = await getTranslations({ locale, namespace: "course" });
  const sections = await getTranslations({ locale, namespace: "section" });
  const title =
    certificate.scope.kind === "course"
      ? course(courseTitleKey(certificate.scope.courseId))
      : certificate.scope.kind === "section" &&
          sections.has(certificate.scope.sectionId)
        ? sections(certificate.scope.sectionId)
        : certificate.title ?? "";

  return {
    title: t("metaTitle", { title }),
    description: t("metaDescription", { title }),
    alternates: { canonical: `/certificate/${handle}/${ref}` },
    robots: PRIVATE_ROBOTS,
  };
}

export default async function SharedCertificatePage({
  params,
}: {
  params: Promise<{ handle: string; ref: string }>;
}) {
  const { handle, ref } = await params;
  const session = await auth();
  const certificate = await getShareableCertificate(handle, ref, session?.user?.id);
  if (!certificate) notFound();

  const course = await getTranslations("course");
  const sections = await getTranslations("section");
  const title =
    certificate.scope.kind === "course"
      ? course(courseTitleKey(certificate.scope.courseId))
      : certificate.scope.kind === "section" &&
          sections.has(certificate.scope.sectionId)
        ? sections(certificate.scope.sectionId)
        : certificate.title ?? "";

  return (
    <CertificateShared
      handle={handle}
      refCode={ref}
      name={certificate.name}
      title={title}
      completedAt={certificate.completedAt}
      isSection={certificate.scope.kind === "section"}
      sectionId={
        certificate.scope.kind === "section"
          ? certificate.scope.sectionId
          : undefined
      }
    />
  );
}