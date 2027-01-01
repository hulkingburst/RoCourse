import { describe, expect, it } from "vitest";
import { isAnswerCorrect } from "@/components/activities/grading";
import { readLesson, readLessonMetas, readSearchEntries } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";
import { CONTENT_SNAPSHOT } from "@/lib/content-snapshot";
import { routing } from "@/i18n/routing";

const LESSON_SLUG = "badge-service";

describe("badge-service lesson", () => {
  it("sits at the end of gameplay after quest-systems with backward prerequisites", () => {
    const metas = readLessonMetas();
    const lesson = metas.find((meta) => meta.slug === LESSON_SLUG);
    const quests = metas.find((meta) => meta.slug === "quest-systems");
    const remotes = metas.find((meta) => meta.slug === "remotes");
    const guis = metas.find((meta) => meta.slug === "guis");
    const clicker = metas.find((meta) => meta.slug === "clicker");
    expect(lesson, "badge-service should exist").toBeDefined();
    expect(quests, "quest-systems should exist").toBeDefined();
    expect(remotes, "remotes should exist").toBeDefined();
    expect(guis, "guis should exist").toBeDefined();
    expect(clicker, "clicker should exist").toBeDefined();

    expect(lesson!.sectionId).toBe("gameplay");
    expect(lesson!.order).toBe(quests!.order + 1);
    expect(lesson!.prerequisites).toEqual(["remotes", "guis", "clicker"]);

    const section = metas
      .filter((meta) => meta.sectionId === "gameplay")
      .sort((a, b) => a.order - b.order);
    expect(section[section.length - 1]?.slug).toBe(LESSON_SLUG);
    expect(section.findIndex((meta) => meta.slug === LESSON_SLUG)).toBe(
      section.findIndex((meta) => meta.slug === "quest-systems") + 1
    );
    expect(new Set(section.map((meta) => meta.order)).size).toBe(section.length);

    const lessonIndex = metas.findIndex((meta) => meta.slug === LESSON_SLUG);
    expect(metas[lessonIndex + 1]?.slug).toBe("recap-gameplay");

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before badge-service`).toBe(true);
    }
  });

  it("has one graded activity that fixes an award call running on the client", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const activitySteps = steps.filter((step) => step.hasActivity);
    expect(activitySteps).toHaveLength(1);
    expect(lesson!.meta.activityCount).toBe(1);
    expect(lesson!.meta.activitySteps).toHaveLength(1);

    const step = activitySteps[0];
    expect(step.source).toContain("<FixBug");
    expect(step.source).toContain("LocalScript in StarterPlayerScripts");
    expect(step.source).toContain("BadgeService:AwardBadgeAsync(player.UserId, BADGE_ID)");
    expect(step.source).toContain("badgeEvent.OnClientEvent");
    expect(step.source).toContain("showToast()");
    expect(lesson!.meta.activitySteps).toContain(steps.indexOf(step));

    // The accepted fix passes the same grader FixBug uses; the buggy line fails.
    const fixes = ["showToast()"];
    expect(isAnswerCorrect("showToast()", fixes)).toBe(true);
    expect(isAnswerCorrect("  showToast( )  ", fixes)).toBe(true);
    expect(
      isAnswerCorrect("BadgeService:AwardBadgeAsync(player.UserId, BADGE_ID)", fixes)
    ).toBe(false);
    expect(isAnswerCorrect("showToast", fixes)).toBe(false);
    expect(isAnswerCorrect("badgeEvent:FireServer()", fixes)).toBe(false);
  });

  it("covers BadgeService, ownership checks, server-only awards, the toast and badge setup", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    for (const required of [
      "BadgeService",
      "AwardBadgeAsync",
      "UserHasBadgeAsync",
      "Creator Dashboard",
      "Copy Asset ID",
      "Badge is Enabled",
      "ServerScriptService",
      "StarterPlayerScripts",
      "ReplicatedStorage",
      "RemoteEvent",
      "OnClientEvent",
      "FireClient",
      "pcall",
      "LocalScript",
      "server-only",
      "ScreenGui",
      "TextLabel",
      "Badge awarded!",
      "Coins",
      "handled",
    ]) {
      expect(content, `lesson should mention ${required}`).toContain(required);
    }
    // Older `AwardBadge` must be named as deprecated, separately from AwardBadgeAsync.
    expect(content).toMatch(/AwardBadge(?!Async)/);
    expect(content).toContain("deprecated");
    expect(content).toContain("Next: Recap — your first game systems");
  });

  it("is in the content snapshot, search prose and both locales", () => {
    expect(CONTENT_SNAPSHOT.metas.map((meta) => meta.slug)).toContain(
      LESSON_SLUG
    );
    const sentences = (
      CONTENT_SNAPSHOT.bodies as Record<string, string[]>
    )[LESSON_SLUG];
    expect(Array.isArray(sentences)).toBe(true);
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences.join(" ")).toContain("BadgeService");

    const search = readSearchEntries().find(
      (entry) => entry.slug === LESSON_SLUG
    );
    expect(search?.body.join(" ")).toContain("UserHasBadgeAsync");

    // Lesson pages are generated for every locale, Spanish included.
    expect(routing.locales).toContain("es");
  });
});
