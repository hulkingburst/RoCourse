import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";
import {
  DEFAULT_NARRATION_LANGUAGE,
  NARRATION_AUDIO_EXT,
  NARRATION_HASH_LENGTH,
  NARRATION_VOICES,
  kokoroLangCode,
  narrationAudioFile,
  narrationAudioUrl,
  narrationSectionName,
  narrationTextHash,
  narrationVoice,
} from "@/lib/narration-audio";
import {
  narrationAudioForSection,
  type NarrationAudioManifest,
} from "@/lib/narration-manifest";
import {
  NARRATION_PRONUNCIATIONS,
  applyNarrationPronunciation,
  narrationPronunciationCount,
} from "@/lib/narration-pronounce";
import {
  NARRATION_POSITION_KEY_PREFIX,
  NARRATION_SPEEDS,
  isNarrationSpeed,
  narrationPositionKey,
  parseNarrationPosition,
} from "@/lib/narration-position";

describe("narration voices", () => {
  it("uses one fixed voice per language, including Spanish", () => {
    expect(NARRATION_VOICES.en).toBe("am_michael");
    expect(NARRATION_VOICES.es).toBe("em_alex");
    expect(narrationVoice("en")).toBe("am_michael");
    expect(narrationVoice("es")).toBe("em_alex");
    expect(DEFAULT_NARRATION_LANGUAGE).toBe("en");
    expect(narrationVoice()).toBe("am_michael");
  });

  it("maps narration languages to kokoro lang codes", () => {
    expect(kokoroLangCode("en")).toBe("en-us");
    expect(kokoroLangCode("es")).toBe("es");
  });
});

describe("narration hash", () => {
  const text = "Welcome to RoCourse. Today we learn about the Studio GUI.";
  const voice = "am_michael";

  it("hashes the same text and voice to the same filename hash", () => {
    const first = narrationTextHash(text, voice);
    const second = narrationTextHash(text, voice);
    expect(first).toBe(second);
    expect(first).toHaveLength(NARRATION_HASH_LENGTH);
    expect(first).toMatch(/^[0-9a-f]+$/);
  });

  it("changes the hash when the text changes", () => {
    expect(narrationTextHash(`${text} `, voice)).not.toBe(narrationTextHash(text, voice));
    expect(narrationTextHash(text.replace("GUI", "HUD"), voice)).not.toBe(
      narrationTextHash(text, voice)
    );
  });

  it("changes the hash when the voice changes", () => {
    expect(narrationTextHash(text, "em_alex")).not.toBe(narrationTextHash(text, voice));
  });
});

