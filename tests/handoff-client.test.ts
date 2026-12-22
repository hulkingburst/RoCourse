// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  session: {
    status: "unauthenticated" as "loading" | "authenticated" | "unauthenticated",
    data: null as { user?: { id?: string; email?: string } } | null,
  },
  applySnapshot: vi.fn(),
  getSnapshot: vi.fn(() => ({})),
  pullCloud: vi.fn(async () => null),
  pushCloud: vi.fn(async () => ({ status: "ok" })),
  waitForHydration: vi.fn(async () => {}),
  setName: vi.fn(),
  guestState: {
    guestId: "guest-12345678",
    token: null as string | null,
    name: "",
  },
}));

vi.mock("next-auth/react", () => ({
  useSession: () => state.session,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { email?: string }) =>
    values?.email ? `${key}:${values.email}` : key,
}));

vi.mock("@/lib/sync", () => ({
  applySnapshot: state.applySnapshot,
  getCompletions: vi.fn(() => []),
  getSnapshot: state.getSnapshot,
  pullCloud: state.pullCloud,
  pushCloud: state.pushCloud,
  waitForHydration: state.waitForHydration,
}));

vi.mock("@/lib/guest-store", () => ({
  useGuestStore: {
    getState: () => ({ ...state.guestState, setName: state.setName }),
    setState: vi.fn(),
  },
}));

import { HandoffClient } from "@/components/handoff/handoff-client";

const TOKEN = "a".repeat(64);
const MASKED = "l****@example.com";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("HandoffClient confirmation and session safety", () => {
  let roots: { root: Root; container: HTMLDivElement }[];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    roots = [];
    state.session.status = "unauthenticated";
    state.session.data = null;
    vi.clearAllMocks();
    localStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    for (const { root, container } of roots) {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
    vi.unstubAllGlobals();
  });

  async function flush(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function renderHandoff(url: string): Promise<HTMLDivElement> {
    window.history.replaceState({}, "", url);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push({ root, container });
    await act(async () => {
      root.render(React.createElement(HandoffClient));
    });
    await flush();
    return container;
  }

  function findConfirmButton(container: HTMLElement): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "confirm"
    );
  }

  it("does not claim on page load and shows the masked account email with cancel", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/handoff/preview") {
        return jsonResponse({
          ok: true,
          signedIn: true,
          maskedEmail: MASKED,
          conflict: false,
        });
      }
      throw new Error(`unexpected fetch ${String(input)}`);
    });

    const container = await renderHandoff(
      `/es/handoff?token=${TOKEN}&to=%2Fes%2Flessons`
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/handoff/preview");
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).includes("/api/handoff/claim")
      )
    ).toBe(false);
    expect(container.textContent).toContain("confirmTitle");
    expect(container.textContent).toContain(`confirmBody:${MASKED}`);
    expect(findConfirmButton(container)).toBeTruthy();
    const cancel = Array.from(container.querySelectorAll("a")).find(
      (link) => link.textContent?.trim() === "cancel"
    );
    expect(cancel?.getAttribute("href")).toBe(
      `${window.location.origin}/es/lessons`
    );
    expect(state.pushCloud).not.toHaveBeenCalled();
    expect(state.applySnapshot).not.toHaveBeenCalled();
  });

  it("claims only after the visitor confirms", async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/handoff/preview") {
        return Promise.resolve(
          jsonResponse({
            ok: true,
            signedIn: true,
            maskedEmail: MASKED,
            conflict: false,
          })
        );
      }
      if (url === "/api/handoff/claim") {
        return new Promise<Response>(() => {});
      }
      return Promise.reject(new Error(`unexpected fetch ${url}`));
    });

    const container = await renderHandoff(
      `/en/handoff?token=${TOKEN}&to=%2Fen%2Flessons`
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const confirm = findConfirmButton(container);
    expect(confirm).toBeTruthy();
    await act(async () => {
      confirm!.click();
    });

    const claimCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes("/api/handoff/claim")
    );
    expect(claimCall).toBeTruthy();
    expect(String(claimCall?.[0])).toBe("/api/handoff/claim");
    const init = claimCall?.[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(JSON.parse(String(init.body))).toEqual({ token: TOKEN });
  });

  it("refuses a token for a different signed-in account and pushes nothing", async () => {
    state.session.status = "authenticated";
    state.session.data = {
      user: { id: "other-account", email: "other@example.com" },
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/handoff/preview") {
        return jsonResponse({
          ok: true,
          signedIn: true,
          maskedEmail: MASKED,
          conflict: true,
        });
      }
      throw new Error(`unexpected fetch ${String(input)}`);
    });

    const container = await renderHandoff(`/handoff?token=${TOKEN}`);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/handoff/preview");
    expect(container.textContent).toContain("conflictTitle");
    expect(container.textContent).toContain(`conflictBody:${MASKED}`);
    expect(findConfirmButton(container)).toBeUndefined();
    expect(state.pushCloud).not.toHaveBeenCalled();
    expect(state.applySnapshot).not.toHaveBeenCalled();
  });

  it("asks before claiming a guest token without naming an account", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/handoff/preview") {
        return jsonResponse({
          ok: true,
          signedIn: false,
          maskedEmail: null,
          conflict: false,
        });
      }
      throw new Error(`unexpected fetch ${String(input)}`);
    });

    const container = await renderHandoff(`/handoff?token=${TOKEN}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("confirmGuest");
    expect(container.textContent).not.toContain(MASKED);
    expect(findConfirmButton(container)).toBeTruthy();
  });
});
