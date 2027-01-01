/**
 * Holiday event visuals (New Year fireworks).
 *
 * A device-level appearance choice, stored beside the light/dark preference in
 * localStorage so it works for guests and signed-in learners alike and never
 * touches progress, account rows, the leaderboard or certificates. The visuals
 * are on by default for the season; the Settings switch turns them off. The
 * storage key is the same one the old holiday theme used, so a saved "off"
 * choice from that theme keeps hiding the holiday visuals.
 */

export const HOLIDAY_THEME_STORAGE_KEY = "rocourse:holiday-theme:v1";
export const HOLIDAY_THEME_CLASS = "holiday";

export interface HolidayThemeState {
  /** Show the holiday event visuals (New Year fireworks in the background). */
  enabled: boolean;
}

export const DEFAULT_HOLIDAY_THEME: HolidayThemeState = {
  enabled: true,
};

/**
 * Reads a stored value defensively. A missing, corrupt or unexpected value
 * falls back to the holiday default (on). Older values from the Christmas
 * theme may carry extra fields such as `bannerDismissed`; they are ignored,
 * and `enabled: false` still turns the visuals off.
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
    };
  } catch {
    return { ...DEFAULT_HOLIDAY_THEME };
  }
}

/**
 * Runs in the root layout's <head> before first paint. It mirrors the stored
 * choice onto <html> immediately so the fireworks never flash on screen for a
 * learner who turned them off. With no saved value the visuals are on,
 * matching DEFAULT_HOLIDAY_THEME.
 */
export const HOLIDAY_THEME_BOOT_SCRIPT = `(function(){try{var root=document.documentElement;root.classList.add(${JSON.stringify(
  HOLIDAY_THEME_CLASS
)});var raw=localStorage.getItem(${JSON.stringify(
  HOLIDAY_THEME_STORAGE_KEY
)});if(raw){var value=JSON.parse(raw);if(value&&value.enabled===false)root.classList.remove(${JSON.stringify(
  HOLIDAY_THEME_CLASS
)});}}catch(error){}})();`;