describe("narration pronunciation overrides", () => {
  const voice = "am_michael";

  it("reads Roblox with a long o, including possessives", () => {
    expect(applyNarrationPronunciation("Roblox Studio", "en")).toBe("Row-blox Studio");
    expect(applyNarrationPronunciation("Roblox's engine", "en")).toBe("Row-blox's engine");
    expect(applyNarrationPronunciation("Play Roblox, Roblox.", "en")).toBe(
      "Play Row-blox, Row-blox."
    );
  });

  it("changes the audio hash when an override applies, and stays stable after it", () => {
    const text = "Open Roblox and buy Robux.";
    const spoken = applyNarrationPronunciation(text, "en");
    expect(spoken).toBe("Open Row-blox and buy Row-bux.");
    expect(narrationTextHash(spoken, voice)).not.toBe(narrationTextHash(text, voice));
    expect(narrationTextHash(applyNarrationPronunciation(text, "en"), voice)).toBe(
      narrationTextHash(spoken, voice)
    );
  });

  it("leaves text without overridden terms unchanged and respects word boundaries", () => {
    const plain = "A Studio module with a Part and a Mesh.";
    expect(applyNarrationPronunciation(plain, "en")).toBe(plain);
    expect(applyNarrationPronunciation("Robloxian", "en")).toBe("Robloxian");
  });

  it("fixes technical terms and identifiers the voice would mangle", () => {
    expect(applyNarrationPronunciation("Gui in player.PlayerGui and StarterGui", "en")).toBe(
      "gee-you-eye in player.Player gee-you-eye and Starter gee-you-eye"
    );
    expect(applyNarrationPronunciation("coinsStore:GetAsync and SetAsync and Async", "en")).toBe(
      "coinsStore:Get A-sink and Set A-sink and A-sink"
    );
    expect(applyNarrationPronunciation("OOP, JSON, CLI, FOV, UX", "en")).toBe(
      "oh-oh-pee, jay-son, see-ell-eye, ef-oh-vee, you-ex"
    );
    expect(applyNarrationPronunciation("ipairs, tonumber, tostring, typeof", "en")).toBe(
      "ee-pairs, toe-number, toe-string, type-of"
    );
    expect(applyNarrationPronunciation("Rojo and Wally", "en")).toBe("Roh-ho and Wall-ee");
  });

  it("reads live and lives with a short i only where they mean reside or be located", () => {
    expect(
      applyNarrationPronunciation(
        "Where things live. This lesson is about where scripts live and which one runs. The three windows you'll live in. It must live inside. Teams live under the Teams service. Where does the upgrade level live? The limit has to live on the server. Three rules to live by. Where the rules live. Where does the rule live in that snippet? Particles that live 30 seconds. Where does a camera script live, and why? Where must a guide live for the player? Game passes live on the dashboard.",
        "en"
      )
    ).toBe(
      "Where things liv. This lesson is about where scripts liv and which one runs. The three windows you'll liv in. It must liv inside. Teams liv under the Teams service. Where does the upgrade level liv? The limit has to liv on the server. Three rules to liv by. Where the rules liv. Where does the rule liv in that snippet? Particles that liv 30 seconds. Where does a camera script liv, and why? Where must a guide liv for the player? Game passes liv on the dashboard."
    );
    const longI =
      "Your game is live. The leaderboard updates live. Test live, not just in Studio. It's live-only. Works-in-Studio-broken-live.";
    expect(applyNarrationPronunciation(longI, "en")).toBe(longI);
    expect(
      applyNarrationPronunciation(
        "The memory lives in a Data Store. The counter lives on the server. Every object lives at a point. The power lives entirely on the server. Performance lives and dies. Where the meaning lives, and where bugs hide. Where the upgrade lives. Each particle lives, randomized. Where the polish lives. The path shows where the script lives, which tells you. That is where the bug lives. Where the real data lives: on the server. The lives box starts at 3. The player's lives. It reads 'Lives: 3'.",
        "en"
      )
    ).toBe(
      "The memory livs in a Data Store. The counter livs on the server. Every object livs at a point. The power livs entirely on the server. Performance livs and dies. Where the meaning livs, and where bugs hide. Where the upgrade livs. Each particle livs, randomized. Where the polish livs. The path shows where the script livs, which tells you. That is where the bug livs. Where the real data livs: on the server. The lives box starts at 3. The player's lives. It reads 'Lives: 3'."
    );
  });

  it("reads use, close, read, present and record by sentence context", () => {
    expect(
      applyNarrationPronunciation(
        "Use it freely. It uses it. Our real use is here. So every use of it errors. Cooldowns count from the last use. The most common use is defaults. A real use: ground? A legitimate use? Shape, size, and content before use. so get used to reading this tree. It used to let the game catch up.",
        "en"
      )
    ).toBe(
      "Yooz it freely. It yoozes it. Our real yooce is here. So every yooce of it errors. Cooldowns count from the last yooce. The most common yooce is defaults. A real yooce: ground? A legitimate yooce? Shape, size, and content before yooce. so get yoost to reading this tree. It used to let the game catch up."
    );
    expect(
      applyNarrationPronunciation(
        "Close Studio. You accidentally close the Explorer. Click outside to close, the backdrop. Close is idempotent. Close buttons work. Bind To Close runs. When a player gets close, a floating prompt appears. Read on how close they are to death. Verify the player is close enough.",
        "en"
      )
    ).toBe(
      "Cloze Studio. You accidentally cloze the Explorer. Click outside to cloze, the backdrop. Cloze is idempotent. Cloze buttons work. Bind To Cloze runs. When a player gets klohss, a floating prompt appears. Read on how klohss they are to death. Verify the player is klohss enough."
    );
    expect(
      applyNarrationPronunciation(
        "Your first error read like a sentence. Instructions that Roblox read once. Read the tool. Plugins present themselves. Why record keys in a table? Record the result for each action. Git records the saved file. The saved record stays. Roblox can fail to record a result.",
        "en"
      )
    ).toBe(
      "Your first error red like a sentence. Instructions that Row-blox red once. Read the tool. Plugins prih-zent themselves. Why rih-cord keys in a table? Rih-cord the result for each action. Git rih-cords the saved file. The saved record stays. Row-blox can fail to record a result."
    );
  });

  it("keeps a separate Spanish table for terms read differently per language", () => {
    expect(applyNarrationPronunciation("Roblox and Rojo", "en")).toBe("Row-blox and Roh-ho");
    expect(applyNarrationPronunciation("Roblox y Rojo", "es")).toBe("Ro-blox y Rojo");
    expect(applyNarrationPronunciation("gee-you-eye y you-eye", "es")).toBe("ge-u-i y u-i");
    expect(applyNarrationPronunciation("Vector3 and CFrame", "es")).toBe(
      "Vector tres and se-frame"
    );
    expect(narrationPronunciationCount("en")).toBe(
      Object.keys(NARRATION_PRONUNCIATIONS.en).length
    );
    expect(narrationPronunciationCount("en")).toBeGreaterThanOrEqual(20);
    expect(narrationPronunciationCount("es")).toBeGreaterThanOrEqual(20);
  });
});

