// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FollowUsButton } from "@/components/layout/follow-us-button";
import { CONTACT_X_HANDLE, CONTACT_X_URL } from "@/lib/site";

type Locale = "en" | "es";
type Variant = "inline" | "floating";
type Messages = Record<string, Record<string, string>>;

const COPY = {
  en: { follow: "Follow us", followAria: "Follow RoCourse on X" },
  es: { follow: "Síguenos", followAria: "Sigue a RoCourse en X" },
} as const;

// createElement's typing requires provider children on props; this keeps the
// children passed as the third argument so ESLint does not flag children as props.
const ClientProvider = NextIntlClientProvider as unknown as React.ComponentType<{
  locale: string;
  messages: Messages;
  timeZone: string;
  children?: React.ReactNode;
}>;

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8").replace(
    /\r\n/g,
    "\n"
  );
}

function messagesFor(locale: Locale): Messages {
  return JSON.parse(
    readRepoFile(`src/i18n/messages/${locale}.json`)
  ) as Messages;
}

describe("Follow us button", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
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

  async function render(locale: Locale, variant: Variant): Promise<void> {
    await act(async () => {
      root.render(
        React.createElement(
          ClientProvider,
          { locale, messages: messagesFor(locale), timeZone: "UTC" },
          React.createElement(FollowUsButton, { variant })
        )
      );
    });
  }

  it("links to the business X account in a new tab in English and Spanish", async () => {
    for (const locale of ["en", "es"] as const) {
      for (const variant of ["inline", "floating"] as const) {
        await render(locale, variant);

        const link = container.querySelector("a");
        expect(link, `${locale} ${variant}`).not.toBeNull();
        expect(link!.getAttribute("href")).toBe("https://x.com/RoCourse");
        expect(link!.getAttribute("target")).toBe("_blank");
        expect(link!.getAttribute("rel")).toBe("noopener noreferrer");
        expect(link!.textContent).toBe(COPY[locale].follow);
        expect(link!.querySelector("svg[aria-hidden='true']")).not.toBeNull();
        if (variant === "floating") {
          expect(link!.getAttribute("aria-label")).toBe(COPY[locale].followAria);
          expect(link!.querySelector("span")?.className).toContain("hidden sm:inline");
        }
      }
    }
  });

  it("sits next to Feedback in the footer and in the floating controls", () => {
    const shell = readRepoFile("src/components/layout/app-shell.tsx");
    expect(shell).toMatch(/<FeedbackButton \/>\s*<FollowUsButton \/>/);
    expect(shell).toMatch(
      /<FollowUsButton variant="floating" \/>\s*<FeedbackButton variant="floating" \/>/
    );

    const button = readRepoFile("src/components/layout/follow-us-button.tsx");
    expect(button).not.toMatch(/gradient/i);
    expect(button).toContain("CONTACT_X_URL");
  });

  it("names the @RoCourse handle in both locales' message catalogs", () => {
    for (const locale of ["en", "es"] as const) {
      const footer = messagesFor(locale).footer;
      expect(footer.follow, locale).toBe(COPY[locale].follow);
      expect(footer.followAria, locale).toBe(COPY[locale].followAria);
    }
  });

  it("uses the same @RoCourse handle and URL in the contact area", () => {
    expect(CONTACT_X_URL).toBe("https://x.com/RoCourse");
    expect(CONTACT_X_HANDLE).toBe("@RoCourse");

    const contact = readRepoFile("src/app/[locale]/(main)/contact/page.tsx");
    expect(contact).toContain("href={CONTACT_X_URL}");
    expect(contact).toContain("{CONTACT_X_HANDLE}");
    expect(contact).toMatch(
      /href={CONTACT_X_URL}[\s\S]*?target="_blank"[\s\S]*?rel="noopener noreferrer"/
    );
    expect(contact).not.toContain("Hulkingburst_");
  });
});
