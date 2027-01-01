"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { Heart, Mail, Star } from "lucide-react";
import { useUiStore } from "@/lib/ui-store";
import { cn } from "@/lib/utils";
import { FeedbackButton } from "@/components/feedback/feedback-button";
import { FollowUsButton } from "@/components/layout/follow-us-button";
import { FeedbackDialog } from "@/components/feedback/feedback-dialog";
import { useBottomDockGuard } from "@/lib/use-bottom-dock-guard";
import { SiteHeader } from "@/components/layout/site-header";
import { FeedbackBanner } from "@/components/layout/feedback-banner";
import { SidebarNav } from "@/components/layout/course-sidebar";
import { useGuestXpReporter } from "@/lib/use-guest-xp-reporter";
import { useNotifications } from "@/lib/use-notifications";
import { BadgeCelebration } from "@/components/layout/badge-celebration";
import type { CourseSection, SearchEntry } from "@/lib/types";

const MOBILE_VIEWPORT_QUERY = "(max-width: 639px)";

function subscribeToMobileViewport(onStoreChange: () => void) {
  const mediaQuery = window.matchMedia(MOBILE_VIEWPORT_QUERY);
  mediaQuery.addEventListener("change", onStoreChange);
  return () => mediaQuery.removeEventListener("change", onStoreChange);
}

function getMobileViewportSnapshot() {
  return window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
}

function getServerMobileViewportSnapshot() {
  return false;
}

export function AppShell({
  children,
  sections,
  searchEntries,
  totalLessons,
}: {
  children: React.ReactNode;
  sections: CourseSection[];
  searchEntries: SearchEntry[];
  totalLessons: number;
}) {
  const sidebarCollapsed = useUiStore((state) => state.sidebarCollapsed);
  const pathname = usePathname();
  const t = useTranslations("footer");
  const navT = useTranslations("nav");
  const footerRef = React.useRef<HTMLElement>(null);
  const [footerVisible, setFooterVisible] = React.useState(false);
  const isMobile = React.useSyncExternalStore(
    subscribeToMobileViewport,
    getMobileViewportSnapshot,
    getServerMobileViewportSnapshot
  );
  const footerObserverAvailable =
    typeof window !== "undefined" && "IntersectionObserver" in window;
  // True while the bottom strip holds something the learner has to tap — a
  // lesson's Continue row, the completion screen's buttons. The floating
  // actions own that strip, so they step aside rather than sit on top of it.
  const dockOccupied = useBottomDockGuard();

  // Hide the fixed actions only when the footer is actually in view on
  // narrow screens. Browsers without IntersectionObserver get Option 1's
  // bottom clearance instead.
  React.useEffect(() => {
    if (!isMobile || !footerObserverAvailable) return;

    const footer = footerRef.current;
    if (!footer) return;

    const observer = new IntersectionObserver(
      ([entry]) => setFooterVisible(entry.isIntersecting),
      { threshold: 0.01 }
    );
    observer.observe(footer);

    return () => observer.disconnect();
  }, [footerObserverAvailable, isMobile]);

  const hideFloatingControls = dockOccupied || (isMobile && footerVisible);

  const lessonSlugs = React.useMemo(
    () =>
      new Set(
        sections.flatMap((section) =>
          section.lessons.map((lesson) => lesson.slug)
        )
      ),
    [sections]
  );

  useGuestXpReporter();
  useNotifications(totalLessons, lessonSlugs);

  return (
    <div className="min-h-screen">
      <BadgeCelebration />
      <FeedbackDialog />
      {!sidebarCollapsed && (
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-80 border-r bg-sidebar text-sidebar-foreground lg:block">
          <SidebarNav sections={sections} />
        </aside>
      )}

      <div
        className={cn(
          "flex min-h-screen flex-col transition-[padding] duration-200",
          sidebarCollapsed ? "lg:pl-0" : "lg:pl-80"
        )}
      >
        <FeedbackBanner />
        <SiteHeader sections={sections} searchEntries={searchEntries} />
        <main
          key={pathname}
          className="flex-1 animate-in fade-in duration-200 motion-reduce:animate-none"
        >
          {children}
        </main>
        <footer
          ref={footerRef}
          className={cn(
            "border-t",
            isMobile && footerObserverAvailable === false ? "pt-6 pb-24" : "py-6"
          )}
        >
          <div className="mx-auto flex max-w-3xl flex-col items-center justify-between gap-2 px-6 text-center text-xs text-muted-foreground sm:flex-row sm:text-left">
            <p>{t("about", { courseName: process.env.NEXT_PUBLIC_COURSE_NAME ?? "RoCourse" })}</p>
            <p className="font-mono">{t("tagline")}</p>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <Link
                href="/privacy"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("privacy")}
              </Link>
              <Link
                href="/terms"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("terms")}
              </Link>
              <Link
                href="/terms#dmca"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("takedown")}
              </Link>
              <Link
                href="/faq"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("faq")}
              </Link>
              <Link
                href="/guides"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("guides")}
              </Link>
              <Link
                href="/contact"
                className="flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                <Mail className="h-3 w-3" />
                {t("contact")}
              </Link>
              {/* The floating actions yield to whatever is in the bottom
                  strip, so the footer is the one place feedback is always
                  reachable from. */}
              <FeedbackButton />
              <FollowUsButton />
              <a
                href="https://throne.com/hulkingburst"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("donateAria")}
                className="flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                <Heart className="h-3 w-3" />
                {t("donate")}
              </a>
            </div>
            <p className="w-full pt-1 text-center text-[11px] leading-snug text-muted-foreground/80">
              {t("narrationCredit")}
            </p>
            <p className="w-full pt-1 text-center text-[11px] leading-snug text-muted-foreground/80">
              {t("disclaimer")}
            </p>
          </div>
        </footer>
      </div>
      <div
        className={cn(
          "fixed bottom-5 right-5 z-50 flex items-center gap-2 transition-[opacity,transform] duration-200 motion-reduce:transition-none",
          hideFloatingControls && "pointer-events-none translate-y-2 opacity-0"
        )}
        aria-hidden={hideFloatingControls}
        inert={hideFloatingControls}
      >
        <a
          href="https://github.com/hulkingburst/RoCourse"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={navT("starOnGithub")}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card/90 text-sm font-semibold text-foreground shadow-lg backdrop-blur transition-all duration-200 hover:scale-[1.04] hover:bg-accent active:scale-95 sm:w-auto sm:gap-2 sm:px-4"
        >
          <Star className="h-4 w-4 fill-current text-amber-400" />
          <span className="hidden sm:inline">{navT("star")}</span>
        </a>
        <FollowUsButton variant="floating" />
        <FeedbackButton variant="floating" />
      </div>
    </div>
  );
}
