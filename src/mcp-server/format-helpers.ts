/**
 * @fileoverview Shared formatting helpers for Scorecard API codes and published rates.
 * @module mcp-server/format-helpers
 */

/** Map ownership integer to human-readable label */
export function ownershipLabel(v: number | null | undefined): string {
  if (v == null) return 'Unknown';
  return v === 1 ? 'Public' : v === 2 ? 'Private nonprofit' : v === 3 ? 'For-profit' : String(v);
}

/** Map degree level integer to label */
export function degreeLevelLabel(v: number | null | undefined): string {
  if (v == null) return 'Unknown';
  const map: Record<number, string> = {
    0: 'Not classified',
    1: 'Certificate',
    2: "Associate's",
    3: "Bachelor's",
    4: 'Entirely graduate-degree granting',
  };
  return map[v] ?? String(v);
}

/** Format a published decimal rate as a rounded percentage alongside the exact reported value. */
export function formatReportedRate(v: number | null | undefined): string {
  if (v == null) return 'Not available';
  return `${(v * 100).toFixed(1)}% | Reported value: ${v}`;
}
