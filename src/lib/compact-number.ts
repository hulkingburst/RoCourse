/**
 * Formats a landing-page counter so it stays short inside a small stat card.
 * Values below 10,000 keep their exact digits with locale grouping ("9,999").
 * Larger values use one short suffix ("12.3k", "200k", "1.2M", "3B", "1.2T").
 */
export function formatStatNumber(value: number, locale: string): string {
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  if (abs < 10_000) {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
      value
    );
  }

  const units = [
    { size: 1e12, suffix: "T" },
    { size: 1e9, suffix: "B" },
    { size: 1e6, suffix: "M" },
    { size: 1e3, suffix: "k" },
  ];
  let index = units.findIndex((unit) => abs >= unit.size);
  if (index === -1) index = units.length - 1;
  const scaled = abs / units[index].size;
  let rounded = scaled < 100 ? Math.round(scaled * 10) / 10 : Math.round(scaled);
  // 999.6k rounds to 1000k; show 1M instead (the same rollover applies at every
  // unit, including B to T).
  if (rounded >= 1000 && index > 0) {
    index -= 1;
    rounded = Math.round((abs / units[index].size) * 10) / 10;
  }
  const number = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(rounded);
  return `${value < 0 ? "-" : ""}${number}${units[index].suffix}`;
}
