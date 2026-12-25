/**
 * @fileoverview Tests for the compareSchools tool.
 * @module tests/tools/compare-schools.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compareSchoolsTool } from '@/mcp-server/tools/definitions/compare-schools.tool.js';

const mockGetComparisonData = vi.fn();
vi.mock('@/services/scorecard/scorecard-service.js', () => ({
  getScorecardService: () => ({ getComparisonData: mockGetComparisonData }),
}));

const makeComparisonResult = (records: Record<string, unknown>[] = []) => ({
  results: records,
});

/**
 * Mirrors the live College Scorecard shape for a public school (ownership=1):
 * net price by income under `net_price.public.by_income_level.*`, and
 * `repayment_cohort.3_year_declining_balance` as a 0–1 decimal.
 */
const makeRecord = (id: number, name: string, overrides: Record<string, unknown> = {}) => ({
  id,
  'school.name': name,
  'latest.cost.tuition.in_state': 11839,
  'latest.cost.tuition.out_of_state': 38614,
  'latest.cost.avg_net_price.overall': 15000,
  'latest.cost.net_price.public.by_income_level.0-30000': 6384,
  'latest.cost.net_price.public.by_income_level.30001-48000': 7039,
  'latest.cost.net_price.public.by_income_level.48001-75000': 8110,
  'latest.cost.net_price.public.by_income_level.75001-110000': 14328,
  'latest.cost.net_price.public.by_income_level.110001-plus': 30019,
  'latest.aid.median_debt.completers.overall': 17000,
  'latest.admissions.admission_rate.overall': 0.52,
  'latest.admissions.sat_scores.average.overall': 1220,
  'latest.admissions.sat_scores.25th_percentile.math': 590,
  'latest.admissions.sat_scores.75th_percentile.math': 720,
  'latest.admissions.act_scores.25th_percentile.cumulative': 26,
  'latest.admissions.act_scores.75th_percentile.cumulative': 32,
  'latest.student.size': 47000,
  'latest.completion.rate_suppressed.overall': 0.82,
  'latest.earnings.6_yrs_after_entry.median': 50000,
  'latest.earnings.10_yrs_after_entry.median': 60000,
  'latest.repayment.repayment_cohort.3_year_declining_balance': 0.7903764139,
  'latest.aid.pell_grant_rate': 0.25,
  'latest.aid.federal_loan_rate': 0.44,
  ...overrides,
});

