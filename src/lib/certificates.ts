import { prisma } from "@/lib/prisma";
import { getCourseStructure } from "@/lib/lessons";
import { getCompletions } from "@/lib/completions";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import { moderateName } from "@/lib/profanity";
import type { ProgressSnapshot } from "@/lib/sync-types";
import {
  collectCompletedSections,
  type CompletedSection,
  type SectionSlugList,
} from "@/lib/section-completion";
import {
  parseCertificateRef,
  type CertificateScope,
} from "@/lib/certificate-refs";

/** The course sections, reduced to what certificate derivation needs. */
function certificateSections(): SectionSlugList[] {
  return getCourseStructure().map((section) => ({
    id: section.id,
    title: section.title,
    slugs: section.lessons.map((lesson) => lesson.slug),
  }));
}

/**
 * A learner's section certificates. A section shows only while every lesson
 * in that section is complete in the saved progress, using the same real
 * course list as the rest of the app. A stored `SectionCompletion` row is not
 * enough on its own: content added after the learner finished must not show a
 * certificate for lessons they have not done.
 */
export async function getCompletedSectionCertificates(
  progress: ProgressSnapshot | null
): Promise<CompletedSection[]> {
  return collectCompletedSections(
    certificateSections(),
    progress?.lessons ?? null
  );
}

/** A certificate someone can point a friend at. Serialized for public pages. */
export interface ShareableCertificate {
  handle: string;
  name: string;
  scope: CertificateScope;
  /** Display title of the thing completed (English section title or stored
   * course title — callers localize course titles via courseTitleKey). */
  title: string | null;
  completedAt: string;
}

/**
 * Resolves a public certificate for any viewer (no session required). Returns
 * null for unknown handles, malformed refs, unknown sections, or anything the
 * target user hasn't actually completed — so forged links 404.
 *
 * A section certificate resolves only while every lesson in that section is
 * complete in the saved progress. A stored `SectionCompletion` row is not a
 * substitute for the current lesson list.
 */
export async function getShareableCertificate(
  handle: string,
  ref: string,
  viewerId?: string | null
): Promise<ShareableCertificate | null> {
  const scope = parseCertificateRef(ref);
  if (!scope) return null;

  const user = await prisma.user.findUnique({
    where: { handle },
    select: {
      id: true,
      publicProfile: true,
      name: true,
      progress: { select: { data: true } },
    },
  });
  if (!user) return null;
  // Same gate as /u/<handle>: a private profile is visible only to its owner.
  // Without this, any handle could be walked against every public ref to learn
  // what that learner finished.
  if (!user.publicProfile && user.id !== viewerId) return null;

  const progress = sanitizeSnapshot(
    user.progress?.data as Partial<ProgressSnapshot> | null | undefined
  );

  if (scope.kind === "course") {
    const completion = await prisma.courseCompletion.findUnique({
      where: {
        userId_courseId: { userId: user.id, courseId: scope.courseId },
      },
    });
    if (!completion) return null;
    // The date is the lesson record that earned the certificate, not the
    // stored row (which can be stale or clamped). The row is the fallback.
    const derived = getCompletions(progress).find(
      (entry) => entry.courseId === scope.courseId
    );
    return {
      handle,
      name: moderateName(user.name),
      scope,
      title: completion.title,
      completedAt: derived?.completedAt ?? completion.completedAt.toISOString(),
    };
  }

  const section = getCourseStructure().find(
    (entry) => entry.id === scope.sectionId
  );
  if (!section || section.lessons.length === 0) return null;

  const completedAt = collectCompletedSections(
    [
      {
        id: section.id,
        title: section.title,
        slugs: section.lessons.map((lesson) => lesson.slug),
      },
    ],
    progress.lessons
  )[0]?.completedAt;
  if (!completedAt) return null;

  return {
    handle,
    name: moderateName(user.name),
    scope,
    title: section.title,
    completedAt,
  };
}
