"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { signOut, useSession } from "next-auth/react";
import {
  Download,
  Globe2,
  Languages,
  Loader2,
  Palette,
  PenLine,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  UserCircle2,
} from "lucide-react";

import { useRouter } from "@/i18n/navigation";
import { ThemePicker } from "@/components/settings/theme-picker";
import { HolidayThemeToggle } from "@/components/settings/holiday-theme-toggle";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  applyImportedProgress,
  buildProgressExport,
  parseProgressImport,
  progressExportFilename,
} from "@/lib/export";
import {
  changeUsername,
  deleteAccount,
  setLeaderboardHidden as saveLeaderboardHidden,
  setPublicProfile as savePublicProfile,
  type ChangeUsernameResult,
} from "@/lib/account-actions";
import type { UsernameChangeInfo } from "@/lib/account";
import { waitForHydration } from "@/lib/sync";

/**
 * Downloads the current progress backup. Waits for the progress store to
 * rehydrate from localStorage first so a freshly-opened settings page can never
 * export a partial/empty file while loading.
 */
async function downloadProgressExport() {
  await waitForHydration();
  const payload = buildProgressExport();
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = progressExportFilename();
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function usernameErrorLabel(
  t: ReturnType<typeof useTranslations<"settings">>,
  result: NonNullable<ChangeUsernameResult>
): string {
  if (result.error === "cooldown" && result.nextChangeAt) {
    return t("usernameErrorCooldown", { date: formatDate(result.nextChangeAt) });
  }
  const suffix = result.error
    ? `${result.error.charAt(0).toUpperCase()}${result.error.slice(1)}`
    : "";
  return t(`usernameError${suffix}`);
}

export function SettingsClient({ account }: { account: UsernameChangeInfo | null }) {
  const t = useTranslations("settings");
  const lang = useTranslations("language");
  const router = useRouter();
  const { update } = useSession();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [importStatus, setImportStatus] = React.useState<"idle" | "ok" | "error">("idle");
  const [editingUsername, setEditingUsername] = React.useState(false);
  const [usernameSubmitting, setUsernameSubmitting] = React.useState(false);
  const [usernameError, setUsernameError] = React.useState<string | null>(null);
  const [usernameSaved, setUsernameSaved] = React.useState(false);
  // Participation is opt-out, and the column defaults to false (visible), so a
  // missing account state must not fall back to hidden.
  const [leaderboardHidden, setLeaderboardHidden] = React.useState(
    account?.hideFromLeaderboard ?? false
  );
  const [leaderboardStatus, setLeaderboardStatus] = React.useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  // Profiles are public by default (the column defaults to true), so the
  // initial state is the account's real stored choice.
  const [publicProfile, setPublicProfile] = React.useState(account?.publicProfile ?? true);
  const [profileStatus, setProfileStatus] = React.useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteText, setDeleteText] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const handleImportFile = React.useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const raw = typeof reader.result === "string" ? reader.result : "";
        const result = parseProgressImport(raw);
        if (!result.ok) {
          setImportStatus("error");
          return;
        }
        if (window.confirm(t("dataImportConfirm"))) {
          await waitForHydration();
          applyImportedProgress(result.progress);
          setImportStatus("ok");
        } else {
          setImportStatus("idle");
        }
      };
      reader.onerror = () => setImportStatus("error");
      reader.readAsText(file);
    },
    [t]
  );

  const handleUsernameSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setUsernameError(null);
    setUsernameSaved(false);
    setUsernameSubmitting(true);
    const formData = new FormData(e.currentTarget);
    const result = await changeUsername(formData);
    if (result.error) {
      setUsernameError(usernameErrorLabel(t, result));
      setUsernameSubmitting(false);
      return;
    }
    setUsernameSubmitting(false);
    setEditingUsername(false);
    setUsernameSaved(true);
    await update();
    router.refresh();
  };

  const handleLeaderboardHidden = async (hidden: boolean) => {
    const previous = leaderboardHidden;
    setLeaderboardHidden(hidden);
    setLeaderboardStatus("saving");
    const result = await saveLeaderboardHidden(hidden);
    if (result.error) {
      setLeaderboardHidden(previous);
      setLeaderboardStatus("error");
      return;
    }
    setLeaderboardStatus("saved");
  };

  const handleProfileVisibility = async (visible: boolean) => {
    const previous = publicProfile;
    setPublicProfile(visible);
    setProfileStatus("saving");
    const result = await savePublicProfile(visible);
    if (result.error) {
      setPublicProfile(previous);
      setProfileStatus("error");
      return;
    }
    setProfileStatus("saved");
  };

  const handleDeleteAccount = async () => {
    if (deleteText.trim().toUpperCase() !== "DELETE") {
      setDeleteError(t("deleteConfirmMismatch"));
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    const result = await deleteAccount(deleteText);
    if (result.error) {
      setDeleteError(t("deleteError"));
      setDeleting(false);
      return;
    }
    // The account (and its server-side data) is gone. Clear the session cookie
    // so a JWT for a deleted user cannot keep acting as that account.
    await signOut({ redirect: false });
    router.replace("/");
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-6 py-10">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {account ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCircle2 className="h-5 w-5 text-primary" />
              {t("accountTitle")}
            </CardTitle>
            <CardDescription>{t("accountHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {editingUsername ? (
              <form onSubmit={handleUsernameSubmit} className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="username">{t("newUsernameLabel")}</Label>
                  <Input
                    id="username"
                    name="name"
                    required
                    autoFocus
                    maxLength={40}
                    defaultValue={account.name}
                  />
                </div>
                {usernameError ? (
                  <p className="text-sm text-destructive">{usernameError}</p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" disabled={usernameSubmitting}>
                    {usernameSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    {t("usernameSave")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={usernameSubmitting}
                    onClick={() => {
                      setEditingUsername(false);
                      setUsernameError(null);
                    }}
                  >
                    {t("usernameCancel")}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <span className="block text-sm text-muted-foreground">
                    {t("usernameLabel")}
                  </span>
                  <span className="block font-semibold">{account.name}</span>
                  {!account.canChange && account.nextChangeAt ? (
                    <span className="block text-xs text-muted-foreground">
                      {t("usernameNextChange", { date: formatDate(account.nextChangeAt) })}
                    </span>
                  ) : null}
                  {usernameSaved ? (
                    <span className="block text-sm font-medium text-success">
                      {t("usernameChanged")}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!account.canChange}
                    onClick={() => setEditingUsername(true)}
                  >
                    <PenLine className="h-4 w-4" />
                    {t("changeUsernameButton")}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {account ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe2 className="h-5 w-5 text-primary" />
              {t("publicProfileTitle")}
            </CardTitle>
            <CardDescription>{t("publicProfileHint")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <label
              htmlFor="profile-private"
              className="flex cursor-pointer items-start gap-3"
            >
                              <input
                id="profile-private"
                type="checkbox"
                checked={!publicProfile}
                disabled={profileStatus === "saving"}
                onChange={(event) => handleProfileVisibility(!event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                <span className="block text-sm font-medium">
                  {t("publicProfileHideLabel")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("publicProfileHideHint")}
                </span>
              </span>
            </label>
            {profileStatus === "saved" ? (
              <p aria-live="polite" className="text-sm font-medium text-success">
                {t("publicProfileSaved")}
              </p>
            ) : null}
            {profileStatus === "error" ? (
              <p aria-live="polite" className="text-sm font-medium text-destructive">
                {t("publicProfileError")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {account ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-primary" />
              {t("leaderboardTitle")}
            </CardTitle>
            <CardDescription>{t("leaderboardHint")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <label
              htmlFor="leaderboard-hidden"
              className="flex cursor-pointer items-start gap-3"
            >
              <input
                id="leaderboard-hidden"
                type="checkbox"
                checked={leaderboardHidden}
                disabled={leaderboardStatus === "saving"}
                onChange={(event) => handleLeaderboardHidden(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                <span className="block text-sm font-medium">
                  {t("leaderboardShowLabel")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("leaderboardShowHint")}
                </span>
              </span>
            </label>
            {leaderboardStatus === "saved" ? (
              <p aria-live="polite" className="text-sm font-medium text-success">
                {t("leaderboardSaved")}
              </p>
            ) : null}
            {leaderboardStatus === "error" ? (
              <p aria-live="polite" className="text-sm font-medium text-destructive">
                {t("leaderboardError")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-primary" />
            {t("appearanceTitle")}
          </CardTitle>
          <CardDescription>{t("appearanceHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium">{t("themeLabel")}</span>
          <ThemePicker />
        </CardContent>
      </Card>

      <HolidayThemeToggle />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Languages className="h-5 w-5 text-primary" />
            {lang("label")}
          </CardTitle>
          <CardDescription>{t("languageHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium">{t("languageLabel")}</span>
          <LanguageSwitcher />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-5 w-5 text-primary" />
            {t("dataTitle")}
          </CardTitle>
          <CardDescription>{t("dataHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <span className="text-sm text-muted-foreground">{t("dataDescription")}</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadProgressExport}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Download className="h-4 w-4" />
              {t("dataExportButton")}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors hover:bg-accent"
            >
              <Upload className="h-4 w-4" />
              {t("dataImportButton")}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) handleImportFile(file);
                event.target.value = "";
              }}
            />
          </div>
          {importStatus !== "idle" && (
            <p
              aria-live="polite"
              className={`text-sm font-medium ${importStatus === "ok" ? "text-success" : "text-destructive"}`}
            >
              {importStatus === "ok" ? t("dataImportSuccess") : t("dataImportError")}
            </p>
          )}
        </CardContent>
      </Card>

      {account ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" />
              {t("deleteTitle")}
            </CardTitle>
            <CardDescription>{t("deleteHint")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">{t("deleteDescription")}</p>
            {!deleteOpen ? (
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setDeleteOpen(true);
                  setDeleteError(null);
                }}
              >
                <Trash2 className="h-4 w-4" />
                {t("deleteButton")}
              </Button>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="delete-confirm">{t("deleteConfirmLabel")}</Label>
                  <Input
                    id="delete-confirm"
                    value={deleteText}
                    onChange={(event) => setDeleteText(event.target.value)}
                    placeholder={t("deleteConfirmPlaceholder")}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                {deleteError ? (
                  <p aria-live="polite" className="text-sm font-medium text-destructive">
                    {deleteError}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={deleting || deleteText.trim().toUpperCase() !== "DELETE"}
                    onClick={handleDeleteAccount}
                  >
                    {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {t("deleteConfirmButton")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={deleting}
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeleteText("");
                      setDeleteError(null);
                    }}
                  >
                    {t("deleteCancel")}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center gap-2 rounded-lg border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
        <Sparkles className="h-4 w-4 shrink-0" />
        <span>{t("comingSoon")}</span>
      </div>
    </div>
  );
}
