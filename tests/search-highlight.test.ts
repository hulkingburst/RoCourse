// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign((key: string) => key, {
      rich: (key: string) => key,
    }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: "a",
}));

import { SearchExperience } from "@/components/search/search-experience";
import { readSearchEntries } from "@/lib/lesson-content";

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  expect(setter, "native value setter").toBeTypeOf("function");
  setter!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("SearchExperience text matches", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = "";
  });

  it("shows the matching sentence with the term marked under the lesson title", async () => {
    const entries = readSearchEntries();
    await act(async () => {
      root.render(React.createElement(SearchExperience, { entries }));
    });

    const input = container.querySelector("input") as HTMLInputElement;
    expect(input).not.toBeNull();

    await act(async () => {
      setInputValue(input, "breathing");
    });
    // The input is debounced before results update.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });

    const links = Array.from(container.querySelectorAll("a"));
    expect(links[0]?.getAttribute("href"), "loops should be the first result").toBe(
      "/lessons/loops"
    );
    const firstLink = links[0];
    const mark = firstLink!.querySelector("mark");
    expect(mark, "the matching term should be highlighted").not.toBeNull();
    expect(mark!.textContent).toBe("breathing");
    expect(mark!.className).toContain("decoration-black");
    expect(mark!.className).not.toContain("gradient");
    expect(firstLink!.textContent).toContain(
      "Think of while true as breathing: the wait is the breath."
    );
  });
});
