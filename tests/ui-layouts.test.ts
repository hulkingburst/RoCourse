import { describe, expect, it } from "vitest";
import { isAnswerCorrect } from "@/components/activities/grading";
import { readLesson, readLessonMetas, readSearchEntries } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";
import { CONTENT_SNAPSHOT } from "@/lib/content-snapshot";
import { routing } from "@/i18n/routing";

const LESSON_SLUG = "ui-layouts";

describe("ui-layouts lesson", () => {
  it("sits at the end of ui-screens after surface-gui with backward prerequisites", () => {
    const metas = readLessonMetas();
    const lesson = metas.find((meta) => meta.slug === LESSON_SLUG);
    const surface = metas.find((meta) => meta.slug === "surface-gui");
    const udim2 = metas.find((meta) => meta.slug === "udim2");
    const shop = metas.find((meta) => meta.slug === "shop-ui");
    expect(lesson, "ui-layouts should exist").toBeDefined();
    expect(surface, "surface-gui should exist").toBeDefined();
    expect(udim2, "udim2 should exist").toBeDefined();
    expect(shop, "shop-ui should exist").toBeDefined();

    expect(lesson!.sectionId).toBe("ui-screens");
    expect(lesson!.order).toBe(surface!.order + 1);
    expect(lesson!.prerequisites).toEqual(["udim2", "shop-ui"]);

    const section = metas
      .filter((meta) => meta.sectionId === "ui-screens")
      .sort((a, b) => a.order - b.order);
    expect(section[section.length - 1]?.slug).toBe(LESSON_SLUG);
    expect(section.findIndex((meta) => meta.slug === LESSON_SLUG)).toBe(
      section.findIndex((meta) => meta.slug === "surface-gui") + 1
    );
    expect(new Set(section.map((meta) => meta.order)).size).toBe(section.length);

    const lessonIndex = metas.findIndex((meta) => meta.slug === LESSON_SLUG);
    expect(metas[lessonIndex + 1]?.slug).toBe("recap-data");

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before ui-layouts`).toBe(true);
    }
  });

  it("has one graded activity that fixes overlapping buttons", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    const activitySteps = steps.filter((step) => step.hasActivity);
    expect(activitySteps).toHaveLength(1);
    expect(lesson!.meta.activityCount).toBe(1);
    expect(lesson!.meta.activitySteps).toHaveLength(1);

    const step = activitySteps[0];
    expect(step.source).toContain("<FixBug");
    expect(step.source).toContain("layout.Parent = shopPanel");
    expect(step.source).toContain("layout.Parent = buttonList");
    expect(step.source).toContain("Position = UDim2.new(0, 0, 0, 0)");
    expect(lesson!.meta.activitySteps).toContain(steps.indexOf(step));

    // The accepted fix passes the same grader FixBug uses; the buggy line fails.
    const fixes = ["layout.Parent = buttonList"];
    expect(isAnswerCorrect("layout.Parent = buttonList", fixes)).toBe(true);
    expect(isAnswerCorrect("local layout = Instance.new(\"UIListLayout\")", fixes)).toBe(false);
    expect(isAnswerCorrect("layout.Parent = shopPanel", fixes)).toBe(false);
    expect(isAnswerCorrect("layout.Parent = buttonList.Parent", fixes)).toBe(false);
  });

  it("covers UIListLayout, UIGridLayout, padding, aspect ratio, scale and the phone/desktop panel", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    for (const required of [
      "UIListLayout",
      "UIGridLayout",
      "Padding",
      "CellPadding",
      "UIPadding",
      "UIAspectRatioConstraint",
      "UIScale",
      "LayoutOrder",
      "TextWrapped",
      "AutomaticSize",
      "Enum.FillDirection.Vertical",
      "phone",
      "desktop",
      "shopPanel",
      "buttonList",
    ]) {
      expect(content, `lesson should mention ${required}`).toContain(required);
    }
    expect(content).toContain("Next: Recap — player data and trust");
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
    expect(sentences.join(" ")).toContain("UIListLayout");

    const search = readSearchEntries().find(
      (entry) => entry.slug === LESSON_SLUG
    );
    expect(search?.body.join(" ")).toContain("UIGridLayout");

    // Lesson pages are generated for every locale, Spanish included.
    expect(routing.locales).toContain("es");
  });
});
