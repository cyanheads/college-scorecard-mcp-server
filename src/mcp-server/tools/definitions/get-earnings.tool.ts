/**
 * @fileoverview Earnings tool. Returns institution-level entrant outcomes, graduate completion
 * medians, and state/national high-school-graduate wage benchmarks with runtime provenance checks.
 * @module mcp-server/tools/definitions/get-earnings.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import {
  EARNINGS_FIELDS,
  type EarningsMetric,
  ENTRANT_EARNINGS_FIELDS,
  GRADUATE_EARNINGS_FIELDS,
  HIGH_SCHOOL_BENCHMARK_FIELDS,
  historicalEarningsContext,
  LATEST_EARNINGS_CONTEXT,
  SCHOOL_EARNINGS_FIELDS,
  type SchoolEarningsMetric,
} from '@/data/earnings-context.js';
import { formatReportedRate } from '@/mcp-server/format-helpers.js';
import { InstitutionContextSchema, institutionContext } from '@/mcp-server/institution-context.js';
import { SchoolIdSchema } from '@/services/scorecard/input-normalization.js';
import { MetricAvailabilitySchema, readMetric } from '@/services/scorecard/metric-availability.js';
import { getScorecardService } from '@/services/scorecard/scorecard-service.js';

const GT_THRESHOLD_NOTE =
  'gt_threshold compares entrants against the national median wage of high-school-only workers aged 25–34, not the state figure.';

const ContextMapSchema = z.record(
  z.string(),
  z
    .object({
      data_file_year: z
        .number()
        .int()
        .describe('Start year of the API data file; not a cohort entry or completion year.'),
      entry_cohorts: z
        .array(z.string())
        .optional()
        .describe('Verified academic-year entry cohorts.'),
      completion_cohorts: z
        .array(z.string())
        .optional()
        .describe('Verified academic-year completion cohorts.'),
      measurement_years: z
        .array(z.number().int())
        .optional()
        .describe('Verified calendar years when earnings were measured.'),
      dollar_year: z
        .number()
        .int()
        .optional()
        .describe('Verified inflation dollar basis; returned values are not re-inflated.'),
      source: z
        .string()
        .optional()
        .describe('Verified non-cohort benchmark data source (for example, ACS 5-year pooled).'),
    })
    .describe('Official provenance for one metric.'),
);
const AvailabilityMapSchema = z.record(
  z.string(),
  MetricAvailabilitySchema.describe('Provider availability for one supported metric.'),
);

const EarningsMetricScopeSchema = z
  .object({
    ...InstitutionContextSchema.shape.metric_scope.unwrap().shape,
    graduate_earnings: z
      .literal('opeid6')
      .describe('Graduate completion medians are OPEID6-pooled.'),
    gt_threshold: z
      .literal('opeid6')
      .describe('Entrant shares above the national high-school benchmark are OPEID6-pooled.'),
    hs_graduate_state_median: z
      .literal('state')
      .describe(
        'State high-school-graduate median wage is state-level (varies by campus state within one OPEID6).',
      ),
    hs_graduate_national_median: z
      .literal('national')
      .describe('National high-school-graduate median wage is national.'),
  })
  .optional()
  .describe(
    'Entrant earnings, graduate earnings, and gt_threshold shares are OPEID6-pooled; state and national high-school medians are state-level and national ACS benchmarks.',
  );

export const getEarningsTool = tool('scorecard_get_earnings', {
  title: 'Get School Earnings',
  description:
    'Institution-level earnings separated into three sections: (1) federally aided undergraduate entrants working and not enrolled regardless of completion (6/8/10-year medians, 6/10-year percentiles, non-male/male 6-year medians, and 6/8/10-year shares above the national high-school-graduate median wage), (2) graduate medians at 1/4/5/7 years after completion, and (3) state and national high-school-graduate median wages (ACS 5-year pooled, aged 25–34). Entrant and graduate metrics pool by OPEID6; state/national high-school medians are state-level and national benchmarks. gt_threshold always compares against the national benchmark, not the state figure. For field-of-study program earnings use scorecard_get_programs. years selects API data-file start years (1996–2025). Per-metric availability and verified provenance accompany values; when latest values differ from the embedded data-file reference, stale provenance for that file year is omitted with a notice rather than inferred. No re-inflation is performed.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },

  input: z.object({
    id: SchoolIdSchema,
    years: z
      .array(
        z
          .number()
          .int()
          .min(1996)
          .max(2025)
          .describe('Published API data-file start year (1996–2025).'),
      )
      .optional()
      .describe(
        'Optional API data-file start years from 1996–2025 (e.g. [2003, 2011, 2020]); valid files may lack observations. Repeated years are reported once, in order of first occurrence. Omit or pass [] for snapshot only.',
      ),
  }),

  output: z.object({
    ope6_id: InstitutionContextSchema.shape.ope6_id,
    metric_scope: EarningsMetricScopeSchema,
    school_id: z.number().describe('School unit ID.'),
    school_name: z.string().describe('Institution name.'),
    current_availability: AvailabilityMapSchema.describe(
      'Availability keyed by every supported current earnings and benchmark metric.',
    ),
    current_context: ContextMapSchema.describe(
      'Verified latest provenance keyed by metric; entries for a data-file year are omitted when latest values differ from that published file.',
    ),
    current: z
      .object({
        earnings_6yr_median: z.number().optional().describe('Median earnings 6 years after entry.'),
        earnings_6yr_p25: z
          .number()
          .optional()
          .describe('25th percentile earnings 6 years after entry.'),
        earnings_6yr_p75: z
          .number()
          .optional()
          .describe('75th percentile earnings 6 years after entry.'),
        earnings_8yr_median: z.number().optional().describe('Median earnings 8 years after entry.'),
        earnings_10yr_median: z
          .number()
          .optional()
          .describe('Median earnings 10 years after entry.'),
        earnings_10yr_p25: z
          .number()
          .optional()
          .describe('25th percentile earnings 10 years after entry.'),
        earnings_10yr_p75: z
          .number()
          .optional()
          .describe('75th percentile earnings 10 years after entry.'),
        earnings_6yr_non_male_median: z
          .number()
          .optional()
          .describe('Median earnings 6 years after entry for non-male students.'),
        earnings_6yr_male_median: z
          .number()
          .optional()
          .describe('Median earnings 6 years after entry for male students.'),
        earnings_6yr_gt_hs_threshold: z
          .number()
          .optional()
          .describe(
            'Share (0–1) of entrants earning above the national high-school-graduate median wage (aged 25–34) 6 years after entry; OPEID6-pooled, not compared against the state benchmark.',
          ),
        earnings_8yr_gt_hs_threshold: z
          .number()
          .optional()
          .describe(
            'Share (0–1) of entrants earning above the national high-school-graduate median wage (aged 25–34) 8 years after entry; OPEID6-pooled, not compared against the state benchmark.',
          ),
        earnings_10yr_gt_hs_threshold: z
          .number()
          .optional()
          .describe(
            'Share (0–1) of entrants earning above the national high-school-graduate median wage (aged 25–34) 10 years after entry; OPEID6-pooled, not compared against the state benchmark.',
          ),
      })
      .describe(
        'Most recent available entrant earnings snapshot (federally aided undergraduate entrants working and not enrolled, regardless of completion; OPEID6-pooled).',
      ),
    graduates: z
      .object({
        graduates_1yr_median: z
          .number()
          .optional()
          .describe(
            'Median earnings of graduates working and not enrolled 1 year after completion (dollars, OPEID6-pooled).',
          ),
        graduates_4yr_median: z
          .number()
          .optional()
          .describe(
            'Median earnings of graduates working and not enrolled 4 years after completion (dollars, OPEID6-pooled).',
          ),
        graduates_5yr_median: z
          .number()
          .optional()
          .describe(
            'Median earnings of graduates working and not enrolled 5 years after completion (dollars, OPEID6-pooled).',
          ),
        graduates_7yr_median: z
          .number()
          .optional()
          .describe(
            'Median earnings of graduates working and not enrolled 7 years after completion (dollars, OPEID6-pooled).',
          ),
      })
      .describe(
        'Most recent available graduate median earnings after completion (working and not enrolled; OPEID6-pooled).',
      ),
    high_school_benchmark: z
      .object({
        hs_graduate_state_median: z
          .number()
          .optional()
          .describe(
            'Median earnings of high-school graduates aged 25–34 in the institution state (dollars, state-level ACS benchmark, not OPEID6-pooled).',
          ),
        hs_graduate_national_median: z
          .number()
          .optional()
          .describe(
            'Median earnings of high-school graduates aged 25–34 in the United States (dollars, national ACS benchmark, not OPEID6-pooled).',
          ),
        gt_threshold_basis: z
          .literal('national')
          .describe(
            'Benchmark used by entrant gt_threshold shares (always national high-school-graduate median wage, aged 25–34).',
          ),
        gt_threshold_note: z
          .string()
          .describe(
            'Explains that gt_threshold compares entrants against the national high-school-graduate benchmark, not the state figure.',
          ),
      })
      .describe(
        'ACS 5-year pooled high-school-graduate wage benchmarks (state-level and national, not OPEID6-pooled).',
      ),
    trend: z
      .array(
        z
          .object({
            year: z.number().describe('API data-file start year.'),
            availability: AvailabilityMapSchema.describe(
              'Availability of the supported historical medians.',
            ),
            context: ContextMapSchema.describe(
              'Verified per-metric provenance; unknown metadata omitted.',
            ),
            earnings_6yr_median: z
              .number()
              .optional()
              .describe('Median earnings 6 years after entry reported in this data file.'),
            earnings_10yr_median: z
              .number()
              .optional()
              .describe('Median earnings 10 years after entry reported in this data file.'),
          })
          .describe('Earnings observations for one API data file.'),
      )
      .optional()
      .describe(
        'Historical rows by API data-file start year. Present only when nonempty years were supplied.',
      ),
    suppressed: z
      .boolean()
      .describe(
        'True only when every school-specific current earnings metric (excluding state/national ACS benchmarks) has an explicit privacy marker.',
      ),
    suppression_note: z.string().optional().describe('Explains suppression when suppressed=true.'),
  }),

  enrichment: {
    notice: z
      .string()
      .optional()
      .describe(
        'Provenance drift notice emitted when provider latest values differ from the embedded data-file reference.',
      ),
  },

  errors: [
    {
      reason: 'api_conflict',
      code: JsonRpcErrorCode.Conflict,
      when: 'The provider reported a request conflict.',
      recovery: 'Correct conflicting selectors in the request before retrying.',
      thrownBy: 'service',
    },
    {
      reason: 'api_invalid_params',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'Provider rejected a query parameter.',
      recovery:
        'Check field names with scorecard_list_fields or program codes with scorecard_lookup_cip before retrying.',
      thrownBy: 'service',
    },
    {
      reason: 'api_validation',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A meaningful selector or provider value is invalid.',
      recovery: 'Check selectors and required IDs before retrying the request.',
      thrownBy: 'service',
    },
    {
      reason: 'api_unauthorized',
      code: JsonRpcErrorCode.Unauthorized,
      when: 'The provider rejected the API credentials.',
      recovery: 'Verify SCORECARD_API_KEY is valid and retry with valid credentials.',
      thrownBy: 'service',
    },
    {
      reason: 'api_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The provider denied access.',
      recovery: 'Check SCORECARD_API_KEY permissions and provider access before retrying.',
      thrownBy: 'service',
    },
    {
      reason: 'api_rate_limited',
      code: JsonRpcErrorCode.RateLimited,
      when: 'The provider throttled the request.',
      recovery: 'Wait for the provider retry window before making another request.',
      thrownBy: 'service',
    },
    {
      reason: 'api_timeout',
      code: JsonRpcErrorCode.Timeout,
      when: 'The provider exchange exceeded its deadline.',
      recovery: 'Retry after a brief delay or narrow the requested data.',
      thrownBy: 'service',
    },
    {
      reason: 'api_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The provider endpoint returned HTTP 404.',
      recovery: 'Check provider availability and retry the request after a brief delay.',
      thrownBy: 'service',
    },
    {
      reason: 'api_invalid_request',
      code: JsonRpcErrorCode.InvalidRequest,
      when: 'The provider returned an unexpected redirect.',
      recovery: 'Check provider availability before retrying this request with the same selectors.',
      thrownBy: 'service',
    },
    {
      reason: 'api_internal',
      code: JsonRpcErrorCode.InternalError,
      when: 'The provider returned an unclassified HTTP response.',
      recovery: 'Retry after a brief delay and report persistent provider failures.',
      thrownBy: 'service',
    },
    {
      reason: 'school_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No school record found for the requested ID.',
      recovery: 'Verify the school ID using scorecard_search_schools and retry.',
    },
    {
      reason: 'api_error',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The College Scorecard API returned an error.',
      recovery: 'Retry after a brief delay and report persistent provider failures.',
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    const years = [...new Set(input.years)];
    ctx.log.info('Fetching school earnings', { id: input.id, years });
    const service = getScorecardService();

    const response = await service.getSchoolEarnings(input.id, years, ctx);

    const r = response.results[0];
    if (!r) {
      throw ctx.fail('school_not_found', `No school record found for ID ${input.id}.`, {
        id: input.id,
        recovery: { hint: 'Search for valid school IDs with scorecard_search_schools.' },
      });
    }

    const parsedMetrics = new Map<EarningsMetric, ReturnType<typeof readMetric>>(
      (Object.entries(EARNINGS_FIELDS) as [EarningsMetric, string][]).map(([key, suffix]) => [
        key,
        readMetric(r[`latest.earnings.${suffix}`]),
      ]),
    );

    const pickNumeric = <K extends EarningsMetric>(fields: Record<K, string>) =>
      Object.fromEntries(
        (Object.keys(fields) as K[]).flatMap((key) => {
          const value = parsedMetrics.get(key)?.value;
          return value != null ? [[key, value]] : [];
        }),
      ) as Partial<Record<K, number>>;

    const current = pickNumeric(ENTRANT_EARNINGS_FIELDS);
    const graduates = pickNumeric(GRADUATE_EARNINGS_FIELDS);
    const benchmarkValues = pickNumeric(HIGH_SCHOOL_BENCHMARK_FIELDS);
    const high_school_benchmark = {
      ...benchmarkValues,
      gt_threshold_basis: 'national' as const,
      gt_threshold_note: GT_THRESHOLD_NOTE,
    };

    const current_availability = Object.fromEntries(
      [...parsedMetrics.entries()].map(([key, metric]) => [key, metric.availability]),
    );

    // Aggregate suppression evaluates school-specific metrics only (excluding always-numeric ACS benchmarks).
    const suppressed = (Object.keys(SCHOOL_EARNINGS_FIELDS) as SchoolEarningsMetric[]).every(
      (key) => parsedMetrics.get(key)?.availability === 'privacy_suppressed',
    );
    const suppression_note = suppressed
      ? 'Every school-specific current earnings metric is explicitly privacy-suppressed by the provider; the particular cause is not supplied.'
      : undefined;

    // Runtime provenance drift check: compare finite numbers only across all non-ACS current metrics.
    const driftedYears = new Set<number>();
    for (const [key, suffix] of Object.entries(SCHOOL_EARNINGS_FIELDS) as [
      SchoolEarningsMetric,
      string,
    ][]) {
      const fileYear = LATEST_EARNINGS_CONTEXT[key].data_file_year;
      const latestMetric = parsedMetrics.get(key);
      const referenceMetric = readMetric(r[`${fileYear}.earnings.${suffix}`]);
      if (
        latestMetric?.value != null &&
        referenceMetric.value != null &&
        latestMetric.value !== referenceMetric.value
      ) {
        driftedYears.add(fileYear);
      }
    }

    const current_context =
      driftedYears.size === 0
        ? LATEST_EARNINGS_CONTEXT
        : Object.fromEntries(
            Object.entries(LATEST_EARNINGS_CONTEXT).filter(
              ([, context]) => !driftedYears.has(context.data_file_year),
            ),
          );

    if (driftedYears.size > 0) {
      const sortedYears = [...driftedYears].sort((a, b) => a - b);
      ctx.enrich.notice(
        `Provider latest earnings differ from the server's ${sortedYears.join(', ')} data-file reference; latest provenance for data-file year ${sortedYears.join(', ')} is omitted rather than inferred.`,
      );
    }

    // Build trend rows for requested years
    const trend =
      years.length > 0
        ? years.map((year) => {
            const six = readMetric(r[`${year}.earnings.6_yrs_after_entry.median`]);
            const ten = readMetric(r[`${year}.earnings.10_yrs_after_entry.median`]);
            return {
              year,
              ...(six.value != null && { earnings_6yr_median: six.value }),
              ...(ten.value != null && { earnings_10yr_median: ten.value }),
              availability: {
                earnings_6yr_median: six.availability,
                earnings_10yr_median: ten.availability,
              },
              context: historicalEarningsContext(year),
            };
          })
        : undefined;

    const baseContext = institutionContext(r);

    return {
      ...baseContext,
      metric_scope: {
        ...baseContext.metric_scope,
        graduate_earnings: 'opeid6' as const,
        gt_threshold: 'opeid6' as const,
        hs_graduate_state_median: 'state' as const,
        hs_graduate_national_median: 'national' as const,
      },
      school_id: r.id ?? Number(input.id),
      school_name: r['school.name'] ?? 'Unknown',
      current,
      graduates,
      high_school_benchmark,
      current_availability,
      current_context,
      ...(trend && { trend }),
      suppressed,
      ...(suppression_note && { suppression_note }),
    };
  },

  format: (result) => {
    const fmt = (n: number | undefined) => (n != null ? `$${n.toLocaleString()}` : 'Not available');
    const lines = [
      `## Earnings\n${escapeMarkdownInline(result.school_name)} (ID: ${result.school_id})`,
    ];
    if (result.ope6_id != null) lines.push(`OPEID6: ${escapeMarkdownInline(result.ope6_id)}`);
    if (result.metric_scope) {
      lines.push(`Metric scope: ${JSON.stringify(result.metric_scope)}`);
      lines.push(
        'Scope note: Entrant earnings, graduate completion medians, and gt_threshold shares are OPEID6-pooled; state and national high-school medians are state-level and national ACS benchmarks.',
      );
    }
    if (result.suppressed) {
      lines.push(`> **Suppressed:** ${result.suppression_note ?? 'Earnings data not available.'}`);
    }

    const c = result.current;
    lines.push('\n**Current Entrant Earnings (OPEID6-pooled)**');
    lines.push(`6-Year Median: ${fmt(c.earnings_6yr_median)}`);
    lines.push(`6-Year P25/P75: ${fmt(c.earnings_6yr_p25)} / ${fmt(c.earnings_6yr_p75)}`);
    lines.push(`8-Year Median: ${fmt(c.earnings_8yr_median)}`);
    lines.push(`10-Year Median: ${fmt(c.earnings_10yr_median)}`);
    lines.push(`10-Year P25/P75: ${fmt(c.earnings_10yr_p25)} / ${fmt(c.earnings_10yr_p75)}`);
    lines.push(`6-Year Non-Male Median: ${fmt(c.earnings_6yr_non_male_median)}`);
    lines.push(`6-Year Male Median: ${fmt(c.earnings_6yr_male_median)}`);
    lines.push(
      `6-Year Share Above National HS Benchmark: ${formatReportedRate(c.earnings_6yr_gt_hs_threshold)}`,
    );
    lines.push(
      `8-Year Share Above National HS Benchmark: ${formatReportedRate(c.earnings_8yr_gt_hs_threshold)}`,
    );
    lines.push(
      `10-Year Share Above National HS Benchmark: ${formatReportedRate(c.earnings_10yr_gt_hs_threshold)}`,
    );

    const g = result.graduates;
    lines.push('\n**Graduate Earnings After Completion (OPEID6-pooled)**');
    lines.push(`1-Year After Completion Median: ${fmt(g.graduates_1yr_median)}`);
    lines.push(`4-Year After Completion Median: ${fmt(g.graduates_4yr_median)}`);
    lines.push(`5-Year After Completion Median: ${fmt(g.graduates_5yr_median)}`);
    lines.push(`7-Year After Completion Median: ${fmt(g.graduates_7yr_median)}`);

    const hs = result.high_school_benchmark;
    lines.push(
      '\n**High-School-Graduate Wage Benchmarks (ACS 5-Year Pooled; State & National, Not OPEID6-pooled)**',
    );
    lines.push(
      `State High-School Graduate Median (state-level): ${fmt(hs.hs_graduate_state_median)}`,
    );
    lines.push(
      `National High-School Graduate Median (national): ${fmt(hs.hs_graduate_national_median)}`,
    );
    lines.push(`gt_threshold Benchmark Basis: ${hs.gt_threshold_basis} — ${hs.gt_threshold_note}`);

    const labels: Record<string, string> = {
      earnings_6yr_median: '6-Year Median',
      earnings_6yr_p25: '6-Year P25',
      earnings_6yr_p75: '6-Year P75',
      earnings_8yr_median: '8-Year Median',
      earnings_10yr_median: '10-Year Median',
      earnings_10yr_p25: '10-Year P25',
      earnings_10yr_p75: '10-Year P75',
      earnings_6yr_non_male_median: '6-Year Non-Male Median',
      earnings_6yr_male_median: '6-Year Male Median',
      earnings_6yr_gt_hs_threshold: '6-Year Share Above National HS Benchmark',
      earnings_8yr_gt_hs_threshold: '8-Year Share Above National HS Benchmark',
      earnings_10yr_gt_hs_threshold: '10-Year Share Above National HS Benchmark',
      graduates_1yr_median: '1-Year After Completion Median',
      graduates_4yr_median: '4-Year After Completion Median',
      graduates_5yr_median: '5-Year After Completion Median',
      graduates_7yr_median: '7-Year After Completion Median',
      hs_graduate_state_median: 'State High-School Graduate Median',
      hs_graduate_national_median: 'National High-School Graduate Median',
    };
    const contextLine = (
      key: string,
      availability: string,
      context: z.infer<typeof ContextMapSchema>[string] | undefined,
    ) => {
      const label = labels[key] ?? key;
      if (!context) {
        return `${label}: ${availability} | Provenance: omitted (provider data differs from embedded reference)`;
      }
      const parts = [`${label}: ${availability}`, `Data-file year: ${context.data_file_year}`];
      if (context.source != null) {
        parts.push(`Source: ${context.source}`);
      }
      if (context.entry_cohorts != null) {
        parts.push(`Entry cohorts: ${context.entry_cohorts.join(', ')}`);
      }
      if (context.completion_cohorts != null) {
        parts.push(`Completion cohorts: ${context.completion_cohorts.join(', ')}`);
      }
      if (
        context.source == null &&
        context.entry_cohorts == null &&
        context.completion_cohorts == null
      ) {
        parts.push('Entry cohorts: Unknown');
      }
      if (context.measurement_years != null) {
        parts.push(`Measurement years: ${context.measurement_years.join(', ')}`);
      } else if (context.source == null) {
        parts.push('Measurement years: Unknown');
      }
      parts.push(`Dollar year: ${context.dollar_year ?? 'Unknown'}`);
      return parts.join(' | ');
    };

    const pushContextLines = (
      availabilityMap: Record<string, string>,
      contextMap: z.infer<typeof ContextMapSchema>,
    ) => {
      for (const [key, availability] of Object.entries(availabilityMap)) {
        lines.push(contextLine(key, availability, contextMap[key]));
      }
      for (const [key, context] of Object.entries(contextMap)) {
        if (!Object.hasOwn(availabilityMap, key)) {
          lines.push(contextLine(key, 'unknown', context));
        }
      }
    };

    lines.push('\n**Current Availability and Provenance**');
    pushContextLines(result.current_availability, result.current_context);

    if (result.trend && result.trend.length > 0) {
      lines.push('\n**Historical Trend (by Data-file Start Year)**');
      for (const row of result.trend) {
        const parts = [`Year: ${row.year}`];
        if (row.earnings_6yr_median != null)
          parts.push(`6yr: $${row.earnings_6yr_median.toLocaleString()}`);
        if (row.earnings_10yr_median != null)
          parts.push(`10yr: $${row.earnings_10yr_median.toLocaleString()}`);
        lines.push(parts.join(' | '));
        pushContextLines(row.availability, row.context);
      }
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
