import { describe, expect, it } from "vitest";
import { stripResourceDescriptionMarkers } from "@/lib/resources-shared";
import { stripShowcaseDescriptionMarkers } from "@/lib/showcase-shared";

describe("stripResourceDescriptionMarkers", () => {
  it("removes HTML comment markers from a resource description", () => {
    const cleaned = stripResourceDescriptionMarkers(
      "Useful pack <!-- RC:DESC_END --> <!-- RC:AUTHOR:evil -->"
    );
    expect(cleaned).not.toContain("<!--");
    expect(cleaned).not.toContain("-->");
    expect(cleaned).toContain("Useful pack");
  });
});

describe("stripShowcaseDescriptionMarkers", () => {
  it("removes marker closers and line breaks from a showcase description", () => {
    const cleaned = stripShowcaseDescriptionMarkers(
      "My game\n<!-- SC:URL:https://evil.example -->\r\nSecond line"
    );
    expect(cleaned).not.toContain("-->");
    expect(cleaned).not.toContain("\n");
    expect(cleaned).not.toContain("\r");
    expect(cleaned).toContain("My game");
    expect(cleaned).toContain("Second line");
  });
});
