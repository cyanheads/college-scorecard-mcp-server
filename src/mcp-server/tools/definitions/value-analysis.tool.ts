/**
 * @fileoverview Value analysis workflow tool. Parallel-fetches cost, debt, repayment, and earnings
 * data for a school and computes ROI metrics the API doesn't pre-calculate.
 * @module mcp-server/tools/definitions/value-analysis.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { describeLegacyRepayment, LEGACY_REPAYMENT_CONTEXT } from '@/data/repayment-context.js';
import { formatReportedRate } from '@/mcp-server/format-helpers.js';
import {
  formatOperatingCertification,
  InstitutionContextSchema,
  InstitutionCostsSchema,
  institutionContext,
  institutionCosts,
  OperatingCertificationSchema,
  operatingCertification,
  operatingCertificationNotice,
} from '@/mcp-server/institution-context.js';
import {
  borrowerRepaymentSchema,
  formatBorrowerRepayment,
  legacyRepaymentContextSchema,
  readBorrowerRepayment,
} from '@/mcp-server/repayment.js';
import { SchoolIdSchema } from '@/services/scorecard/input-normalization.js';
import { readMetric } from '@/services/scorecard/metric-availability.js';
import { getScorecardService } from '@/services/scorecard/scorecard-service.js';

/** Select the net price bracket matching family_income */
function netPriceForIncome(
  income: number | undefined,
  brackets: {
    np0_30k: number | null | undefined;
    np30k_48k: number | null | undefined;
    np48k_75k: number | null | undefined;
    np75k_110k: number | null | undefined;
    np110k_plus: number | null | undefined;
  },
): number | undefined {
  if (income == null) return;
  if (income <= 30000) return brackets.np0_30k ?? undefined;
  if (income <= 48000) return brackets.np30k_48k ?? undefined;
  if (income <= 75000) return brackets.np48k_75k ?? undefined;
  if (income <= 110000) return brackets.np75k_110k ?? undefined;
  return brackets.np110k_plus ?? undefined;
}