describe("narration audio paths", () => {
  const hash = narrationTextHash("Hello there.", "am_michael");

  it("names sections by one-based step number", () => {
    expect(narrationSectionName(0)).toBe("step-1");
    expect(narrationSectionName(4)).toBe("step-5");
    expect(() => narrationSectionName(-1)).toThrow();
    expect(() => narrationSectionName(1.5)).toThrow();
  });

  it("builds public/audio/<slug>/<section>-<hash>.opus paths", () => {
    const file = narrationAudioFile("welcome", 0, hash);
    expect(file).toBe(`audio/welcome/step-1-${hash}.${NARRATION_AUDIO_EXT}`);
    expect(narrationAudioUrl("welcome", 0, hash)).toBe(`/${file}`);
    expect(narrationAudioUrl("welcome", 0, hash)).toMatch(
      /^\/audio\/welcome\/step-1-[0-9a-f]{16}\.opus$/
    );
  });

  it("gives the same file name for the same text and voice, and a new one for new text", () => {
    const voice = "am_michael";
    const a = narrationAudioUrl("welcome", 2, narrationTextHash("Same words.", voice));
    const b = narrationAudioUrl("welcome", 2, narrationTextHash("Same words.", voice));
    const c = narrationAudioUrl("welcome", 2, narrationTextHash("Other words.", voice));
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    // A different voice changes the file name too.
    const d = narrationAudioUrl("welcome", 2, narrationTextHash("Same words.", "em_alex"));
    expect(d).not.toBe(a);
  });

  it("rejects unsafe slugs and hashes", () => {
    expect(() => narrationAudioFile("../escape", 0, hash)).toThrow();
    expect(() => narrationAudioFile("welcome", 0, "not-a-hash")).toThrow();
  });
});

describe("narration audio manifest lookup", () => {
  const manifest: NarrationAudioManifest = {
    welcome: ["/audio/welcome/step-1-aaaaaaaaaaaaaaaa.opus", null],
  };

  it("finds the audio URL for an existing section", () => {
    expect(narrationAudioForSection(manifest, "welcome", 0)).toBe(
      "/audio/welcome/step-1-aaaaaaaaaaaaaaaa.opus"
    );
  });

  it("returns null for missing files, lessons or invalid sections", () => {
    expect(narrationAudioForSection(manifest, "welcome", 1)).toBeNull();
    expect(narrationAudioForSection(manifest, "welcome", 5)).toBeNull();
    expect(narrationAudioForSection(manifest, "unknown", 0)).toBeNull();
    expect(narrationAudioForSection(manifest, "welcome", -1)).toBeNull();
    expect(narrationAudioForSection(manifest, "welcome", 0.5)).toBeNull();
  });
});

