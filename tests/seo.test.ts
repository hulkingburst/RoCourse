import { describe, expect, it } from "vitest";
import {
  languageAlternates,
  localizedPath,
  localizedUrl,
  pageAlternates,
} from "@/lib/seo";

describe("localized URLs and hreflang", () => {
  it("keeps English at the root and prefixes Spanish with /es", () => {
    expect(localizedPath("/", "en")).toBe("/");
    expect(localizedPath("/", "es")).toBe("/es");
    expect(localizedPath("/lessons", "en")).toBe("/lessons");
    expect(localizedPath("/lessons", "es")).toBe("/es/lessons");
    expect(localizedPath("/lessons/welcome", "es")).toBe("/es/lessons/welcome");
  });

  it("builds absolute URLs on the canonical origin", () => {
    expect(localizedUrl("/", "en")).toBe("https://rocourse.dev");
    expect(localizedUrl("/", "es")).toBe("https://rocourse.dev/es");
    expect(localizedUrl("/lessons", "en")).toBe("https://rocourse.dev/lessons");
    expect(localizedUrl("/lessons", "es")).toBe("https://rocourse.dev/es/lessons");
  });

  it("falls back to the default locale for an unknown locale", () => {
    expect(pageAlternates("/faq", "fr")).toEqual(pageAlternates("/faq", "en"));
  });

  it("gives every page a self-canonical plus en, es and x-default alternates", () => {
    expect(pageAlternates("/lessons", "es")).toEqual({
      canonical: "/es/lessons",
      languages: {
        en: "https://rocourse.dev/lessons",
        es: "https://rocourse.dev/es/lessons",
        "x-default": "https://rocourse.dev/lessons",
      },
    });
    expect(pageAlternates("/lessons", "en")).toEqual({
      canonical: "/lessons",
      languages: {
        en: "https://rocourse.dev/lessons",
        es: "https://rocourse.dev/es/lessons",
        "x-default": "https://rocourse.dev/lessons",
      },
    });
    expect(pageAlternates("/", "es")).toEqual({
      canonical: "/es",
      languages: {
        en: "https://rocourse.dev",
        es: "https://rocourse.dev/es",
        "x-default": "https://rocourse.dev",
      },
    });
    expect(languageAlternates("/lessons/welcome")["x-default"]).toBe(
      "https://rocourse.dev/lessons/welcome"
    );
  });
});
