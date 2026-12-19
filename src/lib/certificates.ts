import { prisma } from "@/lib/prisma";
import { getCourseStructure } from "@/lib/lessons";
import { boundCompletedAt, getVerifiedCompletions } from "@/lib/completions";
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
 * Unions the sections a progress blob derives today with the durable
 * `SectionCompletion` rows. A stored row is proof: content added after the
 * learner finished cannot remove a certificate, and the stored completion date
 * wins over a later re-derivation. The result follows course order.
 */
export function unionSectionCompletions(
  sections: readonly SectionSlugList[],
  derived: readonly CompletedSection[],
  stored: readonly { sectionId: string; completedAt: Date }[]
): CompletedSection[] {
  const derivedBySection = new Map(
    derived.map((entry) => [entry.sectionId, entry])
  );
  const storedBySection = new Map(
    stored.map((entry) => [entry.sectionId, entry.completedAt])
  );

  const completed: CompletedSection[] = [];
  for (const section of sections) {
    const proof = storedBySection.get(section.id);
    const fresh = derivedBySection.get(section.id);
    // A stored row for a section that no longer exists in the course cannot be
    // labelled or rendered, so only current sections are returned — the same
    // set the certificate pages and shared links can show.
    if (!proof && !fresh) continue;
    completed.push({
      sectionId: section.id,
      title: section.title,
      completedAt: proof ? proof.toISOString() : fresh!.completedAt,
    });
  }
  return completed;
}

/**
 * A learner's section certificates: durable rows plus anything their saved
 * progress derives that has not been recorded yet (a device that has not
 * synced since `SectionCompletion` shipped). Never narrower than either half.
 */
export async function getCompletedSectionCertificates(
  userId: string,
  progress: ProgressSnapshot | null
): Promise<CompletedSection[]> {
  const sections = certificateSections();
  const derived = collectCompletedSections(
    sections,
    progress?.lessons ?? null
  );
  const stored = await prisma.sectionCompletion.findMany({
    where: { userId },
    select: { sectionId: true, completedAt: true },
  });
  return unionSectionCompletions(sections, derived, stored);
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
 * Section certificates read the durable row first. That is what keeps an old
 * shared link working after the section gained a lesson the learner has not
 * taken yet; the derived list is the fallback for learners who have not synced
 * since `SectionCompletion` started recording.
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
    const derived = getVerifiedCompletions(progress).find(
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

  const stored = await prisma.sectionCompletion.findUnique({
    where: {
      userId_sectionId: { userId: user.id, sectionId: section.id },
    },
    select: { completedAt: true },
  });
  if (stored) {
    return {
      handle,
      name: moderateName(user.name),
      scope,
      title: section.title,
      completedAt: stored.completedAt.toISOString(),
    };
  }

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
    completedAt: boundCompletedAt(completedAt),
  };
}