export const valueAnalysisTool = tool('scorecard_value_analysis', {
  title: 'Value Analysis',
  description:
    'Analyze costs, debt, repayment progress, and earnings for one school. Returns debt-to-earnings and net-price-to-annual-earnings ratios alongside the source figures. family_income selects the applicable net-price bracket. Repayment progress is the share of borrowers paying down principal 3 years after entering repayment.',
  annotations: { readOnlyHint: true, openWorldHint: true },

  input: z.object({
    id: SchoolIdSchema,
    family_income: z
      .number()
      .optional()
      .describe(
        'Annual family income in dollars. Selects the applicable net-price bracket. Negative amounts are treated as zero.',
      ),
  }),

  output: z.object({
    ...InstitutionContextSchema.shape,
    operating: OperatingCertificationSchema,
    ...InstitutionCostsSchema.shape,
    school_id: z.number().describe('School unit ID.'),
    school_name: z.string().describe('Institution name.'),
    family_income: z
      .number()
      .optional()
      .describe('Annual family income in dollars used to select the net-price bracket.'),
    effective_net_price: z
      .number()
      .optional()
      .describe(
        'Price used in the annual-earnings ratio: available income bracket, otherwise overall net price.',
      ),
    net_price_basis: z
      .enum(['income_bracket', 'overall', 'unavailable'])
      .describe('Source of the effective price; unavailable means no estimate exists.'),
    // Cost
    list_price: z
      .number()
      .optional()
      .describe(
        'Effective tuition and fees; see tuition_basis for academic-year or program-year period.',
      ),
    net_price_overall: z
      .number()
      .optional()
      .describe('Average net price across all income levels.'),
    net_price_for_income: z
      .number()
      .optional()
      .describe(
        'Net price for the provided family income bracket. Omitted when family_income not provided.',
      ),
    applicable_income_bracket: z
      .string()
      .optional()
      .describe('Requested income bracket, retained even when its estimate is unavailable.'),
    // Debt and repayment
    median_debt: z.number().optional().describe('Median debt at graduation (completers).'),
    repayment_progress_3yr: z
      .number()
      .optional()
      .describe(
        'Share of borrowers paying down principal (declining loan balance) 3 years after entering repayment (0–1).',
      ),
    repayment_progress_3yr_context: legacyRepaymentContextSchema
      .optional()
      .describe('Publication vintage and status of the declining-balance measure.'),
    borrower_repayment: borrowerRepaymentSchema,
    graduation_rate: z.number().optional().describe('Completion rate at 150% normal time (0–1).'),
    // Earnings
    earnings_6yr_median: z.number().optional().describe('Median earnings 6 years after entry.'),
    earnings_10yr_median: z.number().optional().describe('Median earnings 10 years after entry.'),
    // Derived metrics
    debt_to_earnings_ratio: z
      .number()
      .optional()
      .describe(
        'Debt-to-earnings ratio: median_debt / earnings_6yr_median. Values >1 indicate debt exceeds annual earnings.',
      ),
    net_price_to_annual_earnings: z
      .number()
      .optional()
      .describe(
        'Net price divided by median annual earnings measured 6 years after entry. Uses the family-income net price when available, otherwise the overall net price.',
      ),
    // Data quality notes
    data_notes: z
      .array(z.string())
      .describe(
        'Flags for suppressed, missing, or potentially unreliable data fields. Empty when all data is available.',
      ),
  }),

  enrichment: {
    notice: z.string().optional().describe('Input normalization or provider data notice.'),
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
    const requestedIncome = input.family_income;
    const family_income = requestedIncome != null && requestedIncome < 0 ? 0 : requestedIncome;
    ctx.log.info('Running value analysis', { id: input.id, family_income });
    const service = getScorecardService();

    const [costResponse, earningsResponse] = await service.getValueAnalysisData(input.id, ctx);

    const costRecord = costResponse.results[0];
    if (!costRecord) {
      throw ctx.fail('school_not_found', `No school record found for ID ${input.id}.`, {
        id: input.id,
        recovery: { hint: 'Search for valid school IDs with scorecard_search_schools.' },
      });
    }

    const earningsRecord = earningsResponse.results[0] ?? costRecord;

    const schoolId = costRecord.id ?? Number(input.id);
    const schoolName = costRecord['school.name'] ?? 'Unknown';

    // Extract values
    const inStateTuition = costRecord['latest.cost.tuition.in_state'];
    const outOfStateTuition = costRecord['latest.cost.tuition.out_of_state'];
    const costs = institutionCosts(costRecord);
    const list_price = costs.effective_tuition;

    const net_price_overall = costRecord['latest.cost.avg_net_price.overall'] ?? undefined;

    // Net price by income is keyed by ownership (public vs private); the API
    // returns null for the inapplicable set, so coalesce public → private.
    const brackets = {
      np0_30k:
        costRecord['latest.cost.net_price.public.by_income_level.0-30000'] ??
        costRecord['latest.cost.net_price.private.by_income_level.0-30000'],
      np30k_48k:
        costRecord['latest.cost.net_price.public.by_income_level.30001-48000'] ??
        costRecord['latest.cost.net_price.private.by_income_level.30001-48000'],
      np48k_75k:
        costRecord['latest.cost.net_price.public.by_income_level.48001-75000'] ??
        costRecord['latest.cost.net_price.private.by_income_level.48001-75000'],
      np75k_110k:
        costRecord['latest.cost.net_price.public.by_income_level.75001-110000'] ??
        costRecord['latest.cost.net_price.private.by_income_level.75001-110000'],
      np110k_plus:
        costRecord['latest.cost.net_price.public.by_income_level.110001-plus'] ??
        costRecord['latest.cost.net_price.private.by_income_level.110001-plus'],
    };

    const net_price_for_income = netPriceForIncome(family_income, brackets);

    const applicable_income_bracket =
      family_income != null
        ? family_income <= 30000
          ? '$0–$30,000'
          : family_income <= 48000
            ? '$30,001–$48,000'
            : family_income <= 75000
              ? '$48,001–$75,000'
              : family_income <= 110000
                ? '$75,001–$110,000'
                : '$110,001+'
        : undefined;

    const median_debt = costRecord['latest.aid.median_debt.completers.overall'] ?? undefined;
    const repayment_progress_3yr =
      costRecord['latest.repayment.repayment_cohort.3_year_declining_balance'] ?? undefined;
    const { series: borrower_repayment, notices } = readBorrowerRepayment(costRecord);
    if (requestedIncome !== family_income) {
      notices.unshift(
        `Requested family income of ${requestedIncome} dollars was treated as 0 dollars.`,
      );
    }
    if (notices.length) ctx.enrich.notice(notices.join(' '));
    const graduation_rate = costRecord['latest.completion.rate_suppressed.overall'] ?? undefined;

    const earnings6 = readMetric(earningsRecord['latest.earnings.6_yrs_after_entry.median']);
    const earnings10 = readMetric(earningsRecord['latest.earnings.10_yrs_after_entry.median']);
    const earnings_6yr_median = earnings6.value;
    const earnings_10yr_median = earnings10.value;

    // Compute derived metrics
    const debt_to_earnings_ratio =
      median_debt != null && earnings_6yr_median != null && earnings_6yr_median > 0
        ? Math.round((median_debt / earnings_6yr_median) * 100) / 100
        : undefined;

    const effectiveNetPrice = net_price_for_income ?? net_price_overall;
    const net_price_basis: 'income_bracket' | 'overall' | 'unavailable' =
      net_price_for_income != null
        ? 'income_bracket'
        : net_price_overall != null
          ? 'overall'
          : 'unavailable';
    const net_price_to_annual_earnings =
      effectiveNetPrice != null && earnings_6yr_median != null && earnings_6yr_median > 0
        ? Math.round((effectiveNetPrice / earnings_6yr_median) * 100) / 100
        : undefined;

    // Collect data quality notes
    const data_notes: string[] = [];
    const certification = operatingCertification(costRecord);
    const certificationNotice = operatingCertificationNotice([{ id: schoolId, ...certification }]);
    if (certificationNotice) data_notes.push(certificationNotice);
    if (family_income != null && net_price_for_income == null)
      data_notes.push(
        `Net price for requested bracket ${applicable_income_bracket} is unavailable; ${net_price_overall != null ? 'using overall net price' : 'overall net price is also unavailable'}.`,
      );
    if (list_price == null) data_notes.push('Tuition/fees unavailable; cause not supplied.');
    if (net_price_overall == null) data_notes.push('Net price unavailable; cause not supplied.');
    if (median_debt == null) data_notes.push('Median debt unavailable; cause not supplied.');
    if (earnings_6yr_median == null)
      data_notes.push(
        `6-year earnings ${earnings6.availability === 'privacy_suppressed' ? 'explicitly privacy-suppressed by the provider' : 'unavailable; cause not supplied'}.`,
      );
    if (earnings_10yr_median == null)
      data_notes.push(
        `10-year earnings ${earnings10.availability === 'privacy_suppressed' ? 'explicitly privacy-suppressed by the provider' : 'unavailable; cause not supplied'}.`,
      );
    if (graduation_rate == null) data_notes.push('Completion rate not reported.');
    if (repayment_progress_3yr == null)
      data_notes.push('3-year repayment progress (declining balance) not reported.');
    if (inStateTuition == null && outOfStateTuition != null) {
      data_notes.push('No in-state tuition — using out-of-state tuition as list price.');
    }
    data_notes.push(
      'Campus prices are combined with OPEID6-pooled earnings, debt, and repayment outcomes; these outcomes are not campus-specific.',
    );

    return {
      ...institutionContext(costRecord),
      ...certification,
      ...costs,
      school_id: schoolId,
      school_name: schoolName,
      ...(family_income != null && { family_income }),
      ...(effectiveNetPrice != null && { effective_net_price: effectiveNetPrice }),
      net_price_basis,
      ...(list_price != null && { list_price }),
      ...(net_price_overall != null && { net_price_overall }),
      ...(net_price_for_income != null && { net_price_for_income }),
      ...(applicable_income_bracket && { applicable_income_bracket }),
      ...(median_debt != null && { median_debt }),
      ...(repayment_progress_3yr != null && {
        repayment_progress_3yr,
        repayment_progress_3yr_context: LEGACY_REPAYMENT_CONTEXT[3],
      }),
      borrower_repayment,
      ...(graduation_rate != null && { graduation_rate }),
      ...(earnings_6yr_median != null && { earnings_6yr_median }),
      ...(earnings_10yr_median != null && { earnings_10yr_median }),
      ...(debt_to_earnings_ratio != null && { debt_to_earnings_ratio }),
      ...(net_price_to_annual_earnings != null && { net_price_to_annual_earnings }),
      data_notes,
    };
  },

  format: (result) => {
    const lines = [
      `## Value Analysis\n${escapeMarkdownInline(result.school_name)} (ID: ${result.school_id})`,
    ];
    if (result.operating != null) lines.push(formatOperatingCertification(result.operating));
    if (result.ope6_id != null) lines.push(`OPEID6: ${escapeMarkdownInline(result.ope6_id)}`);
    if (result.metric_scope) lines.push(`Metric scope: ${JSON.stringify(result.metric_scope)}`);
    if (result.effective_tuition != null)
      lines.push(
        `Effective tuition: $${result.effective_tuition.toLocaleString()} (basis: ${result.tuition_basis})`,
      );
    if (result.tuition_program_year != null)
      lines.push(`Program-year tuition: $${result.tuition_program_year.toLocaleString()}`);
    if (result.cost_of_attendance != null)
      lines.push(
        `Cost of attendance: $${result.cost_of_attendance.toLocaleString()} (basis: ${result.attendance_basis})`,
      );
    if (result.attendance_program_year != null)
      lines.push(`Program-year attendance: $${result.attendance_program_year.toLocaleString()}`);

    lines.push('\n**Cost**');
    if (result.family_income != null)
      lines.push(
        `Family income: $${result.family_income.toLocaleString()} | Reported value: ${result.family_income}`,
      );
    if (result.applicable_income_bracket != null)
      lines.push(`Requested income bracket: ${result.applicable_income_bracket}`);
    lines.push(
      `Effective Net Price: ${result.effective_net_price != null ? `$${result.effective_net_price.toLocaleString()}` : 'Not available'} (basis: ${result.net_price_basis})`,
    );
    if (result.list_price != null)
      lines.push(`List Price (tuition + fees): $${result.list_price.toLocaleString()}`);
    if (result.net_price_overall != null)
      lines.push(`Avg Net Price (overall): $${result.net_price_overall.toLocaleString()}`);
    if (result.net_price_for_income != null) {
      lines.push(
        `Net Price (${result.applicable_income_bracket ?? 'income bracket'}): $${result.net_price_for_income.toLocaleString()}`,
      );
    }

    lines.push('\n**Debt & Repayment**');
    if (result.median_debt != null)
      lines.push(`Median Debt at Graduation: $${result.median_debt.toLocaleString()}`);
    if (result.repayment_progress_3yr != null)
      lines.push(
        `3-Year Repayment Progress (declining balance): ${formatReportedRate(result.repayment_progress_3yr)}`,
      );
    if (result.repayment_progress_3yr_context)
      lines.push(
        `3-year repayment provenance: ${describeLegacyRepayment(result.repayment_progress_3yr_context)}.`,
      );
    lines.push(...formatBorrowerRepayment(result.borrower_repayment));
    if (result.graduation_rate != null)
      lines.push(`Completion Rate (150%): ${formatReportedRate(result.graduation_rate)}`);

    lines.push('\n**Earnings**');
    if (result.earnings_6yr_median != null)
      lines.push(`Median Earnings (6yr): $${result.earnings_6yr_median.toLocaleString()}`);
    if (result.earnings_10yr_median != null)
      lines.push(`Median Earnings (10yr): $${result.earnings_10yr_median.toLocaleString()}`);

    lines.push('\n**Derived ROI Metrics**');
    if (result.debt_to_earnings_ratio != null) {
      const dter = result.debt_to_earnings_ratio;
      lines.push(`Debt-to-Earnings Ratio: ${dter.toFixed(2)}x`);
    }
    if (result.net_price_to_annual_earnings != null) {
      lines.push(`Net Price / Annual Earnings: ${result.net_price_to_annual_earnings.toFixed(2)}x`);
    }

    if (result.data_notes.length > 0) {
      lines.push('\n**Data Notes**');
      for (const note of result.data_notes) lines.push(`- ${note}`);
    }

    return [{ type: 'text', text: lines.join('\n') }];
  },
});
