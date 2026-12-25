/**
 * @fileoverview Shared readable rendering for Scorecard program outcomes and their provenance.
 * @module mcp-server/program-format
 */
import type { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import type {
  ProgramMetricScopeSchema,
  ProgramProvenanceSchema,
} from '@/data/program-provenance.js';
import type {
  CompletionMetricsSchema,
  ProgramDebtMetricsSchema,
  programOutcomes,
} from '@/services/scorecard/program-outcomes.js';

/** Keep line breaks inside the value, including when it appears in a heading. */
export function programText(value: string): string {
  return value
    .split(/([\r\n])/)
    .map((part) => {
      if (part === '\r') return '&#13;';
      if (part === '\n') return '&#10;';
      return escapeMarkdownInline(part);
    })
    .join('');
}

/** Group the integer part without rounding the reported precision. */
export function programNumber(value: number): string {
  const decimal = String(value);
  if (decimal.includes('e')) return decimal;
  const dot = decimal.indexOf('.');
  if (dot < 0) return value.toLocaleString('en-US');
  return `${Number(decimal.slice(0, dot)).toLocaleString('en-US')}${decimal.slice(dot)}`;
}

type ProgramMetrics = z.infer<typeof CompletionMetricsSchema> &
  z.infer<typeof ProgramDebtMetricsSchema> &
  Pick<
    ReturnType<typeof programOutcomes>,
    'earnings_availability' | 'earnings_count_availability' | 'suppressed'
  > & {
    earnings_1yr_median?: number | undefined;
    earnings_count?: number | undefined;
    ipeds_awards_year1?: number | undefined;
    ipeds_awards_year2?: number | undefined;
    suppression_note?: string | undefined;
  };

/** Render independent populations, including availability for each median and count. */
export function programMetricLines(row: ProgramMetrics): string[] {
  const metric = (value: number | undefined, availability: string, unit = '') =>
    `${value == null ? 'Not available' : `${unit}${programNumber(value)}`} (${availability})`;
  const lines = [
    `- Completion-based 1-year earnings: ${metric(row.completion_1yr_median, row.completion_1yr_availability, '$')} | Population count: ${metric(row.completion_1yr_count, row.completion_1yr_count_availability)}`,
    `- Completion-based 4-year earnings: ${metric(row.completion_4yr_median, row.completion_4yr_availability, '$')} | Population count: ${metric(row.completion_4yr_count, row.completion_4yr_count_availability)}`,
  ];
  for (const [years, benchmark] of [
    [1, row.completion_1yr_national],
    [4, row.completion_4yr_national],
  ] as const) {
    const { availability } = benchmark;
    lines.push(
      `- National CIP × credential ${years}-year benchmark: Median: ${metric(benchmark.median, availability.median, '$')} | P25: ${metric(benchmark.p25, availability.p25, '$')} | P75: ${metric(benchmark.p75, availability.p75, '$')} | Population count: ${metric(benchmark.count, availability.count)}`,
    );
  }
  lines.push(
    `- Legacy highest-credential 1-year earnings: ${metric(row.earnings_1yr_median, row.earnings_availability, '$')} | Population count: ${metric(row.earnings_count, row.earnings_count_availability)} | Suppressed: ${row.suppressed}`,
  );
  if (row.suppression_note != null)
    lines.push(`- Suppression note: ${programText(row.suppression_note)}`);
  lines.push(
    `- Median cumulative Stafford/Grad PLUS debt: ${metric(row.median_debt, row.median_debt_availability, '$')} | Borrower count: ${metric(row.median_debt_count, row.median_debt_count_availability)}`,
  );
  if (
    row.median_debt_at_institution != null ||
    row.median_debt_at_institution_availability != null ||
    row.median_debt_at_institution_count != null ||
    row.median_debt_at_institution_count_availability != null
  ) {
    lines.push(
      `- Median cumulative Stafford/Grad PLUS debt disbursed at this institution: ${metric(row.median_debt_at_institution, row.median_debt_at_institution_availability ?? 'unavailable', '$')} | Borrower count: ${metric(row.median_debt_at_institution_count, row.median_debt_at_institution_count_availability ?? 'unavailable')}`,
    );
  }
  if (row.ipeds_awards_year1 != null)
    lines.push(`- IPEDS Awards (debt cohort year 1): ${programNumber(row.ipeds_awards_year1)}`);
  if (row.ipeds_awards_year2 != null)
    lines.push(`- IPEDS Awards (debt cohort year 2): ${programNumber(row.ipeds_awards_year2)}`);
  return lines;
}

/** Render every dictionary series and its distinct aggregation scope. */
export function programProvenanceLines(
  provenance: z.infer<typeof ProgramProvenanceSchema>,
  scope: z.infer<typeof ProgramMetricScopeSchema>,
): string[] {
  const lines = [
    '',
    '### Metric scope and provenance',
    '',
    `Earnings: ${scope.earnings} | Debt: ${scope.debt} | IPEDS awards: ${scope.ipeds_awards} | Program identity: ${programText(scope.program_identity)}`,
    `National earnings benchmark scope: ${scope.national_earnings} by CIP and credential`,
    '',
    `Source: ${markdownLink('College Scorecard data dictionary', provenance.source)}`,
    '',
  ];
  for (const [label, series] of [
    ['Completion-based 1-year earnings', provenance.completion_1yr],
    ['Completion-based 4-year earnings', provenance.completion_4yr],
    ['Legacy highest-credential 1-year earnings', provenance.highest_credential_1yr],
  ] as const) {
    lines.push(
      `- **${label}:** ${programText(series.population)}. Cohorts: ${series.cohort.map(programText).join(', ')} | Measurement years: ${series.measurement_years.join(', ')} | Dollar year: ${series.dollar_year} | Median: ${programText(series.median_variable)} (${programText(series.median_cell)}) | Count: ${programText(series.count_variable)} (${programText(series.count_cell)})`,
    );
  }
  for (const [years, series] of [
    [1, provenance.completion_1yr_national],
    [4, provenance.completion_4yr_national],
  ] as const) {
    const earningsSource = (stat: typeof series.median) =>
      `${programText(stat.variable)} (${programText(stat.cell)}), dollar year: ${stat.dollar_year ?? 'not stated'}`;
    lines.push(
      `- **National CIP × credential ${years}-year benchmark:** ${programText(series.population)}. Cohorts: ${series.cohort.map(programText).join(', ')} | Measurement years: ${series.measurement_years.join(', ')} | Median: ${earningsSource(series.median)} | P25: ${earningsSource(series.p25)} | P75: ${earningsSource(series.p75)} | Count: ${programText(series.count.variable)} (${programText(series.count.cell)})`,
    );
  }
  for (const [label, debt] of [
    ['Debt', provenance.debt],
    ['Graduate debt disbursed at this institution', provenance.debt_at_institution],
  ] as const) {
    lines.push(
      `- **${label}:** ${programText(debt.population)}. Cohorts: ${debt.cohort.map(programText).join(', ')} | Variable: ${programText(debt.variable)} (${programText(debt.cell)})`,
    );
  }
  const { ipeds_awards_year1, ipeds_awards_year2 } = provenance;
  for (const [year, award] of [
    [1, ipeds_awards_year1],
    [2, ipeds_awards_year2],
  ] as const) {
    lines.push(
      `- **IPEDS awards, debt-cohort year ${year}:** ${programText(award.population)}. Academic year: ${programText(award.academic_year)} | Variable: ${programText(award.variable)} (${programText(award.cell)})`,
    );
  }
  return lines;
}
