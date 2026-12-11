import * as React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Flame,
  ListChecks,
  ShieldCheck,
  Timer,
  Trophy,
  Zap,
} from "lucide-react";
import { ActivityCalendar } from "@/components/profile/activity-calendar";
import { Avatar } from "@/components/profile/avatar";
import { BadgesSection } from "@/components/profile/badges";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PublicProfile } from "@/lib/users";
import { courseTitleKey } from "@/lib/course-titles";
import { getTitleById } from "@/lib/titles";
import { levelProgress } from "@/lib/xp";
import { ShareLinkButton } from "@/components/share/share-link-button";
import { ProfileFollowActions } from "@/components/profile/profile-follow-actions";

function Stat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

export function PublicProfileView({ profile }: { profile: PublicProfile }) {
  const t = useTranslations("profile");
  const sectionNs = useTranslations("section");
  const format = useFormatter();
  const titleNs = useTranslations("title");
  const course = useTranslations("course");
  const { stats } = profile;
  const titleDef = getTitleById(profile.title);
  const joined = format.dateTime(new Date(profile.createdAt), {
    year: "numeric",
    month: "long",
  });
  const hasActivity = Object.keys(stats.activityDays).length > 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      {!profile.isPublic ? (
        <div className="rounded-lg border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {t("privateProfileTitle")}
          </span>{" "}
          {t("privateProfileNote")}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-4">
        <Avatar
          seed={profile.avatar}
          name={profile.name}
          className="h-16 w-16 text-2xl"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {profile.isPublic ? (
              <ShareLinkButton
                path={`/u/${profile.handle}`}
                labelKey="shareProfile"
                variant="outline"
                size="sm"
              />
            ) : null}
            <Link
              href="/leaderboard"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-4 hover:text-primary/80"
            >
              <Trophy className="h-3.5 w-3.5" />
              {t("seeLeaderboard")}
            </Link>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-3xl font-bold tracking-tight">{profile.name}</h1>
            {titleDef ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground">
                <titleDef.icon className="h-3.5 w-3.5 text-primary" />
                {titleNs(`${titleDef.id}.name`)}
              </span>
            ) : null}
            <span
              aria-hidden
              className="hidden h-5 w-px bg-border sm:block"
            />
            <ProfileFollowActions
              handle={profile.handle}
              name={profile.name}
              initialFollowers={profile.followerCount}
              initialFollowing={profile.followingCount}
            />
          </div>
          {profile.status ? (
            <p className="mt-1 break-words text-sm text-muted-foreground">
              {profile.status}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-muted-foreground">
            {t("joinedAt", { handle: profile.handle, date: joined })}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Stat
          icon={<Zap className="h-4 w-4" />}
          label={t("statLevel")}
          value={String(levelProgress(stats.xp).level)}
        />
        <Stat
          icon={<BookOpen className="h-4 w-4" />}
          label={t("statLessons")}
          value={`${stats.lessonsCompleted}/${profile.totalLessons}`}
        />
        <Stat
          icon={<Flame className="h-4 w-4" />}
          label={t("dayStreak")}
          value={String(stats.streak)}
        />
        <Stat
          icon={<Flame className="h-4 w-4" />}
          label={t("bestStreak")}
          value={String(stats.longestStreak)}
        />
        <Stat
          icon={<ListChecks className="h-4 w-4" />}
          label={t("statMiniQuizzes")}
          value={String(stats.quickQuizzesCompleted)}
        />
        <Stat
          icon={<CalendarDays className="h-4 w-4" />}
          label={t("statDailyChallenges")}
          value={String(stats.dailyChallengesCompleted)}
        />
        <Stat
          icon={<Trophy className="h-4 w-4" />}
          label={t("statDrillsBest")}
          value={String(stats.drillHighScore)}
        />
        <Stat
          icon={<Timer className="h-4 w-4" />}
          label={t("statDrillsPlayed")}
          value={String(stats.drillsPlayed)}
        />
        <Stat
          icon={<Trophy className="h-4 w-4" />}
          label={t("courses")}
          value={String(profile.completions.length)}
        />
      </div>

      <Card>
        <CardContent className="pt-6">
          <BadgesSection stats={profile.badgeStats} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" />
            {t("recentActivity")}
          </CardTitle>
          <CardDescription>{t("recentActivityHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {hasActivity ? (
            <ActivityCalendar activityDays={stats.activityDays} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("noPublicActivity")}</p>
          )}
        </CardContent>
      </Card>

      {profile.completions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-primary" />
              {t("coursesCompleted")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {profile.completions.map((completion) => (
              <div
                key={completion.courseId}
                className="flex items-center justify-between gap-2"
              >
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  {course(courseTitleKey(completion.courseId))}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {format.dateTime(new Date(completion.completedAt))}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {profile.sectionCertificates.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-muted-foreground" />
              {t("sectionCertificates")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {profile.sectionCertificates.map((certificate) => (
              <div
                key={certificate.sectionId}
                className="flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {sectionNs.has(certificate.sectionId)
                    ? sectionNs(certificate.sectionId)
                    : certificate.title}
                </span>
                <span className="text-xs text-muted-foreground">
                  {format.dateTime(new Date(certificate.completedAt))}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" />
        {t("privacyNote")}
      </p>
    </div>
  );
}