describe("narration position memory", () => {
  it("accepts the three supported speeds", () => {
    expect([...NARRATION_SPEEDS]).toEqual([1, 1.25, 1.5]);
    expect(isNarrationSpeed(1)).toBe(true);
    expect(isNarrationSpeed(1.25)).toBe(true);
    expect(isNarrationSpeed(1.5)).toBe(true);
    expect(isNarrationSpeed(2)).toBe(false);
    expect(isNarrationSpeed("1")).toBe(false);
  });

  it("parses a stored lesson position", () => {
    expect(parseNarrationPosition('{"step":2,"time":42.5,"speed":1.25}')).toEqual({
      step: 2,
      time: 42.5,
      speed: 1.25,
    });
    expect(parseNarrationPosition('{"step":0,"time":0,"speed":1}')).toEqual({
      step: 0,
      time: 0,
      speed: 1,
    });
  });

  it("ignores malformed or unsupported stored values", () => {
    expect(parseNarrationPosition(null)).toBeNull();
    expect(parseNarrationPosition("")).toBeNull();
    expect(parseNarrationPosition("not json")).toBeNull();
    expect(parseNarrationPosition('{"step":-1,"time":3,"speed":1}')).toBeNull();
    expect(parseNarrationPosition('{"step":0,"time":-5,"speed":1}')).toBeNull();
    expect(parseNarrationPosition('{"step":0,"time":3,"speed":2}')).toBeNull();
    expect(parseNarrationPosition('{"step":1.5,"time":3,"speed":1}')).toBeNull();
  });

  it("keys position per lesson", () => {
    expect(narrationPositionKey("welcome")).toBe(`${NARRATION_POSITION_KEY_PREFIX}welcome`);
    expect(narrationPositionKey("welcome")).not.toBe(narrationPositionKey("variables"));
  });
});

describe("lesson narration coverage", () => {
  const manifest = JSON.parse(
    readFileSync(path.join(process.cwd(), "src/generated/audio-manifest.json"), "utf8")
  ) as Record<string, (string | null)[] | undefined>;
  const metas = readLessonMetas();

  it("has a manifest entry and clip file for every step of every lesson", () => {
    expect(metas.length).toBeGreaterThan(0);
    const lessonSlugs = new Set(metas.map((meta) => meta.slug));
    const missingLessons = metas
      .map((meta) => meta.slug)
      .filter((slug) => !Array.isArray(manifest[slug]));
    const extraLessons = Object.keys(manifest).filter((slug) => !lessonSlugs.has(slug));
    expect(missingLessons, "lessons without a narration manifest entry").toEqual([]);
    expect(extraLessons, "manifest entries without a lesson").toEqual([]);

    const problems: string[] = [];
    for (const meta of metas) {
      const lesson = readLesson(meta.slug);
      if (!lesson) {
        problems.push(`${meta.slug}: lesson source is missing`);
        continue;
      }
      const stepCount = Math.max(splitLessonSource(lesson.content).length, 1);
      const entries = manifest[meta.slug];
      if (!Array.isArray(entries)) continue;
      if (entries.length !== stepCount) {
        problems.push(
          `${meta.slug}: manifest has ${entries.length} clip entries for ${stepCount} lesson steps`
        );
      }
      entries.forEach((entry, index) => {
        const step = index + 1;
        if (typeof entry !== "string") {
          problems.push(`${meta.slug} step ${step}: manifest entry is missing`);
          return;
        }
        if (
          !new RegExp(`^/audio/${meta.slug}/step-${step}-[0-9a-f]{16}\\.opus$`).test(entry)
        ) {
          problems.push(`${meta.slug} step ${step}: unexpected clip URL ${entry}`);
          return;
        }
        const file = path.join(process.cwd(), "public", entry.replace(/^\//, ""));
        if (!existsSync(file)) {
          problems.push(`${meta.slug} step ${step}: clip file is missing at ${entry}`);
          return;
        }
        const bytes = readFileSync(file);
        if (bytes.length === 0) {
          problems.push(`${meta.slug} step ${step}: clip file is empty at ${entry}`);
        } else if (bytes.subarray(0, 4).toString("latin1") !== "OggS") {
          problems.push(`${meta.slug} step ${step}: clip file is not Ogg audio at ${entry}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });
});
