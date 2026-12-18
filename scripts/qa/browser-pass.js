// Nightly QA browser driver for RoCourse (local-only).
//
// Injected into a Freebuff browser tab on http://localhost:3217 after
// solutions.js. It exposes window.__qa:
//   await __qa.init()                 clear local state, read course order, precheck lock
//   await __qa.next(lessons, ms)      process a batch of lessons in course order
//   await __qa.finish()               verify progress, sign in local QA account, check end pages
//   __qa.report()                     return the collected report
//
// Every lesson runs in a same-origin iframe. Activity answers come from the
// lesson's own React props (Mcq/FillBlank/PredictOutput/FixBug/ArrangeCode/
// WriteCode) and from __QA_SOLUTIONS for RunCode/build checkpoints.
(() => {
  const SOL = globalThis.__QA_SOLUTIONS || {};
  const STORAGE_KEY = "luau-learn:progress:v1";
  const QA_EMAIL = "qa-nightly@local.test";
  const QA_PASSWORD = "QaNightly-2026!";
  // Freebuff's browser can background the preview tab; Chrome then clamps
  // setTimeout to ~1s. MessageChannel tasks are not clamped, so use them for
  // short waits and polling instead.
  const tick = () =>
    new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(0);
    });
  async function sleep(ms = 0) {
    const end = performance.now() + ms;
    do {
      await tick();
    } while (performance.now() < end);
  }

  function vis(el) {
    if (!el) return false;
    if (el.closest("[hidden]")) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const s = el.ownerDocument.defaultView.getComputedStyle(el);
    return s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
  }
  const norm = (value) =>
    String(value)
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .trim();
  const hasFiber = (el) =>
    !!el && Object.getOwnPropertyNames(el).some((k) => k.startsWith("__reactFiber$"));

  function qaFrame() {
    let f = document.getElementById("qa-frame");
    if (!f) {
      f = document.createElement("iframe");
      f.id = "qa-frame";
      f.style.cssText =
        "position:fixed;left:0;top:0;width:1280px;height:900px;border:0;background:#fff;z-index:2147483647";
      document.body.appendChild(f);
    }
    return f;
  }

  function setText(el, value) {
    const win = el.ownerDocument.defaultView;
    const proto =
      el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new win.Event("input", { bubbles: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true }));
  }

  async function waitFor(fn, timeout = 10000, step = 60) {
    const end = Date.now() + timeout;
    let polls = 0;
    while (Date.now() < end) {
      try {
        const value = await fn();
        if (value) return value;
      } catch {
        // keep polling
      }
      polls += 1;
      if (polls < 20) await tick();
      else await sleep(Math.min(step, 40));
    }
    return null;
  }

  function errorText(d) {
    const text = d.body ? d.body.innerText : "";
    if (
      /Application error|Unhandled Runtime Error|Build Error|Internal Server Error|This page could not be found/i.test(
        text
      )
    ) {
      return text.slice(0, 400);
    }
    return "";
  }

  async function loadDoc(path, opts = {}) {
    const f = qaFrame();
    const token = String(Math.random());
    f.dataset.pending = token;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        f.removeEventListener("load", onLoad);
        reject(new Error("iframe load timeout: " + path));
      }, opts.timeout ?? 45000);
      const onLoad = () => {
        if (f.dataset.pending !== token) return;
        clearTimeout(timer);
        f.removeEventListener("load", onLoad);
        resolve();
      };
      f.addEventListener("load", onLoad);
      f.src = path;
    });
    const d = f.contentDocument;
    if (!d) throw new Error("iframe has no document: " + path);
    if (opts.lesson) {
      const state = await waitFor(
        () => {
          const text = d.body ? d.body.innerText : "";
          if (/Application error|Unhandled Runtime Error|Build Error/i.test(text)) return "err";
          if (text.includes("Lesson locked")) return "locked";
          if (text.includes("Lesson complete!")) return "done";
          const step = [...d.querySelectorAll("[data-step-index]")].find(vis);
          const btn = [...d.querySelectorAll("button")].find(
            (b) => /^(Continue|Finish lesson)$/.test(b.innerText.trim()) && vis(b) && hasFiber(b)
          );
          return step && btn ? "ready" : null;
        },
        opts.readyTimeout ?? 30000,
        75
      );
      if (!state) {
        throw new Error(
          "lesson did not become interactive: " + ((d.body && d.body.innerText) || "").slice(0, 200)
        );
      }
      return { f, d, state };
    }
    await sleep(opts.settle ?? 150);
    return { f, d, state: "loaded" };
  }

  function readProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed.state || parsed;
    } catch {
      return null;
    }
  }

  function chainEntries(card) {
    const entries = [];
    const seen = new Set();
    for (const el of card.querySelectorAll("button,input,textarea,ol,form")) {
      const key = Object.getOwnPropertyNames(el).find((k) => k.startsWith("__reactFiber$"));
      if (!key) continue;
      let fiber = el[key];
      for (let i = 0; i < 45 && fiber; i += 1, fiber = fiber.return) {
        if (seen.has(fiber)) continue;
        const props = fiber.memoizedProps;
        if (!props || typeof props !== "object") continue;
        seen.add(fiber);
        const type = fiber.type;
        const name =
          typeof type === "function"
            ? type.displayName || type.name || ""
            : typeof type === "string"
              ? type
              : "";
        entries.push({ name, p: props });
      }
    }
    return entries;
  }

  function headerSolved(card) {
    const header = card.querySelector("[data-narration-skip]");
    const text = header ? header.innerText : "";
    return /(^|\s)Correct(\s|$)/.test(text);
  }

  function feedbackText(card) {
    return (card.innerText || "").replace(/\s+/g, " ").slice(-420);
  }

  function primaryButton(card) {
    return [...card.querySelectorAll("button")].find(
      (b) => vis(b) && !b.closest("pre") && b.className.includes("bg-primary")
    );
  }

  function answerPreviewSpec(answer) {
    if (typeof answer === "string") return answer;
    if (!Array.isArray(answer)) return String(answer);
    if (answer.length === 0) return "";
    if (Array.isArray(answer[0])) return answer[0].map(String).join("\n");
    return answer.map(String).join("\n");
  }

  function replaceTodo(code, marker, body) {
    const needle = marker.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^[ \\t]*" + needle + "[ \\t]*$", "m");
    if (!re.test(code)) throw new Error("TODO marker missing: " + marker.trim());
    return code.replace(re, body);
  }

  function writeCodeAnswer(answer, hasChecks) {
    if (typeof answer === "string") return answer;
    if (!Array.isArray(answer)) return String(answer);
    if (answer.length === 0) return "";
    if (Array.isArray(answer[0])) return answer[0].map(String).join("\n");
    const lines = answer.map(String);
    if (lines.length === 1) return lines[0];
    const looksLikeLines =
      /\bend\s*$/.test(lines[lines.length - 1]) ||
      /\bdo\s*$/.test(lines[0]) ||
      /\bfunction\s*\(/.test(lines[0]) ||
      /=\s*function\s*\(/.test(lines[0]);
    // Without hidden checks the grade is text matching, and a flat array is
    // also accepted as one joined snippet. Joining keeps comment-only lines
    // (which normalize away) plus their code together.
    if (!hasChecks) return lines.join("\n");
    if (looksLikeLines) return lines.join("\n");
    // With hidden checks, flat alternatives must run one at a time.
    return lines[0];
  }

  async function waitOutcome(card, timeout) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const header = card.querySelector("[data-narration-skip]");
      const text = header ? header.innerText : "";
      if (/(^|\s)Correct(\s|$)/.test(text)) return "correct";
      if (/(^|\s)Not quite(\s|$)/.test(text)) return "wrong";
      await sleep(80);
    }
    return "timeout";
  }

  async function solveCard(card, lesson, d) {
    const entries = chainEntries(card);
    const byName = (name) => entries.find((e) => e.name === name);
    const byProp = (fn) => entries.find((e) => fn(e.p, e.name));
    try {
      // ChooseBuild (final project path picker)
      if (byName("ChooseBuild") || card.querySelector("button[aria-pressed]")) {
        const option = [...card.querySelectorAll("button[aria-pressed]")].find(vis);
        if (!option) throw new Error("no build option button");
        option.click();
        await sleep(150);
        const cont = [...d.querySelectorAll("button")].find(
          (b) => b.innerText.trim() === "Continue" && vis(b)
        );
        const enabled = await waitFor(() => cont && !cont.disabled, 3000);
        if (!enabled) throw new Error("Continue still disabled after ChooseBuild");
        return { type: "ChooseBuild", ok: true };
      }

      // ArrangeCode
      const ac = byName("ArrangeCode")?.p;
      if (ac && Array.isArray(ac.lines)) {
        for (let lineIndex = 0; lineIndex < ac.lines.length; lineIndex += 1) {
          const line = ac.lines[lineIndex];
          // Match the token's React key (line-<index>) so identical lines such
          // as two `end)` tokens keep their real order.
          const pool = [...card.querySelectorAll("button")].filter(
            (b) => vis(b) && !b.closest("ol") && b.className.includes("font-mono")
          );
          const keyOf = (b) => {
            const k = Object.getOwnPropertyNames(b).find((n) => n.startsWith("__reactFiber$"));
            return k ? b[k].key : null;
          };
          const button =
            pool.find((b) => keyOf(b) === "line-" + lineIndex) ||
            pool.find((b) => b.textContent === line);
          if (!button || button.textContent !== line) {
            throw new Error("token not found in pool: " + JSON.stringify(line.slice(0, 50)));
          }
          button.click();
          await sleep(80);
        }
        const check = primaryButton(card);
        if (!check) throw new Error("no Check order button");
        check.click();
        const outcome = await waitOutcome(card, 8000);
        if (outcome !== "correct") throw new Error("order rejected: " + feedbackText(card));
        return { type: "ArrangeCode", ok: true };
      }

      // FillBlank
      const fb = byName("FillBlank")?.p;
      if (fb && typeof fb.prompt === "string" && fb.answer !== undefined) {
        const inputs = [...card.querySelectorAll("input")].filter(vis);
        if (inputs.length === 0) throw new Error("no fill-blank inputs");
        let answer = fb.answer;
        let parts;
        if (inputs.length === 1) {
          parts = [Array.isArray(answer) ? String(answer[0]) : String(answer)];
        } else if (Array.isArray(answer)) {
          parts = answer.map(String);
        } else {
          parts = String(answer).split(/\s+\/\s+/);
        }
        if (parts.length !== inputs.length) {
          throw new Error(
            "fill-blank gap mismatch: " + parts.length + " parts for " + inputs.length + " inputs"
          );
        }
        inputs.forEach((input, i) => setText(input, parts[i]));
        const check = primaryButton(card);
        if (!check) throw new Error("no Check button");
        check.click();
        const outcome = await waitOutcome(card, 8000);
        if (outcome !== "correct") throw new Error("fill blank rejected: " + feedbackText(card));
        return { type: "FillBlank", ok: true };
      }

      // Mcq (also PredictOutput multiple choice and FixBug multiple choice)
      const mcq = byName("Mcq")?.p;
      if (mcq && Array.isArray(mcq.options)) {
        const optionText = String(mcq.options[Number(mcq.answer)]);
        const wanted = norm(optionText);
        const buttons = [...card.querySelectorAll("button")].filter(
          (b) => vis(b) && !b.closest("pre")
        );
        const matches = buttons.filter((b) => {
          const text = norm(b.innerText);
          return text === wanted || text.endsWith("\n" + wanted) || text.endsWith(wanted);
        });
        matches.sort((a, b) => norm(a.innerText).length - norm(b.innerText).length);
        const button = matches[0];
        if (!button) throw new Error("MCQ option not found: " + optionText.slice(0, 60));
        button.click();
        const outcome = await waitOutcome(card, 8000);
        if (outcome !== "correct") throw new Error("MCQ rejected: " + feedbackText(card));
        return { type: "Mcq", ok: true };
      }

      // FixBug type mode
      const fixEntry = byProp((p) => p && p.fix !== undefined);
      if (fixEntry) {
        const el = [...card.querySelectorAll("textarea,input")].filter(vis)[0];
        if (!el) throw new Error("no FixBug editor");
        setText(el, answerPreviewSpec(fixEntry.p.fix));
        const check = primaryButton(card);
        if (!check) throw new Error("no Check fix button");
        check.click();
        const outcome = await waitOutcome(card, 8000);
        if (outcome !== "correct") throw new Error("fix rejected: " + feedbackText(card));
        return { type: "FixBug", ok: true };
      }

      // PredictOutput typed
      const po = byName("PredictOutput")?.p || byName("FreeTextPredict")?.p;
      if (po && po.answer !== undefined && po.options === undefined) {
        const input = [...card.querySelectorAll("input")].filter(vis)[0];
        if (!input) throw new Error("no PredictOutput input");
        setText(input, answerPreviewSpec(po.answer));
        const check = primaryButton(card);
        if (!check) throw new Error("no Check button");
        check.click();
        const outcome = await waitOutcome(card, 8000);
        if (outcome !== "correct") throw new Error("prediction rejected: " + feedbackText(card));
        return { type: "PredictOutput", ok: true };
      }

      // BuildCheckpoint / SaveCheckpoint
      const cp = byProp((p) => p && p.pieces !== undefined && p.checks !== undefined);
      if (cp) {
        const cfg = SOL[lesson.slug] || {};
        let code = cfg.checkpoint;
        if (!code && cfg.checkpointTodos) {
          code = cp.p.starterCode || "";
          for (const [marker, body] of Object.entries(cfg.checkpointTodos)) {
            code = replaceTodo(code, marker, body);
          }
        }
        if (!code) throw new Error("no checkpoint solution for " + lesson.slug);
        const textarea = [...card.querySelectorAll("textarea")].filter(vis)[0];
        if (!textarea) throw new Error("no checkpoint editor");
        setText(textarea, code);
        const check = primaryButton(card);
        if (!check) throw new Error("no Run checks button");
        check.click();
        const outcome = await waitOutcome(card, 25000);
        if (outcome !== "correct") throw new Error("checkpoint rejected: " + feedbackText(card));
        return { type: "Checkpoint", ok: true };
      }

      // RunCode
      const rc =
        byName("RunCode")?.p ||
        byProp(
          (p) =>
            p &&
            p.checks !== undefined &&
            p.starterCode !== undefined &&
            p.answer === undefined &&
            p.pieces === undefined
        )?.p;
      if (rc) {
        const cfg = SOL[lesson.slug] || {};
        let code = cfg.runCode;
        if (!code && cfg.runCodeTodo) {
          code = replaceTodo(rc.starterCode || "", cfg.runCodeTodo.marker, cfg.runCodeTodo.body);
        }
        if (!code && cfg.runCodeTodos) {
          code = rc.starterCode || "";
          for (const [marker, body] of Object.entries(cfg.runCodeTodos)) {
            code = replaceTodo(code, marker, body);
          }
        }
        if (!code) throw new Error("no RunCode solution for " + lesson.slug);
        const textarea = [...card.querySelectorAll("textarea")].filter(vis)[0];
        if (!textarea) throw new Error("no RunCode editor");
        setText(textarea, code);
        const check = primaryButton(card);
        if (!check) throw new Error("no Run button");
        check.click();
        const outcome = await waitOutcome(card, 25000);
        if (outcome !== "correct") throw new Error("run code rejected: " + feedbackText(card));
        return { type: "RunCode", ok: true };
      }

      // WriteCode
      const wc = byName("WriteCode")?.p;
      if (wc && wc.answer !== undefined) {
        const textarea = [...card.querySelectorAll("textarea")].filter(vis)[0];
        if (!textarea) throw new Error("no WriteCode editor");
        setText(textarea, writeCodeAnswer(wc.answer, !!wc.checks));
        const check = primaryButton(card);
        if (!check) throw new Error("no Check answer button");
        check.click();
        const outcome = await waitOutcome(card, wc.checks ? 25000 : 8000);
        if (outcome !== "correct") throw new Error("write code rejected: " + feedbackText(card));
        return { type: "WriteCode", ok: true };
      }

      throw new Error("unrecognized activity card: " + (card.innerText || "").slice(0, 120));
    } catch (error) {
      return {
        type: "unknown",
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  function contextSolved(el) {
    if (!el) return null;
    const key = Object.getOwnPropertyNames(el).find((n) => n.startsWith("__reactFiber$"));
    let fiber = key ? el[key] : null;
    for (let i = 0; i < 80 && fiber; i += 1, fiber = fiber.return) {
      const value = fiber.memoizedProps && fiber.memoizedProps.value;
      if (value && typeof value === "object" && "activeIndex" in value && "solved" in value) {
        return { activeIndex: value.activeIndex, solved: value.solved };
      }
    }
    return null;
  }

  function callStepperOnResult(el, correct, firstTry) {
    if (!el) return false;
    const key = Object.getOwnPropertyNames(el).find((n) => n.startsWith("__reactFiber$"));
    let fiber = key ? el[key] : null;
    for (let i = 0; i < 80 && fiber; i += 1, fiber = fiber.return) {
      const value = fiber.memoizedProps && fiber.memoizedProps.value;
      if (
        value &&
        typeof value === "object" &&
        typeof value.onResult === "function" &&
        "activeIndex" in value
      ) {
        value.onResult(correct, firstTry);
        return true;
      }
    }
    return false;
  }

  async function runLesson(lesson, index) {
    const started = performance.now();
    const result = {
      slug: lesson.slug,
      index,
      ok: false,
      ms: 0,
      http: 0,
      title: null,
      totalSteps: 0,
      activities: [],
      steps: [],
      workarounds: [],
      error: null,
    };
    try {
      const response = await fetch("/lessons/" + lesson.slug, { cache: "no-store" });
      result.http = response.status;
      if (!response.ok) throw new Error("HTTP " + response.status);
      const { d, state } = await loadDoc("/lessons/" + lesson.slug, { lesson: true });
      if (state === "locked") throw new Error("lesson locked unexpectedly");
      if (state === "err") throw new Error("error page: " + errorText(d));
      const visibleTitle = [...d.querySelectorAll("h1")]
        .filter(vis)
        .map((e) => e.innerText.trim())
        .find(Boolean);
      result.title = visibleTitle || "";
      if (!visibleTitle) throw new Error("no visible lesson heading");
      const stepIndexes = [...d.querySelectorAll("[data-step-index]")].map((e) =>
        Number(e.dataset.stepIndex)
      );
      result.totalSteps = stepIndexes.length ? Math.max(...stepIndexes) + 1 : 0;

      let guard = 0;
      let sawActivity = false;
      while (guard < 100) {
        guard += 1;
        if ((d.body.innerText || "").includes("Lesson complete!")) break;
        const step = [...d.querySelectorAll("[data-step-index]")].filter(vis)[0];
        if (!step) {
          await sleep(100);
          continue;
        }
        const cards = [...step.querySelectorAll("div")].filter(
          (c) =>
            c.classList.contains("overflow-hidden") &&
            c.classList.contains("rounded-xl") &&
            c.classList.contains("bg-card") &&
            c.classList.contains("shadow-sm")
        );
        result.steps.push({
          i: step.dataset.stepIndex,
          heading: (step.querySelector("h2")?.innerText || "").replace(/\s+/g, " ").slice(0, 60),
          cards: cards.map((c) => ({
            header: (c.querySelector("[data-narration-skip]")?.innerText || "").replace(/\s+/g, " "),
            inputs: [...c.querySelectorAll("input")].filter(vis).map((i) => i.value),
            disabled: [...c.querySelectorAll("input")].filter(vis).map((i) => i.disabled),
          })),
          ctx: contextSolved(cards[0] || step),
        });
        for (const card of cards) {
          if (headerSolved(card)) continue;
          sawActivity = true;
          const solve = await solveCard(card, lesson, d);
          result.activities.push({ type: solve.type, ok: solve.ok });
          if (!solve.ok) throw new Error("activity failed (" + solve.type + "): " + solve.detail);
          await sleep(60);
        }
        const nextBtn = [...d.querySelectorAll("button")].find(
          (b) => /^(Continue|Finish lesson)$/.test(b.innerText.trim()) && vis(b)
        );
        if (!nextBtn) throw new Error("no Continue/Finish button");
        if (nextBtn.disabled) {
          result.steps[result.steps.length - 1].nextDisabled = true;
          // Known site bug in final-project: activities inside a <Variant> mount
          // when ChooseBuild sets finishedPath and solves step 1, so they see
          // the active step's solved flag and render Correct/disabled while the
          // stepper has not recorded their own step. QA-only workaround: record
          // the step as solved so the rest of the course can be checked.
          const ctx = contextSolved(step);
          const allSolved = cards.length > 0 && cards.every((c) => headerSolved(c));
          if (ctx && ctx.solved === false && allSolved) {
            const applied = callStepperOnResult(step, true, true);
            if (applied) {
              result.workarounds.push({
                step: step.dataset.stepIndex,
                reason: "pre-solved Variant activity with unsolved stepper",
              });
              const enabled = await waitFor(() => !nextBtn.disabled, 3000);
              if (!enabled) {
                throw new Error("Continue disabled after QA workaround: " + (step.innerText || "").replace(/\s+/g, " ").slice(0, 200));
              }
            } else {
              throw new Error("Continue disabled: " + (step.innerText || "").replace(/\s+/g, " ").slice(0, 200));
            }
          } else {
            throw new Error("Continue disabled: " + (step.innerText || "").replace(/\s+/g, " ").slice(0, 200));
          }
        }
        const prevStep = step;
        nextBtn.click();
        const changed = await waitFor(
          () => {
            if ((d.body.innerText || "").includes("Lesson complete!")) return "done";
            const ns = [...d.querySelectorAll("[data-step-index]")].filter(vis)[0];
            return ns && ns !== prevStep ? "next" : null;
          },
          10000,
          50
        );
        if (!changed) throw new Error("step did not advance after Continue");
        if (changed === "done") break;
      }
      if (!(d.body.innerText || "").includes("Lesson complete!")) {
        throw new Error("completion screen not reached");
      }
      const progress = readProgress();
      const record = progress && progress.lessons ? progress.lessons[lesson.slug] : null;
      if (!record) throw new Error("no saved progress record");
      if (!record.completedAt) throw new Error("completedAt missing from progress record");
      if (record.skipped || (record.skippedSteps || []).length > 0) {
        throw new Error("lesson recorded as skipped");
      }
      if (sawActivity && !(record.activitiesSolved > 0)) {
        throw new Error("activitiesSolved not recorded");
      }
      result.record = {
        completedAt: record.completedAt,
        activitiesSolved: record.activitiesSolved,
        firstTrySolvedSteps: record.firstTrySolvedSteps,
      };
      result.xp = progress.xp;
      result.ok = true;
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
    }
    result.ms = Math.round(performance.now() - started);
    return result;
  }

  async function init() {
    if (!location.origin.includes("localhost") && !location.origin.includes("127.0.0.1")) {
      throw new Error("Refusing to run QA pass off localhost: " + location.origin);
    }
    localStorage.clear();
    sessionStorage.clear();
    const response = await fetch("/lessons", { cache: "no-store" });
    if (!response.ok) throw new Error("GET /lessons returned " + response.status);
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const seen = new Set();
    const lessons = [];
    for (const a of doc.querySelectorAll('a[href^="/lessons/"]')) {
      const match = a.getAttribute("href").match(/^\/lessons\/([^/?#]+)/);
      if (!match) continue;
      const slug = decodeURIComponent(match[1]);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      const title =
        (a.innerText || a.textContent || "")
          .split("\n")
          .map((s) => s.trim())
          .find(Boolean) || slug;
      lessons.push({ slug, title });
    }
    if (lessons.length < 100) throw new Error("lesson list too short: " + lessons.length);

    window.__qa = Object.assign(window.__qa || {}, {
      lessons,
      results: [],
      failures: [],
      index: 0,
      startedAt: null,
      finishedAt: null,
      precheck: {},
      end: null,
    });
    const q = window.__qa;

    // Precheck: with fresh storage, the second lesson must be locked.
    const secondSlug = lessons[1].slug;
    const lockDoc = await loadDoc("/lessons/" + secondSlug, { lesson: true });
    const lockHeading = [...lockDoc.d.querySelectorAll("h1")]
      .filter(vis)
      .map((e) => e.innerText.trim())
      .find(Boolean);
    q.precheck = {
      secondSlug,
      secondLocked: lockDoc.state === "locked" && /Lesson locked/i.test(lockHeading || ""),
      secondHeading: lockHeading || null,
    };
    if (!q.precheck.secondLocked) {
      throw new Error(
        "second lesson was not locked with fresh storage: " + JSON.stringify(q.precheck)
      );
    }
    // Clear the precheck view so it cannot leave a record; reloading lesson 0
    // starts from a clean iframe document. Clear again because the locked page
    // should not write progress, but this guards against accidental writes.
    localStorage.clear();
    sessionStorage.clear();
    return {
      lessonCount: lessons.length,
      first: lessons[0],
      second: lessons[1],
      last: lessons[lessons.length - 1],
      precheck: q.precheck,
    };
  }

  async function next(maxLessons = 4, budgetMs = 18000) {
    const q = window.__qa;
    if (!q) throw new Error("Call __qa.init() first");
    if (q.failures.length > 0) {
      return {
        stopped: true,
        nextIndex: q.index,
        total: q.lessons.length,
        failures: q.failures,
        report: q.report ? q.report() : null,
      };
    }
    if (q.index === 0 && !q.startedAt) q.startedAt = performance.now();
    const batchStart = performance.now();
    const processed = [];
    while (
      q.index < q.lessons.length &&
      processed.length < maxLessons &&
      (processed.length === 0 || performance.now() - batchStart < budgetMs)
    ) {
      const lesson = q.lessons[q.index];
      const result = await runLesson(lesson, q.index);
      q.results.push(result);
      processed.push({
        slug: result.slug,
        ok: result.ok,
        ms: result.ms,
        http: result.http,
        totalSteps: result.totalSteps,
        activities: result.activities.map((a) => a.type + (a.ok ? "" : "!")),
        error: result.error,
      });
      if (!result.ok) {
        q.failures.push(result);
        break;
      }
      q.index += 1;
    }
    if (q.index >= q.lessons.length && q.finishedAt === null) q.finishedAt = performance.now();
    return {
      processed,
      nextIndex: q.index,
      total: q.lessons.length,
      failures: q.failures.map((f) => ({ slug: f.slug, error: f.error })),
      elapsedMs: Math.round(performance.now() - (q.startedAt || performance.now())),
    };
  }

  async function openAndWait(path, predicate, timeout = 15000, perTry = 3500) {
    const end = Date.now() + timeout;
    let lastText = "";
    while (Date.now() < end) {
      const { d } = await loadDoc(path, { settle: 120 });
      const ok = await waitFor(
        () => predicate(d),
        Math.min(perTry, Math.max(500, end - Date.now())),
        100
      );
      lastText = ((d.body && d.body.innerText) || "").slice(0, 800);
      if (ok) return { ok: true, text: lastText };
    }
    return { ok: false, text: lastText };
  }

  async function signIn(doc) {
    const signInButton = await waitFor(
      () =>
        [...doc.querySelectorAll("button")].find(
          (b) => b.innerText.trim() === "Sign in" && vis(b)
        ),
      5000
    );
    if (!signInButton) throw new Error("Sign in button not found");
    signInButton.click();
    const email = await waitFor(() => doc.querySelector("#signin-email"), 5000);
    const password = await waitFor(() => doc.querySelector("#signin-password"), 5000);
    if (!email || !password) throw new Error("sign-in dialog did not open");
    setText(email, QA_EMAIL);
    setText(password, QA_PASSWORD);
    const form = email.closest("form");
    const submit = form && form.querySelector('button[type="submit"]');
    if (!submit) throw new Error("sign-in submit button not found");
    submit.click();
    let session = null;
    const end = Date.now() + 12000;
    while (Date.now() < end) {
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store" });
        session = await response.json();
        if (session && session.user && session.user.email === QA_EMAIL) break;
      } catch {
        // keep waiting
      }
      await sleep(250);
    }
    if (!session || !session.user || session.user.email !== QA_EMAIL) {
      throw new Error("sign in failed: " + JSON.stringify(session));
    }
    return { email: session.user.email, name: session.user.name || null };
  }

  async function finish() {
    const q = window.__qa;
    if (!q) throw new Error("Call __qa.init() first");
    if (q.failures.length > 0) throw new Error("pass has failures");
    if (q.index < q.lessons.length) {
      throw new Error("pass incomplete: " + q.index + "/" + q.lessons.length);
    }
    if (q.finishedAt === null) q.finishedAt = performance.now();
    const out = {
      lessons: q.lessons.length,
      passMs: Math.round(q.finishedAt - q.startedAt),
      precheck: q.precheck,
      progress: null,
      guestProfile: null,
      signIn: null,
      profile: null,
      certificate: null,
      leaderboard: null,
      pagesMs: 0,
    };
    const pagesStart = performance.now();
    try {
      const prog = readProgress();
      if (!prog) throw new Error("localStorage progress missing after pass");
      const records = prog.lessons || {};
      const complete = q.lessons.filter((lesson) => {
        const r = records[lesson.slug];
        return r && r.completedAt && !r.skipped && (r.skippedSteps || []).length === 0;
      });
      out.progress = {
        completed: complete.length,
        total: q.lessons.length,
        finishedPath: prog.finishedPath,
        xp: prog.xp,
        weeklyXp: prog.weeklyXp,
        firstTryTotal: Object.values(records).reduce(
          (sum, r) => sum + (r.firstTrySolvedSteps || []).length,
          0
        ),
        activityTotal: Object.values(records).reduce(
          (sum, r) => sum + (r.activitiesSolved || 0),
          0
        ),
      };
      if (complete.length !== q.lessons.length) {
        throw new Error("completed progress records " + complete.length + "/" + q.lessons.length);
      }
      if (!prog.finishedPath) throw new Error("finishedPath not saved");
      if (!(prog.xp > 0)) throw new Error("xp not saved");

      // Reload /profile in a fresh iframe: its store hydrates from localStorage,
      // proving persistence and giving the sign-in that syncs this progress.
      const profileDoc = await loadDoc("/profile", { settle: 150 });
      // A signed-out /profile shows the sign-in prompt, while the course
      // sidebar still reflects the local progress (Overall progress N/N, where
      // N is read from the course list so a new lesson needs no code change).
      const total = q.lessons.length;
      const overallRe = new RegExp(`Overall progress\\s+${total}\\/${total}`);
      const lessonsRe = new RegExp(`${total} of ${total} lessons|Certificate progress 100%`);
      const guestOk = await waitFor(
        () =>
          overallRe.test(profileDoc.d.body.innerText || "") ||
          lessonsRe.test(profileDoc.d.body.innerText || ""),
        10000,
        120
      );
      out.guestProfile = {
        ok: !!guestOk,
        text: (profileDoc.d.body.innerText || "").slice(0, 500),
      };
      if (!guestOk) throw new Error(`reloaded guest profile does not show ${total}/${total} progress`);

      out.signIn = await signIn(profileDoc.d);

      // Wait for the login sync push to reach local Postgres, then check the
      // account-backed pages.
      out.profile = await openAndWait(
        "/profile",
        (d) => lessonsRe.test(d.body.innerText || ""),
        25000,
        4000
      );
      out.certificate = await openAndWait(
        "/certificate",
        (d) => {
          const text = d.body.innerText || "";
          return (
            /Your certificate/.test(text) &&
            /QA Nightly/.test(text) &&
            /Certificate/i.test(text) &&
            !/No certificate yet/.test(text)
          );
        },
        15000,
        3500
      );
      out.leaderboard = await openAndWait(
        "/leaderboard",
        (d) => {
          const text = d.body.innerText || "";
          return /Weekly XP Leaderboard/.test(text) && /QA Nightly/.test(text);
        },
        15000,
        3500
      );

      // Confirm the leaderboard API returns this local account's row.
      try {
        const apiRes = await fetch("/api/leaderboard?view=everyone", { cache: "no-store" });
        const json = await apiRes.json();
        out.leaderboardApi = {
          status: apiRes.status,
          hasQaRow: Array.isArray(json.rows) && json.rows.some((row) => row.name === "QA Nightly"),
          rowCount: Array.isArray(json.rows) ? json.rows.length : null,
        };
      } catch (error) {
        out.leaderboardApi = { status: 0, error: String(error) };
      }
      out.ok =
        out.guestProfile.ok &&
        out.profile.ok &&
        out.certificate.ok &&
        out.leaderboard.ok &&
        !!out.leaderboardApi &&
        out.leaderboardApi.hasQaRow === true;
      if (!out.ok) {
        out.error = "one or more end pages failed";
      }
    } catch (error) {
      out.ok = false;
      out.error = error instanceof Error ? error.message : String(error);
    }
    out.pagesMs = Math.round(performance.now() - pagesStart);
    q.end = out;
    return out;
  }

  function status() {
    const q = window.__qa;
    if (!q) return null;
    const last = q.results[q.results.length - 1];
    return {
      running: !!q.running,
      finishing: !!q.finishing,
      done: q.index >= q.lessons.length,
      end: q.end ? { ok: q.end.ok, error: q.end.error || null } : null,
      finishError: q.finishError || null,
      processed: q.index,
      total: q.lessons.length,
      failures: q.failures.map((f) => ({ slug: f.slug, error: f.error })),
      elapsedMs: q.startedAt ? Math.round(performance.now() - q.startedAt) : 0,
      activityCount: q.results.reduce((sum, r) => sum + r.activities.length, 0),
      last: last
        ? {
            slug: last.slug,
            ok: last.ok,
            ms: last.ms,
            error: last.error,
            activities: last.activities.map((a) => a.type + (a.ok ? "" : "!")),
          }
        : null,
    };
  }

  // The preview evaluate bridge times out at 10s, so the pass runs in a
  // background loop on the page and the caller polls status().
  function start() {
    const q = window.__qa;
    if (!q) throw new Error("Call __qa.init() first");
    if (q.running) return status();
    if (q.failures.length > 0) return status();
    if (q.index === 0 && !q.startedAt) q.startedAt = performance.now();
    q.running = true;
    void (async () => {
      try {
        while (q.index < q.lessons.length && q.failures.length === 0) {
          const lesson = q.lessons[q.index];
          const result = await runLesson(lesson, q.index);
          q.results.push(result);
          if (!result.ok) {
            q.failures.push(result);
            break;
          }
          q.index += 1;
        }
        if (q.index >= q.lessons.length && q.finishedAt === null) {
          q.finishedAt = performance.now();
        }
      } catch (error) {
        q.failures.push({ slug: "runner", error: String(error) });
      } finally {
        q.running = false;
      }
    })();
    return status();
  }

  function startFinish() {
    const q = window.__qa;
    if (!q) throw new Error("Call __qa.init() first");
    if (q.finishing) return status();
    q.finishing = true;
    q.finishError = null;
    void finish()
      .then((result) => {
        q.end = result;
      })
      .catch((error) => {
        q.finishError = error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        q.finishing = false;
      });
    return status();
  }

  function report() {
    const q = window.__qa;
    if (!q) return null;
    return {
      lessons: q.lessons.length,
      processed: q.index,
      failures: q.failures,
      passMs: q.startedAt && q.finishedAt ? Math.round(q.finishedAt - q.startedAt) : null,
      precheck: q.precheck,
      totalSteps: q.results.reduce((sum, r) => sum + r.totalSteps, 0),
      activityCount: q.results.reduce((sum, r) => sum + r.activities.length, 0),
      activityTypes: q.results.reduce((acc, r) => {
        for (const a of r.activities) acc[a.type] = (acc[a.type] || 0) + 1;
        return acc;
      }, {}),
      slowest: q.results
        .slice()
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 8)
        .map((r) => ({ slug: r.slug, ms: r.ms, steps: r.totalSteps, acts: r.activities.length })),
      workarounds: q.results.flatMap((r) =>
        (r.workarounds || []).map((w) => ({ slug: r.slug, ...w }))
      ),
      end: q.end,
    };
  }

  window.__qa = Object.assign(window.__qa || {}, {
    init,
    next,
    start,
    status,
    finish,
    startFinish,
    report,
  });
  return "qa-driver-ready";
})();
