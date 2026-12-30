// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runLuauMock } = vi.hoisted(() => ({ runLuauMock: vi.fn() }));

vi.mock("@/lib/luau-runtime", () => ({
  runLuau: runLuauMock,
  stopLuau: vi.fn(),
}));

// Real English strings so the tests read the copy a learner sees.
vi.mock("next-intl", async () => {
  const messages = (await import("@/i18n/messages/en.json")).default as Record<
    string,
    unknown
  >;
  const lookup = (namespace: string | undefined, key: string): string => {
    let value: unknown = messages;
    const parts = [...(namespace ? namespace.split(".") : []), ...key.split(".")];
    for (const part of parts) {
      if (value && typeof value === "object" && part in value) {
        value = (value as Record<string, unknown>)[part];
      } else {
        return `${namespace ? `${namespace}.` : ""}${key}`;
      }
    }
    return typeof value === "string"
      ? value
      : `${namespace ? `${namespace}.` : ""}${key}`;
  };
  const translate = (namespace?: string) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) => {
        const template = lookup(namespace, key);
        if (!values) return template;
        return template.replace(/\{(\w+)\}/g, (match, name: string) =>
          name in values ? String(values[name]) : match
        );
      },
      { rich: (key: string) => lookup(namespace, key) }
    );
  return { useTranslations: (namespace?: string) => translate(namespace) };
});

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  Link: "a",
}));

import { LuauErrorHelp } from "@/components/lessons/luau-error-help";
import { RunCode } from "@/components/activities/run-code";
import { WriteCode } from "@/components/activities/write-code";
import { TryIt } from "@/components/lessons/try-it";
import { PlaygroundClient } from "@/components/playground/playground-client";

let container: HTMLDivElement;
let root: Root;

function installMatchMedia(): void {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function buttonWithText(scope: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll("button")).find(
    (item) => item.textContent?.trim() === text
  );
  expect(button, `button ${text}`).toBeDefined();
  return button as HTMLButtonElement;
}

function buttonContaining(scope: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll("button")).find((item) =>
    item.textContent?.includes(text)
  );
  expect(button, `button containing ${text}`).toBeDefined();
  return button as HTMLButtonElement;
}

function setControlValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  expect(setter, "native value setter").toBeTypeOf("function");
  setter!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  installMatchMedia();
  localStorage.clear();
  runLuauMock.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

describe("plain-English Luau error help", () => {
  it("shows the cause, the next check and the lesson link, and nothing for an unknown message", async () => {
    await act(async () => {
      root.render(
        React.createElement(LuauErrorHelp, {
          message: "lesson:2: attempt to index nil with 'Health'",
        })
      );
    });
    expect(container.textContent).toContain("What it means:");
    expect(container.textContent).toContain("something that is nil");
    expect(container.textContent).toContain("Next check:");
    expect(container.textContent).toContain("WaitForChild");
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/lessons/common-errors");
    expect(link?.textContent).toContain("Read: The classic errors");

    await act(async () => {
      root.render(
        React.createElement(LuauErrorHelp, {
          message: "lesson:1: something else entirely",
        })
      );
    });
    expect(container.textContent).toBe("");
    expect(container.querySelector("a")).toBeNull();
  });

  it("keeps the raw error in RunCode and adds the hint only when it matches", async () => {
    runLuauMock
      .mockResolvedValueOnce({
        output: "",
        error: "lesson:1: something odd",
        timedOut: false,
        elapsedMs: 3,
      })
      .mockResolvedValueOnce({
        output: "",
        error: "lesson:2: attempt to index nil with 'Health'",
        timedOut: false,
        elapsedMs: 3,
      });
    await act(async () => {
      root.render(
        React.createElement(RunCode, {
          instruction: "Run it.",
          starterCode: "print(1)",
          checks: "check(true)",
          explanation: "It runs.",
        })
      );
    });

    await act(async () => {
      buttonWithText(container, "Run").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain("lesson:1: something odd");
    expect(container.textContent).not.toContain("What it means:");

    await act(async () => {
      buttonWithText(container, "Run").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain(
      "lesson:2: attempt to index nil with 'Health'"
    );
    expect(container.textContent).toContain("What it means:");
    expect(container.textContent).toContain("Next check:");
    expect(
      container.querySelector('a[href="/lessons/common-errors"]')
    ).not.toBeNull();
  });

  it("keeps the raw error in WriteCode checks and adds the hint below it", async () => {
    runLuauMock.mockResolvedValueOnce({
      output: "",
      error: "lesson:1: missing argument #1 to 'abs' (number expected)",
      timedOut: false,
      elapsedMs: 3,
    });
    await act(async () => {
      root.render(
        React.createElement(WriteCode, {
          instruction: "Return one.",
          answer: "return 1",
          checks: "check(true)",
          explanation: "It works.",
        })
      );
    });
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => setControlValue(textarea, "return 1"));
    await act(async () => {
      buttonWithText(container, "Run checks").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain(
      "lesson:1: missing argument #1 to 'abs' (number expected)"
    );
    expect(container.textContent).toContain("What it means:");
    const link = container.querySelector('a[href="/lessons/functions"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("Read: Functions");
  });

  it("shows the hint under the raw error in the lesson Try it runner", async () => {
    runLuauMock.mockResolvedValueOnce({
      output: "",
      error: "lesson:2: attempt to call a nil value",
      timedOut: false,
      elapsedMs: 3,
    });
    await act(async () => {
      root.render(
        React.createElement(TryIt, { code: "local f = nil\nf()" })
      );
    });
    await act(async () => {
      buttonContaining(container, "Try it").click();
    });
    await act(async () => {
      buttonWithText(container, "Run").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain(
      "lesson:2: attempt to call a nil value"
    );
    expect(container.textContent).toContain("What it means:");
    expect(container.querySelector('a[href="/lessons/functions"]')).not.toBeNull();
  });

  it("shows the hint under the raw error in the playground", async () => {
    runLuauMock.mockResolvedValueOnce({
      output: "",
      error: "lesson:1: attempt to compare string < number",
      timedOut: false,
      elapsedMs: 3,
    });
    await act(async () => {
      root.render(React.createElement(PlaygroundClient));
    });
    await act(async () => {
      buttonWithText(container, "Run").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain(
      "lesson:1: attempt to compare string < number"
    );
    expect(container.textContent).toContain("What it means:");
    expect(container.querySelector('a[href="/lessons/types"]')).not.toBeNull();
  });
});
