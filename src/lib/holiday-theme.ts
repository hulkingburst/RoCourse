/**
 * Holiday theme state (Update 18).
 *
 * A device-level appearance choice, stored beside the light/dark preference in
 * localStorage so it works for guests and signed-in learners alike and never
 * touches progress, account rows, the leaderboard or certificates. The theme
 * is on by default for the season; the banner has its own dismissed flag so
 * closing it stays closed even after the theme is switched off and on again.
 */

export const HOLIDAY_THEME_STORAGE_KEY = "rocourse:holiday-theme:v1";
export const HOLIDAY_THEME_CLASS = "holiday";
export const HOLIDAY_BANNER_DISMISSED_CLASS = "holiday-banner-dismissed";

export interface HolidayThemeState {
  /** Show the red/green holiday accent and the top banner. */
  enabled: boolean;
  /** True once the learner has closed the banner. */
  bannerDismissed: boolean;
}

export const DEFAULT_HOLIDAY_THEME: HolidayThemeState = {
  enabled: true,
  bannerDismissed: false,
};

/**
 * Reads a stored value defensively. A missing, corrupt or unexpected value
 * falls back to the holiday default (on, banner visible).
 */
export function parseHolidayTheme(raw: string | null): HolidayThemeState {
  if (!raw) return { ...DEFAULT_HOLIDAY_THEME };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_HOLIDAY_THEME };
    }
    const record = parsed as Record<string, unknown>;
    return {
      enabled: record.enabled !== false,
      bannerDismissed: record.bannerDismissed === true,
    };
  } catch {
    return { ...DEFAULT_HOLIDAY_THEME };
  }
}

/**
 * Runs in the root layout's <head> before first paint. It mirrors the stored
 * choice onto <html> immediately so the holiday colours and banner are right
 * from the first frame (no flash of blue or of a dismissed banner). With no
 * saved value the holiday theme is on, matching DEFAULT_HOLIDAY_THEME.
 */
export const HOLIDAY_THEME_BOOT_SCRIPT = `(function(){try{var root=document.documentElement;root.classList.add(${JSON.stringify(
  HOLIDAY_THEME_CLASS
)});var raw=localStorage.getItem(${JSON.stringify(
  HOLIDAY_THEME_STORAGE_KEY
)});if(raw){var value=JSON.parse(raw);if(value&&value.enabled===false)root.classList.remove(${JSON.stringify(
  HOLIDAY_THEME_CLASS
)});if(value&&value.bannerDismissed===true)root.classList.add(${JSON.stringify(
  HOLIDAY_BANNER_DISMISSED_CLASS
)});}}catch(error){}})();`;
