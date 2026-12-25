/**
 * @fileoverview Tests for the getEarnings tool.
 * @module tests/tools/get-earnings.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EARNINGS_FIELDS, LATEST_EARNINGS_CONTEXT } from '@/data/earnings-context.js';
import { getEarningsTool } from '@/mcp-server/tools/definitions/get-earnings.tool.js';

const mockGetSchoolEarnings = vi.fn();
vi.mock('@/services/scorecard/scorecard-service.js', () => ({
  getScorecardService: () => ({ getSchoolEarnings: mockGetSchoolEarnings }),
}));

const makeEarningsResult = (overrides: Record<string, unknown> = {}) => ({
  metadata: { total: 1, page: 0, per_page: 1 },
  results: [
    {
      id: 236948,
      ope6_id: '003798',
      'school.name': 'University of Washington',
      'latest.earnings.6_yrs_after_entry.median': 50000,
      'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25': 35000,
      'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 70000,
      'latest.earnings.8_yrs_after_entry.median_earnings': 55000,
      'latest.earnings.10_yrs_after_entry.median': 60000,
      'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.25': 42000,
      'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 80000,
      'latest.earnings.6_yrs_after_entry.median_earnings_non_male': 45000,
      'latest.earnings.6_yrs_after_entry.median_earnings_male': 55000,
      'latest.earnings.6_yrs_after_entry.gt_threshold': 0.7967,
      'latest.earnings.8_yrs_after_entry.gt_threshold': 0.8308,
      'latest.earnings.10_yrs_after_entry.gt_threshold': 0.8505,
      'latest.earnings.1_yr_after_completion.median': 55020,
      'latest.earnings.4_yrs_after_completion.median': 73467,
      'latest.earnings.5_yrs_after_completion.median': 75826,
      'latest.earnings.7_yrs_after_completion.median': 81301,
      'latest.earnings.hsearn.threshold.state': 40219,
      'latest.earnings.hsearn.threshold.national': 35678,
      '2022.earnings.6_yrs_after_entry.median': 50000,
      '2022.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25': 35000,
      '2022.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 70000,
      '2022.earnings.8_yrs_after_entry.median_earnings': 55000,
      '2022.earnings.10_yrs_after_entry.median': 60000,
      '2022.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.25': 42000,
      '2022.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 80000,
      '2022.earnings.6_yrs_after_entry.median_earnings_non_male': 45000,
      '2022.earnings.6_yrs_after_entry.median_earnings_male': 55000,
      '2022.earnings.6_yrs_after_entry.gt_threshold': 0.7967,
      '2022.earnings.8_yrs_after_entry.gt_threshold': 0.8308,
      '2022.earnings.10_yrs_after_entry.gt_threshold': 0.8505,
      '2022.earnings.1_yr_after_completion.median': 55020,
      '2022.earnings.4_yrs_after_completion.median': 73467,
      '2022.earnings.5_yrs_after_completion.median': 75826,
      '2022.earnings.7_yrs_after_completion.median': 81301,
      ...overrides,
    },
  ],
});

const textOf = (result: Awaited<ReturnType<typeof runToolContract>>) =>
  result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');

const SCHOOL_SPECIFIC_SUFFIXES = [
  '6_yrs_after_entry.median',
  '6_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
  '6_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
  '8_yrs_after_entry.median_earnings',
  '10_yrs_after_entry.median',
  '10_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
  '10_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
  '6_yrs_after_entry.median_earnings_non_male',
  '6_yrs_after_entry.median_earnings_male',
  '6_yrs_after_entry.gt_threshold',
  '8_yrs_after_entry.gt_threshold',
  '10_yrs_after_entry.gt_threshold',
  '1_yr_after_completion.median',
  '4_yrs_after_completion.median',
  '5_yrs_after_completion.median',
  '7_yrs_after_completion.median',
] as const;

describe('getEarningsTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders independently verified 2022 provenance for latest and historical metrics', async () => {
    mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult());
    const result = await runToolContract(getEarningsTool, {
      id: 236948,
      years: [2020, 2021, 2022],
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      current_context: {
        earnings_6yr_median: {
          data_file_year: 2022,
          entry_cohorts: ['2015-16', '2016-17'],
          measurement_years: [2022, 2023],
          dollar_year: 2024,
        },
        earnings_8yr_median: { data_file_year: 2022, entry_cohorts: ['2013-14', '2014-15'] },
        earnings_10yr_median: { data_file_year: 2022, entry_cohorts: ['2011-12', '2012-13'] },
      },
      trend: [
        {
          year: 2020,
          context: { earnings_6yr_median: { data_file_year: 2020, dollar_year: 2022 } },
        },
        { year: 2021, context: { earnings_6yr_median: { data_file_year: 2021 } } },
        {
          year: 2022,
          context: { earnings_6yr_median: { data_file_year: 2022, dollar_year: 2024 } },
        },
      ],
    });
    const text = result.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n');
    expect(text).toContain(
      'Data-file year: 2022 | Entry cohorts: 2015-16, 2016-17 | Measurement years: 2022, 2023 | Dollar year: 2024',
    );
  });

  it('returns earnings for a valid school ID', async () => {
    mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult());
    const ctx = createMockContext({ errors: getEarningsTool.errors });
    const input = getEarningsTool.input.parse({ id: 236948 });
    const result = await getEarningsTool.handler(input, ctx);
    expect(result.school_id).toBe(236948);
    expect(result.school_name).toBe('University of Washington');
    expect(result.current.earnings_6yr_median).toBe(50000);
    expect(result.suppressed).toBe(false);
  });

  it('requests and renders distinct historical years in caller order', async () => {
    mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult());
    const result = await runToolContract(getEarningsTool, {
      id: 236948,
      years: [2022, 2020, 2022, 2021, 2020],
    });
    expect(mockGetSchoolEarnings.mock.calls[0]?.[1]).toEqual([2022, 2020, 2021]);
    expect(result.structuredContent).toMatchObject({
      trend: [{ year: 2022 }, { year: 2020 }, { year: 2021 }],
    });
    const text = result.content.map((block) => ('text' in block ? block.text : '')).join('\n');
    expect(text.match(/^Year: \d+/gm)).toEqual(['Year: 2022', 'Year: 2020', 'Year: 2021']);
  });

  it('marks null earnings unavailable without asserting suppression', async () => {
    mockGetSchoolEarnings.mockResolvedValue(
      makeEarningsResult({
        ...Object.fromEntries(
          SCHOOL_SPECIFIC_SUFFIXES.map((suffix) => [`latest.earnings.${suffix}`, null]),
        ),
        'latest.earnings.hsearn.threshold.state': null,
        'latest.earnings.hsearn.threshold.national': null,
      }),
    );
    const ctx = createMockContext({ errors: getEarningsTool.errors });
    const input = getEarningsTool.input.parse({ id: 236948 });
    const result = await getEarningsTool.handler(input, ctx);
    expect(result.suppressed).toBe(false);
    expect(result.suppression_note).toBeUndefined();
    expect(Object.values(result.current_availability)).toEqual(Array(18).fill('unavailable'));
  });

  it('returns trend rows when years parameter is supplied', async () => {
    const base = makeEarningsResult({
      '2011.earnings.6_yrs_after_entry.median': 45000,
      '2012.earnings.6_yrs_after_entry.median': 47000,
    });
    mockGetSchoolEarnings.mockResolvedValue(base);
    const ctx = createMockContext({ errors: getEarningsTool.errors });
    const input = getEarningsTool.input.parse({ id: 236948, years: [2011, 2012] });
    const result = await getEarningsTool.handler(input, ctx);
    expect(result.trend).toBeDefined();
    expect(result.trend!.length).toBe(2);
    expect(result.trend![0]!.year).toBe(2011);
  });

  it.each([undefined, []])('omits trend for snapshot-only years %j', async (years) => {
    mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult());
    const ctx = createMockContext({ errors: getEarningsTool.errors });
    const input = getEarningsTool.input.parse({ id: 236948, years });
    const result = await getEarningsTool.handler(input, ctx);
    expect(result.trend).toBeUndefined();
  });

  it('throws school_not_found when no results returned', async () => {
    mockGetSchoolEarnings.mockResolvedValue({
      metadata: { total: 0, page: 0, per_page: 1 },
      results: [],
    });
    const ctx = createMockContext({ errors: getEarningsTool.errors });
    const input = getEarningsTool.input.parse({ id: 999999 });
    await expect(getEarningsTool.handler(input, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'school_not_found' },
    });
  });

  it('formats output with earnings fields labeled', () => {
    const output = {
      school_id: 236948,
      school_name: 'University of Washington',
      current: {
        earnings_6yr_median: 50000,
        earnings_6yr_p25: 35000,
        earnings_6yr_p75: 70000,
        earnings_8yr_median: 55000,
        earnings_10yr_median: 60000,
        earnings_10yr_p25: 42000,
        earnings_10yr_p75: 80000,
        earnings_6yr_non_male_median: 45000,
        earnings_6yr_male_median: 55000,
        earnings_6yr_gt_hs_threshold: 0.7967,
        earnings_8yr_gt_hs_threshold: 0.8308,
        earnings_10yr_gt_hs_threshold: 0.8505,
      },
      graduates: {
        graduates_1yr_median: 55020,
        graduates_4yr_median: 73467,
        graduates_5yr_median: 75826,
        graduates_7yr_median: 81301,
      },
      high_school_benchmark: {
        hs_graduate_state_median: 40219,
        hs_graduate_national_median: 35678,
        gt_threshold_basis: 'national' as const,
        gt_threshold_note:
          'gt_threshold compares entrants against the national median wage of high-school-only workers aged 25–34, not the state figure.',
      },
      suppressed: false,
      current_availability: Object.fromEntries(
        Object.keys(EARNINGS_FIELDS).map((key) => [key, 'available' as const]),
      ),
      current_context: LATEST_EARNINGS_CONTEXT,
    };
    const blocks = getEarningsTool.format!(getEarningsTool.output.parse(output));
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('University of Washington');
    expect(text).toContain('50,000');
    expect(text).toContain('6-Year Median');
    expect(text).toContain('10-Year Median');
    expect(text).toContain(
      '6-Year Median: available | Data-file year: 2022 | Entry cohorts: 2015-16, 2016-17 | Measurement years: 2022, 2023 | Dollar year: 2024',
    );
    expect(text).toContain(
      '8-Year Median: available | Data-file year: 2022 | Entry cohorts: 2013-14, 2014-15',
    );
    expect(text).toContain('79.7% | Reported value: 0.7967');
    expect(text).toContain('$55,020');
    expect(text).toContain('$81,301');
    expect(text).toContain('$40,219');
    expect(text).toContain('$35,678');
    expect(text).toContain('Completion cohorts: 2020-21, 2021-22');
    expect(text).toContain('ACS 5-year pooled');
    expect(text).not.toContain('{"earnings_');
  });

  describe('graduate earnings and high-school-graduate benchmark (#74)', () => {
    it('separates entrants, graduates, and high-school benchmarks with scope and provenance on both surfaces', async () => {
      mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult());
      const result = await runToolContract(getEarningsTool, { id: 236948 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        metric_scope: {
          earnings: 'opeid6',
          graduate_earnings: 'opeid6',
          gt_threshold: 'opeid6',
          hs_graduate_state_median: 'state',
          hs_graduate_national_median: 'national',
        },
        current: {
          earnings_6yr_gt_hs_threshold: 0.7967,
          earnings_8yr_gt_hs_threshold: 0.8308,
          earnings_10yr_gt_hs_threshold: 0.8505,
        },
        graduates: {
          graduates_1yr_median: 55020,
          graduates_4yr_median: 73467,
          graduates_5yr_median: 75826,
          graduates_7yr_median: 81301,
        },
        high_school_benchmark: {
          hs_graduate_state_median: 40219,
          hs_graduate_national_median: 35678,
          gt_threshold_basis: 'national',
          gt_threshold_note: expect.stringMatching(/national.*25.34.*not the state/i),
        },
        current_context: {
          graduates_1yr_median: {
            data_file_year: 2022,
            completion_cohorts: ['2020-21', '2021-22'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          graduates_4yr_median: {
            data_file_year: 2022,
            completion_cohorts: ['2017-18', '2018-19'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          graduates_5yr_median: {
            data_file_year: 2022,
            completion_cohorts: ['2016-17', '2017-18'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          graduates_7yr_median: {
            data_file_year: 2022,
            completion_cohorts: ['2014-15', '2015-16'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          earnings_6yr_gt_hs_threshold: {
            data_file_year: 2022,
            entry_cohorts: ['2015-16', '2016-17'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          earnings_8yr_gt_hs_threshold: {
            data_file_year: 2022,
            entry_cohorts: ['2013-14', '2014-15'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          earnings_10yr_gt_hs_threshold: {
            data_file_year: 2022,
            entry_cohorts: ['2011-12', '2012-13'],
            measurement_years: [2022, 2023],
            dollar_year: 2024,
          },
          hs_graduate_state_median: {
            data_file_year: 2022,
            dollar_year: 2024,
            source: expect.stringContaining('ACS 5-year pooled'),
          },
          hs_graduate_national_median: {
            data_file_year: 2022,
            dollar_year: 2024,
            source: expect.stringContaining('ACS 5-year pooled'),
          },
        },
      });
      const data = result.structuredContent as {
        current_context: Record<string, Record<string, unknown>>;
      };
      expect(data.current_context.hs_graduate_state_median).not.toHaveProperty('entry_cohorts');
      expect(data.current_context.hs_graduate_state_median).not.toHaveProperty(
        'completion_cohorts',
      );
      expect(data.current_context.hs_graduate_state_median).not.toHaveProperty('measurement_years');
      expect(data.current_context.graduates_1yr_median).not.toHaveProperty('entry_cohorts');

      const text = textOf(result);
      expect(text).toContain('**Current Entrant Earnings');
      expect(text).toContain('**Graduate Earnings After Completion');
      expect(text).toContain('**High-School-Graduate Wage Benchmarks');
      expect(text).toContain('79.7% | Reported value: 0.7967');
      expect(text).toContain('83.1% | Reported value: 0.8308');
      expect(text).toContain('85.0% | Reported value: 0.8505');
      expect(text).toContain('$55,020');
      expect(text).toContain('$73,467');
      expect(text).toContain('$75,826');
      expect(text).toContain('$81,301');
      expect(text).toContain('$40,219');
      expect(text).toContain('$35,678');
      expect(text).toMatch(/national.*25.34.*not the state/i);
      expect(text).toContain('Completion cohorts: 2014-15, 2015-16');
      expect(text).toContain(
        'State High-School Graduate Median: available | Data-file year: 2022 | Source:',
      );
      expect(text).not.toMatch(/State High-School Graduate Median:.*Entry cohorts:/);
      expect(text).not.toMatch(/State High-School Graduate Median:.*Measurement years:/);
    });

    it.each(['PS', 'PrivacySuppressed'] as const)(
      'marks suppressed=true when every school-specific metric is %s even with numeric ACS benchmarks',
      async (marker) => {
        mockGetSchoolEarnings.mockResolvedValue(
          makeEarningsResult({
            ...Object.fromEntries(
              SCHOOL_SPECIFIC_SUFFIXES.map((suffix) => [`latest.earnings.${suffix}`, marker]),
            ),
            'latest.earnings.hsearn.threshold.state': 36661,
            'latest.earnings.hsearn.threshold.national': 35678,
          }),
        );
        const result = await runToolContract(getEarningsTool, { id: 108861 });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          suppressed: true,
          suppression_note: expect.stringContaining('explicitly privacy-suppressed'),
          current: {},
          graduates: {},
          high_school_benchmark: {
            hs_graduate_state_median: 36661,
            hs_graduate_national_median: 35678,
          },
          current_availability: {
            earnings_6yr_median: 'privacy_suppressed',
            graduates_4yr_median: 'privacy_suppressed',
            hs_graduate_state_median: 'available',
            hs_graduate_national_median: 'available',
          },
        });
      },
    );

    it('keeps suppressed=false when all school metrics are null or any graduate metric is numeric, and preserves zero values', async () => {
      mockGetSchoolEarnings.mockResolvedValue(
        makeEarningsResult({
          ...Object.fromEntries(
            SCHOOL_SPECIFIC_SUFFIXES.map((suffix) => [`latest.earnings.${suffix}`, 'PS']),
          ),
          'latest.earnings.4_yrs_after_completion.median': 0,
          'latest.earnings.6_yrs_after_entry.gt_threshold': 0,
          'latest.earnings.hsearn.threshold.state': 36661,
          'latest.earnings.hsearn.threshold.national': 35678,
          '2022.earnings.4_yrs_after_completion.median': 0,
          '2022.earnings.6_yrs_after_entry.gt_threshold': 0,
        }),
      );
      const result = await runToolContract(getEarningsTool, { id: 110778 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        suppressed: false,
        current: { earnings_6yr_gt_hs_threshold: 0 },
        graduates: { graduates_4yr_median: 0 },
      });
      const text = textOf(result);
      expect(text).toContain('0.0% | Reported value: 0');
      expect(text).toContain('4-Year After Completion Median: $0');
    });
  });

  describe('runtime provenance drift detection (#81)', () => {
    it('preserves current_context without drift notice when numeric latest and 2022 values match', async () => {
      mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult());
      const result = await runToolContract(getEarningsTool, { id: 236939 });
      expect(result.isError).toBeFalsy();
      const data = result.structuredContent as Record<string, unknown>;
      expect(Object.keys(data.current_context as Record<string, unknown>)).toHaveLength(18);
      expect(data.notice).toBeUndefined();
      expect(textOf(result)).not.toMatch(/provenance.*omitted|differs from/i);
    });

    it('treats null, absent, or privacy-suppressed 2022 values as non-drift (branch campus case)', async () => {
      mockGetSchoolEarnings.mockResolvedValue(
        makeEarningsResult({
          id: 118888,
          ope6_id: '002199',
          'school.name': 'Northeastern University Oakland',
          ...Object.fromEntries(
            SCHOOL_SPECIFIC_SUFFIXES.map((suffix, index) => [
              `2022.earnings.${suffix}`,
              index === 0 ? 'PS' : index === 1 ? 'PrivacySuppressed' : null,
            ]),
          ),
        }),
      );
      const result = await runToolContract(getEarningsTool, { id: 118888 });
      expect(result.isError).toBeFalsy();
      const data = result.structuredContent as Record<string, unknown>;
      expect(Object.keys(data.current_context as Record<string, unknown>)).toHaveLength(18);
      expect(data.notice).toBeUndefined();
    });

    it.each([
      ['entrant median', '2022.earnings.6_yrs_after_entry.median', 49999],
      ['graduate completion median', '2022.earnings.4_yrs_after_completion.median', 70000],
      ['gt_threshold rate', '2022.earnings.10_yrs_after_entry.gt_threshold', 0.81],
    ])(
      'omits all 2022 current_context (including ACS) and emits one drift notice when %s differs',
      async (_label, yearField, driftedValue) => {
        mockGetSchoolEarnings.mockResolvedValue(makeEarningsResult({ [yearField]: driftedValue }));
        const result = await runToolContract(getEarningsTool, { id: 236939 });
        expect(result.isError).toBeFalsy();
        const data = result.structuredContent as {
          current: Record<string, unknown>;
          graduates: Record<string, unknown>;
          high_school_benchmark: Record<string, unknown>;
          current_availability: Record<string, string>;
          current_context: Record<string, unknown>;
          notice?: string;
        };
        expect(data.current.earnings_6yr_median).toBe(50000);
        expect(data.graduates.graduates_4yr_median).toBe(73467);
        expect(data.high_school_benchmark.hs_graduate_state_median).toBe(40219);
        expect(Object.keys(data.current_availability)).toHaveLength(18);
        expect(data.current_context).toEqual({});
        expect(data.notice).toMatch(/2022/);
        expect(data.notice).toMatch(/omitted/i);

        const text = textOf(result);
        expect(text).toContain(data.notice!);
        expect(text).toContain('6-Year Median: available');
        expect(text).toContain('4-Year After Completion Median: available');
        expect(text).toContain('State High-School Graduate Median: available');
      },
    );

    it('excludes ACS hsearn.threshold fields from drift comparison', async () => {
      mockGetSchoolEarnings.mockResolvedValue(
        makeEarningsResult({
          '2022.earnings.hsearn.threshold.state': 40611,
          '2022.earnings.hsearn.threshold.national': 36082,
        }),
      );
      const result = await runToolContract(getEarningsTool, { id: 236939 });
      expect(result.isError).toBeFalsy();
      const data = result.structuredContent as Record<string, unknown>;
      expect(Object.keys(data.current_context as Record<string, unknown>)).toHaveLength(18);
      expect(data.notice).toBeUndefined();
    });

    it('rejects malformed non-metric values on 2022 comparison fields via readMetric', async () => {
      mockGetSchoolEarnings.mockResolvedValue(
        makeEarningsResult({ '2022.earnings.6_yrs_after_entry.median': 'unexpected-string' }),
      );
      const result = await runToolContract(getEarningsTool, { id: 236939 });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.ServiceUnavailable, data: { reason: 'api_error' } },
      });
    });
  });

  describe('ScorecardService.getSchoolEarnings field selection and deduplication (#74, #81)', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });

    it('requests all 18 latest metrics plus 16 2022 reference fields and deduplicates overlapping years', async () => {
      vi.stubEnv('SCORECARD_API_KEY', 'test-key');
      const fetchMock = vi.fn(async (_url: string | URL | Request) =>
        Response.json({ metadata: { total: 1, page: 0, per_page: 1 }, results: [] }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const { ScorecardService } = await vi.importActual<
        typeof import('@/services/scorecard/scorecard-service.js')
      >('@/services/scorecard/scorecard-service.js');
      const service = new ScorecardService({} as never, {} as never);
      await service.getSchoolEarnings(236939, [2022, 2020, 2022], createMockContext());
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const fields = new URL(String(fetchMock.mock.calls[0]![0])).searchParams
        .get('fields')!
        .split(',');
      expect(fields.length).toBe(new Set(fields).size);
      for (const suffix of SCHOOL_SPECIFIC_SUFFIXES) {
        expect(fields).toContain(`latest.earnings.${suffix}`);
        expect(fields).toContain(`2022.earnings.${suffix}`);
      }
      expect(fields).toContain('latest.earnings.hsearn.threshold.state');
      expect(fields).toContain('latest.earnings.hsearn.threshold.national');
      expect(fields).not.toContain('2022.earnings.hsearn.threshold.state');
      expect(fields).not.toContain('2022.earnings.hsearn.threshold.national');
      expect(fields).toContain('2020.earnings.6_yrs_after_entry.median');
      expect(fields).toContain('2020.earnings.10_yrs_after_entry.median');
    });
  });
});
