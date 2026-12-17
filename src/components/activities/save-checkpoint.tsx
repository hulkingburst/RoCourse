"use client";

import { useTranslations } from "next-intl";
import { markActivity } from "@/components/activities/activity-context";
import {
  BuildCheckpoint,
  type CheckpointPiece,
} from "@/components/activities/build-checkpoint";

interface SaveCheckpointProps {
  instruction: string;
  /** The save-hardening pieces the learner has to assemble. */
  pieces: CheckpointPiece[];
  /** Editable starting scaffold shown in the editor. */
  starterCode?: string;
  /**
   * Hidden Luau checks appended after the learner's code and run in the same
   * sandbox as the other graded activities. Every check must pass; there is no
   * accepted-answer fallback, so the checks cannot be switched off.
   */
  checks: string;
  checkSetup?: string;
  hint?: string;
  explanation?: string;
  label?: string;
  alreadySolved?: boolean;
}

/**
 * The save-data hardening checkpoint. It reuses the checkpoint editor and
 * hidden-check harness from `BuildCheckpoint`, with its own activity label and
 * checklist heading for the save-data lesson.
 */
export function SaveCheckpoint(props: SaveCheckpointProps) {
  const t = useTranslations("activity");
  return (
    <BuildCheckpoint
      {...props}
      label={props.label ?? t("saveCheckpointLabel")}
      piecesLabel={t("saveCheckpointPieces")}
    />
  );
}

markActivity(SaveCheckpoint);
