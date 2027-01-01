/**
 * Temporary top banner announcing that site feedback works again.
 *
 * The banner is a one-off notice tied to a fixed end time: it shows for 24
 * hours after the 2027-01-01 evening deploy and then never shows again.
 * 19:05 America/New_York on 2027-01-02 is 00:05 UTC on 2027-01-03 (EST).
 *
 * Dismissal is a per-device browser preference stored in localStorage, beside
 * the theme choice. It never touches progress, account rows or any user data.
 */

export const FEEDBACK_BANNER_ENDS_AT = Date.parse(
  "2027-01-02T19:05:00-05:00"
);

export const FEEDBACK_BANNER_STORAGE_KEY = "rocourse:feedback-banner-dismissed:v1";

/** True only while the 24-hour window is open. */
export function isFeedbackBannerActive(now: number = Date.now()): boolean {
  return now < FEEDBACK_BANNER_ENDS_AT;
}