describe('compareSchoolsTool', () => {
  it('ranks numbers only when at least two schools report and distinguishes absent from explicit privacy markers', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(1, 'Zero', { 'latest.cost.tuition.in_state': 0 }),
        makeRecord(2, 'Null', { 'latest.cost.tuition.in_state': null }),
        makeRecord(3, 'Privacy', { 'latest.cost.tuition.in_state': 'PS' }),
        makeRecord(4, 'Higher', { 'latest.cost.tuition.in_state': 100 }),
      ]),
    );
    const result = await runToolContract(compareSchoolsTool, { ids: [1, 2, 3, 4], topic: 'costs' });
    expect(result.isError).toBeFalsy();
    const row = (
      result.structuredContent as { rows: { metric: string; values: unknown[] }[] }
    ).rows.find((candidate) => candidate.metric === 'In-State Tuition')!;
    expect(row.values).toEqual([
      { school_id: 1, value: 0, rank: 1, availability: 'available', suppressed: false },
      { school_id: 2, availability: 'unavailable', suppressed: false },
      { school_id: 3, availability: 'privacy_suppressed', suppressed: true },
      { school_id: 4, value: 100, rank: 2, availability: 'available', suppressed: false },
    ]);
    const text = result.content.map((block) => (block as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('privacy_suppressed');
    expect(text).toContain('unavailable');
  });

  it('leaves single-reporter rows unranked with a note instead of awarding #1', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(1, 'Only Reporter', { 'latest.cost.tuition.program_year': 53635 }),
        makeRecord(2, 'Null', { 'latest.cost.tuition.program_year': null }),
        makeRecord(3, 'Privacy', { 'latest.cost.tuition.program_year': 'PS' }),
      ]),
    );
    const result = await runToolContract(compareSchoolsTool, { ids: [1, 2, 3], topic: 'costs' });
    expect(result.isError).toBeFalsy();
    const data = compareSchoolsTool.output.parse(result.structuredContent);
    const row = data.rows.find((candidate) => candidate.metric === 'Program-Year Tuition')!;
    expect(row.values).toEqual([
      { school_id: 1, value: 53635, availability: 'available', suppressed: false },
      { school_id: 2, availability: 'unavailable', suppressed: false },
      { school_id: 3, availability: 'privacy_suppressed', suppressed: true },
    ]);
    expect(row.note).toMatch(/at least two/i);
    expect(data.summary).not.toContain('Program-Year Tuition');
    const text = result.content.map((block) => (block as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('Only Reporter: $53,635 (N/A)');
  });
  it.each([
    ['costs', 'In-State Tuition', 'latest.cost.tuition.in_state', [0, 0, 100], [1, 1, 3]],
    [
      'outcomes',
      'Median Earnings (6yr)',
      'latest.earnings.6_yrs_after_entry.median',
      [100, 100, 0],
      [1, 1, 3],
    ],
    ['costs', 'In-State Tuition', 'latest.cost.tuition.in_state', [0, 0, 0], [1, 1, 1]],
  ] as const)('assigns competition ranks for %s %s', async (topic, metric, key, values, ranks) => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult(
        values.map((value, i) => makeRecord(i + 1, `School ${i + 1}`, { [key]: value })),
      ),
    );
    for (const ids of [
      [1, 2, 3],
      [3, 2, 1],
    ]) {
      const result = await compareSchoolsTool.handler(
        compareSchoolsTool.input.parse({ ids, topic }),
        createMockContext({ errors: compareSchoolsTool.errors }),
      );
      const row = result.rows.find((candidate) => candidate.metric === metric)!;
      expect(row.values.map((cell) => cell.rank)).toEqual(ids.map((id) => ranks[id - 1]));
      const leaders = ids.filter((id) => ranks[id - 1] === 1).map((id) => `School ${id}`);
      const tieClause = result.summary
        ?.split('; ')
        .find((clause) => clause.startsWith(`${leaders.join(' and ')} tie for best on `));
      expect(tieClause).toBeDefined();
      expect(tieClause).toContain(metric);
      const text = (compareSchoolsTool.format!(result)[0] as { text: string }).text;
      expect(text).toContain('(#1)');
      expect(text).toContain(tieClause!);
    }
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a comparison for 2 schools on costs topic', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(236948, 'University of Washington'),
        makeRecord(110635, 'University of Oregon'),
      ]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 110635], topic: 'costs' });
    const result = await compareSchoolsTool.handler(input, ctx);
    expect(result.schools.length).toBe(2);
    expect(result.topic).toBe('costs');
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.values.length).toBe(2);
    }
  });

  it('returns a comparison for admissions topic', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(236948, 'University of Washington'),
        makeRecord(110635, 'University of Oregon'),
      ]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 110635], topic: 'admissions' });
    const result = await compareSchoolsTool.handler(input, ctx);
    expect(result.topic).toBe('admissions');
    expect(result.rows.some((r) => r.metric === 'Acceptance Rate')).toBe(true);
  });

  it('throws schools_not_found when no records returned', async () => {
    mockGetComparisonData.mockResolvedValue(makeComparisonResult([]));
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [999999, 888888], topic: 'costs' });
    await expect(compareSchoolsTool.handler(input, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'schools_not_found' },
    });
  });

  it('enriches a notice when some IDs return no record', async () => {
    // Only 1 of the 2 IDs returns a record
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([makeRecord(236948, 'University of Washington')]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 999999], topic: 'costs' });
    await compareSchoolsTool.handler(input, ctx);
    const notice = getEnrichment(ctx).notice;
    expect(notice).toBeDefined();
    expect(notice).toContain('999999');
  });

  it('handles unavailable metric values without asserting suppression', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(236948, 'University of Washington', { 'latest.cost.tuition.in_state': null }),
        makeRecord(110635, 'University of Oregon'),
      ]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 110635], topic: 'costs' });
    const result = await compareSchoolsTool.handler(input, ctx);
    const inStateTuitionRow = result.rows.find((r) => r.metric === 'In-State Tuition');
    expect(inStateTuitionRow).toBeDefined();
    const suppressedValue = inStateTuitionRow!.values.find((v) => v.school_id === 236948);
    expect(suppressedValue!.suppressed).toBe(false);
    expect(suppressedValue!.availability).toBe('unavailable');
  });

  // Regression (issue #7): the costs topic's net-price-by-income rows must read
  // the ownership-keyed net_price.public/private.* paths. With the old
  // avg_net_price.by_income.* paths the rows were always suppressed.
  it('populates net-price-by-income rows for a public school', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(236948, 'University of Washington'),
        makeRecord(110635, 'University of Oregon'),
      ]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 110635], topic: 'costs' });
    const result = await compareSchoolsTool.handler(input, ctx);
    const bracketRow = result.rows.find((r) => r.metric === 'Net Price ($0–30k income)');
    expect(bracketRow).toBeDefined();
    const uw = bracketRow!.values.find((v) => v.school_id === 236948);
    expect(uw!.suppressed).toBe(false);
    expect(uw!.value).toBe(6384);
  });

  // Issue #7: a private school reports brackets under net_price.private.*; the
  // comparison must coalesce public → private and read the value either way.
  it('reads net-price-by-income from the private path for a private school', async () => {
    const privateRecord = {
      id: 166027,
      'school.name': 'Harvard University',
      'latest.cost.net_price.private.by_income_level.0-30000': 8697,
    };
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([makeRecord(236948, 'University of Washington'), privateRecord]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 166027], topic: 'costs' });
    const result = await compareSchoolsTool.handler(input, ctx);
    const bracketRow = result.rows.find((r) => r.metric === 'Net Price ($0–30k income)');
    const harvard = bracketRow!.values.find((v) => v.school_id === 166027);
    expect(harvard!.suppressed).toBe(false);
    expect(harvard!.value).toBe(8697);
  });

  // Regression (issue #6): the repayment row reads
  // repayment_cohort.3_year_declining_balance (a 0–1 decimal) with no scaling.
  // The old code read a count field and scaled by 1/1000, so the rendered
  // percentage was effectively zero (e.g. 0.79/1000 → 0.079%).
  it('surfaces 3-Year Repayment Progress as a 0–1 value in the outcomes topic', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(236948, 'University of Washington'),
        makeRecord(110635, 'University of Oregon'),
      ]),
    );
    const ctx = createMockContext({ errors: compareSchoolsTool.errors });
    const input = compareSchoolsTool.input.parse({ ids: [236948, 110635], topic: 'outcomes' });
    const result = await compareSchoolsTool.handler(input, ctx);
    const repaymentRow = result.rows.find((r) => r.metric === '3-Year Repayment Progress');
    expect(repaymentRow).toBeDefined();
    const uw = repaymentRow!.values.find((v) => v.school_id === 236948);
    expect(uw!.value).toBeCloseTo(0.7903764139, 5);
    expect(uw!.value!).toBeLessThanOrEqual(1);
  });

  it('formats output with value and rank for all data points', () => {
    const output = {
      schools: [
        { id: 236948, name: 'University of Washington' },
        { id: 110635, name: 'University of Oregon' },
      ],
      topic: 'costs',
      rows: [
        {
          metric: 'In-State Tuition',
          values: [
            {
              school_id: 236948,
              value: 11839,
              rank: 1,
              suppressed: false,
              availability: 'available' as const,
            },
            {
              school_id: 110635,
              value: 13000,
              rank: 2,
              suppressed: false,
              availability: 'available' as const,
            },
          ],
          unit: '$',
        },
        {
          metric: 'Out-of-State Tuition',
          values: [
            { school_id: 236948, suppressed: true, availability: 'privacy_suppressed' as const },
            {
              school_id: 110635,
              value: 38000,
              rank: 1,
              suppressed: false,
              availability: 'available' as const,
            },
          ],
          unit: '$',
        },
      ],
    };
    const blocks = compareSchoolsTool.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('University of Washington');
    expect(text).toContain('In-State Tuition');
    expect(text).toContain('(#1)');
    expect(text).toContain('11,839');
  });

  it('derives completion_window strictly from single reported component and leaves mixed windows unranked', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(236212, 'Perry Technical Institute', {
          'latest.completion.rate_suppressed.overall': 0.8158,
          'latest.completion.rate_suppressed.four_year': null,
          'latest.completion.rate_suppressed.lt_four_year_150percent': 0.8158,
          'latest.earnings.6_yrs_after_entry.median': 58000,
          'latest.earnings.10_yrs_after_entry.median': 62000,
          'latest.repayment.repayment_cohort.3_year_declining_balance': 0.7,
          'latest.aid.median_debt.completers.overall': 12000,
        }),
        makeRecord(236939, 'Washington State University', {
          'latest.completion.rate_suppressed.overall': 0.6163,
          'latest.completion.rate_suppressed.four_year': 0.6163,
          'latest.completion.rate_suppressed.lt_four_year_150percent': null,
          'latest.earnings.6_yrs_after_entry.median': 52000,
          'latest.earnings.10_yrs_after_entry.median': 68000,
          'latest.repayment.repayment_cohort.3_year_declining_balance': 0.8,
          'latest.aid.median_debt.completers.overall': 19000,
        }),
        makeRecord(235422, 'Heritage University', {
          'latest.completion.rate_suppressed.overall': 0.5513,
          'latest.completion.rate_suppressed.four_year': 0.5513,
          'latest.completion.rate_suppressed.lt_four_year_150percent': null,
          'latest.earnings.6_yrs_after_entry.median': 44000,
          'latest.earnings.10_yrs_after_entry.median': 54000,
          'latest.repayment.repayment_cohort.3_year_declining_balance': 0.65,
          'latest.aid.median_debt.completers.overall': 21000,
        }),
      ]),
    );
    const result = await runToolContract(compareSchoolsTool, {
      ids: [236212, 236939, 235422],
      topic: 'outcomes',
    });
    expect(result.isError).toBeFalsy();
    const data = compareSchoolsTool.output.parse(result.structuredContent);
    const completionRow = data.rows.find((r) => r.metric === 'Completion Rate')!;
    expect(completionRow.values).toEqual([
      {
        school_id: 236212,
        value: 0.8158,
        completion_window: 'lt_four_year_150percent',
        availability: 'available',
        suppressed: false,
      },
      {
        school_id: 236939,
        value: 0.6163,
        completion_window: 'four_year',
        availability: 'available',
        suppressed: false,
      },
      {
        school_id: 235422,
        value: 0.5513,
        completion_window: 'four_year',
        availability: 'available',
        suppressed: false,
      },
    ]);
    expect(completionRow.note).toContain('four_year');
    expect(completionRow.note).toContain('lt_four_year_150percent');
    expect(data.summary).toBe(
      'Perry Technical Institute leads on Median Earnings (6yr), Median Debt at Graduation; Washington State University leads on Median Earnings (10yr), 3-Year Repayment Progress; Completion rows mixing four_year and lt_four_year_150percent windows are unranked.',
    );
    expect((result.structuredContent as { notice?: string }).notice).toContain('four_year');
    expect((result.structuredContent as { notice?: string }).notice).toContain(
      'lt_four_year_150percent',
    );
    const text = result.content.map((block) => (block as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('| Completion window: lt_four_year_150percent');
    expect(text).toContain('| Completion window: four_year');
  });

  it('omits completion_window when overall is unavailable or neither/both components are reported, and ranks same-window schools', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(1, 'Both Components', {
          'latest.completion.rate_suppressed.overall': 0.7,
          'latest.completion.rate_suppressed.four_year': 0.7,
          'latest.completion.rate_suppressed.lt_four_year_150percent': 0.7,
        }),
        makeRecord(2, 'Neither Component', {
          'latest.completion.rate_suppressed.overall': 0.6,
          'latest.completion.rate_suppressed.four_year': null,
          'latest.completion.rate_suppressed.lt_four_year_150percent': null,
        }),
        makeRecord(3, 'Unavailable Overall', {
          'latest.completion.rate_suppressed.overall': null,
          'latest.completion.rate_suppressed.four_year': 0.5,
          'latest.completion.rate_suppressed.lt_four_year_150percent': null,
        }),
        makeRecord(4, 'Four Year Only', {
          'latest.completion.rate_suppressed.overall': 0.8,
          'latest.completion.rate_suppressed.four_year': 0.8,
          'latest.completion.rate_suppressed.lt_four_year_150percent': null,
        }),
      ]),
    );
    const result = await runToolContract(compareSchoolsTool, {
      ids: [1, 2, 3, 4],
      topic: 'outcomes',
    });
    const data = compareSchoolsTool.output.parse(result.structuredContent);
    const row = data.rows.find((r) => r.metric === 'Completion Rate')!;
    expect(row.values[0]).not.toHaveProperty('completion_window');
    expect(row.values[1]).not.toHaveProperty('completion_window');
    expect(row.values[2]).not.toHaveProperty('completion_window');
    expect(row.values[3]).toMatchObject({ completion_window: 'four_year', rank: 1 });
    expect(row.values.map((v) => v.rank)).toEqual([2, 3, undefined, 1]);
  });

  it('covers every ranked row in leader-grouped summary without a 3-row cap', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(1, 'Alpha', {
          'latest.cost.tuition.in_state': 10000,
          'latest.cost.tuition.out_of_state': 30000,
          'latest.cost.avg_net_price.overall': 12000,
          'latest.cost.net_price.public.by_income_level.0-30000': 5000,
          'latest.cost.net_price.public.by_income_level.30001-48000': 6000,
          'latest.cost.net_price.public.by_income_level.48001-75000': 8000,
          'latest.cost.net_price.public.by_income_level.75001-110000': 14000,
          'latest.cost.net_price.public.by_income_level.110001-plus': 25000,
          'latest.aid.median_debt.completers.overall': 18000,
        }),
        makeRecord(2, 'Beta', {
          'latest.cost.tuition.in_state': 15000,
          'latest.cost.tuition.out_of_state': 20000,
          'latest.cost.avg_net_price.overall': 14000,
          'latest.cost.net_price.public.by_income_level.0-30000': 7000,
          'latest.cost.net_price.public.by_income_level.30001-48000': 8000,
          'latest.cost.net_price.public.by_income_level.48001-75000': 9000,
          'latest.cost.net_price.public.by_income_level.75001-110000': 12000,
          'latest.cost.net_price.public.by_income_level.110001-plus': 20000,
          'latest.aid.median_debt.completers.overall': 15000,
        }),
      ]),
    );
    const result = await runToolContract(compareSchoolsTool, { ids: [1, 2], topic: 'costs' });
    const data = compareSchoolsTool.output.parse(result.structuredContent);
    expect(data.summary).toBe(
      'Alpha leads on Effective Tuition, In-State Tuition, Avg Net Price (overall), Net Price ($0–30k income), Net Price ($30k–48k income), Net Price ($48k–75k income); Beta leads on Out-of-State Tuition, Net Price ($75k–110k income), Net Price ($110k+ income), Median Debt at Graduation',
    );
  });

  it('surfaces unranked notices in summary even when all outcome rows are unranked', async () => {
    mockGetComparisonData.mockResolvedValue(
      makeComparisonResult([
        makeRecord(1, 'Campus A', {
          ope6_id: '003798',
          'latest.completion.rate_suppressed.overall': 0.8,
          'latest.completion.rate_suppressed.four_year': 0.8,
          'latest.completion.rate_suppressed.lt_four_year_150percent': null,
        }),
        makeRecord(2, 'Campus B', {
          ope6_id: '003798',
          'latest.completion.rate_suppressed.overall': 0.6,
          'latest.completion.rate_suppressed.four_year': null,
          'latest.completion.rate_suppressed.lt_four_year_150percent': 0.6,
        }),
      ]),
    );
    const result = await runToolContract(compareSchoolsTool, { ids: [1, 2], topic: 'outcomes' });
    const data = compareSchoolsTool.output.parse(result.structuredContent);
    expect(data.rows.every((row) => row.values.every((v) => v.rank === undefined))).toBe(true);
    expect(data.summary).toBe(
      'Shared OPEID6 outcomes are unranked for the entire pooled metric row.; Completion rows mixing four_year and lt_four_year_150percent windows are unranked.',
    );
  });
});
