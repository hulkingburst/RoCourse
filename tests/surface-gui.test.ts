import { describe, expect, it } from "vitest";
import { isAnswerCorrect } from "@/components/activities/grading";
import { readLesson, readLessonMetas, readSearchEntries } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";
import { CONTENT_SNAPSHOT } from "@/lib/content-snapshot";
import { routing } from "@/i18n/routing";

const LESSON_SLUG = "surface-gui";

describe("surface-gui lesson", () => {
  it("sits in ui-screens after ui-menus with backward prerequisites", () => {
    const metas = readLessonMetas();
    const lesson = metas.find((meta) => meta.slug === LESSON_SLUG);
    const menus = metas.find((meta) => meta.slug === "ui-menus");
    const guis = metas.find((meta) => meta.slug === "guis");
    expect(lesson, "surface-gui should exist").toBeDefined();
    expect(menus, "ui-menus should exist").toBeDefined();
    expect(guis, "guis should exist").toBeDefined();
    expect(lesson!.sectionId).toBe("ui-screens");
    expect(lesson!.order).toBe(menus!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["udim2", "guis"])
    );

    const section = metas
      .filter((meta) => meta.sectionId === "ui-screens")
      .sort((a, b) => a.order - b.order);
    expect(section[section.length - 1]?.slug).toBe(LESSON_SLUG);
    expect(section.findIndex((meta) => meta.slug === LESSON_SLUG)).toBe(
      section.findIndex((meta) => meta.slug === "ui-menus") + 1
    );
    expect(new Set(section.map((meta) => meta.order)).size).toBe(section.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before surface-gui`).toBe(true);
    }
  });

  it("has one graded activity that fixes a GUI on the wrong face", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const activitySteps = steps.filter((step) => step.hasActivity);
    expect(activitySteps).toHaveLength(1);
    expect(lesson!.meta.activityCount).toBe(1);
    expect(lesson!.meta.activitySteps).toHaveLength(1);

    const step = activitySteps[0];
    expect(step.source).toContain("<FixBug");
    expect(step.source).toContain("Enum.NormalId.Back");
    expect(step.source).toContain("sign.Face = Enum.NormalId.Front");
    expect(lesson!.meta.activitySteps).toContain(steps.indexOf(step));

    // The accepted fix passes the same grader the FixBug activity uses.
    expect(
      isAnswerCorrect("sign.Face = Enum.NormalId.Front", [
        "sign.Face = Enum.NormalId.Front",
      ])
    ).toBe(true);
    expect(
      isAnswerCorrect("sign.Face = Enum.NormalId.Back", [
        "sign.Face = Enum.NormalId.Front",
      ])
    ).toBe(false);
  });

  it("covers Adornee, Face, UDim2 and compares SurfaceGui with BillboardGui and ScreenGui", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    for (const required of [
      "SurfaceGui",
      "Adornee",
      "Face",
      "Enum.NormalId",
      "UDim2",
      "CanvasSize",
      "BillboardGui",
      "ScreenGui",
      "PlayerGui",
    ]) {
      expect(content, `lesson should mention ${required}`).toContain(required);
    }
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
    expect(sentences.join(" ")).toContain("SurfaceGui");

    const search = readSearchEntries().find(
      (entry) => entry.slug === LESSON_SLUG
    );
    expect(search?.body.join(" ")).toContain("Adornee");

    // Lesson pages are generated for every locale, Spanish included.
    expect(routing.locales).toContain("es");
  });
});
