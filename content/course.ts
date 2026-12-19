import type { CourseSectionConfig } from "@/lib/types";

/**
 * The course outline. Sections appear in the sidebar in this order.
 * Lesson files in `content/lessons/` reference a section via their `sectionId`.
 *
 * Adding a new section here + a `content/lessons/*.mdx` file with the matching
 * `sectionId` is all that's needed to grow the course.
 *
 * Sections marked `optional` sit past the end of the main path (after the final
 * project) and their first lesson is unlocked from the start, so a newcomer who
 * already knows the basics can jump straight into them.
 */
export const courseSections: CourseSectionConfig[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    description:
      "Install Roblox Studio and learn to find your way around it before writing a single line of code.",
    order: 0,
  },
  {
    id: "luau-basics",
    title: "Luau Basics",
    description:
      "The building blocks of every script: variables, types, functions, conditionals, loops, tables, timing, and events.",
    order: 1,
  },
  {
    id: "data",
    title: "Player Data & Security",
    description:
      "Leaderboards, saving between visits, and why the server — never the client — is the source of truth.",
    order: 2,
  },
  {
    id: "ui-screens",
    title: "UI & Screens",
    description:
      "Build the player's interface from scratch — frames, text, cuts, input, shop panels, and menus that open and close.",
    order: 3,
  },
  {
    id: "gameplay",
    title: "Game Systems",
    description:
      "Build a working clicker game: currency, upgrades, and the client-server bridge that keeps it secure.",
    order: 4,
  },
  {
    id: "objects",
    title: "World & Players",
    description:
      "Parts, attributes, sounds, players and their characters, and smooth tweens that make the world feel alive.",
    order: 5,
  },
  {
    id: "publishing",
    title: "Publishing & Testing",
    description:
      "Put your game online, enable real data store saves, and run the full persistence loop.",
    order: 6,
  },
  {
    id: "leveling-up",
    title: "Leveling Up",
    description:
      "Read errors like a pro, debug systematically, and map what comes after this course.",
    order: 7,
  },
  {
    id: "final-project",
    title: "Final Project",
    description:
      "Build one complete game across four 40-minute sessions — with an 8-item rubric, two build checkpoints, and a playtest matrix that proves it works.",
    order: 8,
  },
  {
    id: "anti-cheat",
    title: "Anti-Cheat & Safety",
    description:
      "One security path for your game — trust boundaries, a threat model, an audit checklist, and a shield test you run against it.",
    order: 9,
    optional: true,
  },
  {
    id: "advanced-studio",
    title: "Advanced Studio",
    description:
      "Go beyond scripting the game: render live 3D previews with ViewportFrames and build your own Roblox Studio plugins.",
    order: 10,
    optional: true,
  },
];

export const courseName = "RoCourse";
export const courseTagline =
  "Learn to build real Roblox games by understanding how the code works — not by copying tutorials.";
