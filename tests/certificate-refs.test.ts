import { describe, expect, it } from "vitest";
import {
  certificateRef,
  courseRef,
  parseCertificateRef,
  sectionRef,
} from "@/lib/certificate-refs";

describe("certificate refs", () => {
  it("builds course and section refs", () => {
    expect(courseRef("rocourse")).toBe("course-rocourse");
    expect(sectionRef("basics")).toBe("section-basics");
    expect(certificateRef({ kind: "course", courseId: "rocourse" })).toBe(
      "course-rocourse"
    );
    expect(certificateRef({ kind: "section", sectionId: "basics" })).toBe(
      "section-basics"
    );
  });

  it("parses a ref back to its scope", () => {
    expect(parseCertificateRef("course-rocourse")).toEqual({
      kind: "course",
      courseId: "rocourse",
    });
    expect(parseCertificateRef("section-basics")).toEqual({
      kind: "section",
      sectionId: "basics",
    });
  });

  it("keeps mixed-case ids", () => {
    expect(parseCertificateRef("course-RobloxBasics")).toEqual({
      kind: "course",
      courseId: "RobloxBasics",
    });
  });

  it("rejects an empty id", () => {
    expect(parseCertificateRef("course-")).toBeNull();
    expect(parseCertificateRef("section-")).toBeNull();
  });

  it("rejects ids with unsafe characters", () => {
    expect(parseCertificateRef("course-bad_id")).toBeNull();
    expect(parseCertificateRef("section-basics/extra")).toBeNull();
  });

  it("rejects an unknown prefix", () => {
    expect(parseCertificateRef("cert-rocourse")).toBeNull();
    expect(parseCertificateRef("COURSE-rocourse")).toBeNull();
  });
});
