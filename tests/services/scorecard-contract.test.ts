/**
 * @fileoverview Caller-facing contracts exercised through the real ScorecardService.
 * @module tests/services/scorecard-contract.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  createFetchMock,
  createMockContext,
  type FetchMockHarness,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EARNINGS_FIELDS } from '@/data/earnings-context.js';
import { FIELD_CATALOG } from '@/data/field-catalog.js';
import { programsResource } from '@/mcp-server/resources/definitions/programs.resource.js';
import { schoolResource } from '@/mcp-server/resources/definitions/school.resource.js';
import { compareSchoolsTool } from '@/mcp-server/tools/definitions/compare-schools.tool.js';
import { getEarningsTool } from '@/mcp-server/tools/definitions/get-earnings.tool.js';
import { getProgramsTool } from '@/mcp-server/tools/definitions/get-programs.tool.js';
import { getSchoolTool } from '@/mcp-server/tools/definitions/get-school.tool.js';
import { listFieldsTool } from '@/mcp-server/tools/definitions/list-fields.tool.js';
import { lookupCipTool } from '@/mcp-server/tools/definitions/lookup-cip.tool.js';
import { searchProgramsTool } from '@/mcp-server/tools/definitions/search-programs.tool.js';
import { searchSchoolsTool } from '@/mcp-server/tools/definitions/search-schools.tool.js';
import { valueAnalysisTool } from '@/mcp-server/tools/definitions/value-analysis.tool.js';
import {
  getScorecardService,
  initScorecardService,
} from '@/services/scorecard/scorecard-service.js';
import earningsReference from '../fixtures/earnings-reference.json' with { type: 'json' };

const endpoint = /^https:\/\/api\.data\.gov\/ed\/collegescorecard\/v1\/schools\?/;
const textOf = (result: Awaited<ReturnType<typeof runToolContract>>) =>
  result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');

let api: FetchMockHarness;
let requests: URL[];
function serve(
  results: Record<string, unknown>[],
  metadata = { total: results.length, page: 0, per_page: 20 },
) {
  api.route({
    match: endpoint,
    respond: (request) => {
      requests.push(new URL(request.url));
      return Response.json({ metadata, results });
    },
  });
}

const school = (programs: Record<string, unknown>[] = []) => ({
  id: 236948,
  'school.name': 'Test University',
  'school.state': 'WA',
  'school.ownership': 1,
  'latest.programs.cip_4_digit': programs,
});
const program = (earnings: number | null = 70000) => ({
  code: '1107',
  title: 'Computer Science',
  credential: { level: 3, title: "Bachelor's Degree" },
  earnings: {
    highest: { '1_yr': { overall_median_earnings: earnings } },
    '1_yr': { overall_median_earnings: earnings },
  },
});

describe('Scorecard caller contracts', () => {
  beforeEach(() => {
    vi.stubEnv('SCORECARD_API_KEY', 'test-key');
    initScorecardService({} as never, {} as never);
    requests = [];
    api = createFetchMock();
    api.install();
  });
  afterEach(() => {
    api.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  describe('reconciled lookup and search regressions', () => {
    it('renders available P75 profile values even when P25 is absent', async () => {
      serve([
        {
          ...school(),
          'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 70000,
          'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 80000,
        },
      ]);
      const result = await runToolContract(getSchoolTool, { id: 236948 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        schools: [{ earnings_6yr_p75: 70000, earnings_10yr_p75: 80000 }],
      });
      expect(textOf(result)).toContain('Earnings P25/P75 (6yr): N/A / $70,000');
      expect(textOf(result)).toContain('Earnings P25/P75 (10yr): N/A / $80,000');
    });
    it.each([0, 1, 2])(
      'applies provider CIP × credential conjunction before slicing school page %i',
      async (page) => {
        const records = [
          [
            { ...program(), credential: { level: 5, title: "Master's" } },
            { ...program(), code: '5202' },
          ],
          [program(), { ...program(), credential: { level: 5, title: "Master's" } }],
          [program(0)],
        ].map((programs, index) => ({
          ...school(),
          id: index + 1,
          'latest.programs.cip_4_digit': programs,
        }));
        api.route({
          match: endpoint,
          respond: (request) => {
            const url = new URL(request.url);
            requests.push(url);
            const matching = records.flatMap((record) => {
              const rows = record['latest.programs.cip_4_digit'].filter(
                (row) =>
                  row.code === url.searchParams.get('latest.programs.cip_4_digit.code') &&
                  row.credential.level ===
                    Number(url.searchParams.get('latest.programs.cip_4_digit.credential.level')),
              );
              return rows.length ? [{ ...record, 'latest.programs.cip_4_digit': rows }] : [];
            });
            const offset = Number(url.searchParams.get('page'));
            return Response.json({
              metadata: { total: matching.length, page: offset, per_page: 1 },
              results: matching.slice(offset, offset + 1),
            });
          },
        });
        const result = await runToolContract(searchProgramsTool, {
          cip_code: '11.07',
          credential_level: 3,
          per_page: 1,
          page,
        });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          total: 2,
          page,
          per_page: 1,
          total_programs: page < 2 ? 1 : 0,
          query: { cip_code: '1107', credential_level: 3 },
          truncated: page === 0,
        });
        const rows = (result.structuredContent as { programs: { school_id: number }[] }).programs;
        expect(rows.map((row) => row.school_id)).toEqual(page === 0 ? [2] : page === 1 ? [3] : []);
        expect(requests).toHaveLength(1);
        expect(textOf(result)).toContain('"credential_level":3');
        if (page === 2) expect(textOf(result)).toContain('page is exhausted');
      },
    );
    it('matches every embedded historical/latest provenance cell to the official dictionary fixture', async () => {
      serve(earningsReference.response.results);
      const years = Object.keys(earningsReference.trend_context).map(Number);
      const result = await runToolContract(getEarningsTool, { id: 236948, years });
      expect(result.isError).toBeFalsy();
      const data = result.structuredContent as {
        current_context: unknown;
        trend: { year: number; context: unknown }[];
      };
      expect(data.current_context).toEqual(earningsReference.current_context);
      for (const row of data.trend)
        expect(row.context).toEqual(
          earningsReference.trend_context[
            String(row.year) as keyof typeof earningsReference.trend_context
          ],
        );
      expect(requests).toHaveLength(1);
      expect(textOf(result)).toContain('Non-Male');
      const text = textOf(result);
      for (const [key, context] of Object.entries(earningsReference.current_context)) {
        const label = {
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
        }[key as keyof typeof earningsReference.current_context];
        const parts = [`${label}: available`, `Data-file year: ${context.data_file_year}`];
        if ('source' in context && context.source != null) {
          parts.push(`Source: ${context.source}`);
        }
        if ('entry_cohorts' in context && context.entry_cohorts != null) {
          parts.push(`Entry cohorts: ${context.entry_cohorts.join(', ')}`);
        }
        if ('completion_cohorts' in context && context.completion_cohorts != null) {
          parts.push(`Completion cohorts: ${context.completion_cohorts.join(', ')}`);
        }
        if ('measurement_years' in context && context.measurement_years != null) {
          parts.push(`Measurement years: ${context.measurement_years.join(', ')}`);
        }
        parts.push(`Dollar year: ${context.dollar_year}`);
        expect(text.split('\n')).toContain(parts.join(' | '));
      }
    });
    it.each(['PS', 'PrivacySuppressed'] as const)(
      'requires every current metric explicitly %s for aggregate suppression',
      async (marker) => {
        serve([
          {
            ...school(),
            ...Object.fromEntries(
              Object.values(EARNINGS_FIELDS).map((suffix) => [`latest.earnings.${suffix}`, marker]),
            ),
          },
        ]);
        const result = await runToolContract(getEarningsTool, { id: 236948 });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          current: {},
          suppressed: true,
          suppression_note: expect.stringContaining('explicitly privacy-suppressed'),
        });
        expect(textOf(result)).toContain('privacy_suppressed');
      },
    );
    it('preserves earnings availability independently of numeric values and provenance', async () => {
      serve([
        {
          ...school(),
          'latest.earnings.6_yrs_after_entry.median': 0,
          'latest.earnings.10_yrs_after_entry.median': 'PS',
          '2011.earnings.6_yrs_after_entry.median': 'PrivacySuppressed',
        },
      ]);
      const result = await runToolContract(getEarningsTool, { id: 236948, years: [2011] });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        suppressed: false,
        current: { earnings_6yr_median: 0 },
        current_availability: {
          earnings_6yr_median: 'available',
          earnings_10yr_median: 'privacy_suppressed',
          earnings_6yr_p25: 'unavailable',
        },
        current_context: {
          earnings_6yr_median: {
            data_file_year: 2022,
            entry_cohorts: ['2015-16', '2016-17'],
            dollar_year: 2024,
          },
          earnings_8yr_median: { entry_cohorts: ['2013-14', '2014-15'] },
          earnings_10yr_median: { entry_cohorts: ['2011-12', '2012-13'] },
        },
        trend: [
          {
            availability: {
              earnings_6yr_median: 'privacy_suppressed',
              earnings_10yr_median: 'unavailable',
            },
          },
        ],
      });
      expect(textOf(result)).toContain('privacy_suppressed');
      expect(textOf(result)).toContain('unavailable');
      expect(textOf(result)).not.toMatch(/FERPA|small cohort/);
      expect(requests).toHaveLength(1);
    });
    it('requests and maps provider earnings percentiles and non-male medians', async () => {
      const record = {
        ...school(),
        'latest.earnings.6_yrs_after_entry.median': 50000,
        'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25': 0,
        'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 70000,
        'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.25': 40000,
        'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75': 80000,
        'latest.earnings.6_yrs_after_entry.median_earnings_non_male': 45000,
        'latest.earnings.6_yrs_after_entry.median_earnings_male': 55000,
      };
      api.route({
        match: endpoint,
        respond: (request) => {
          const url = new URL(request.url);
          requests.push(url);
          const fields = url.searchParams.get('fields')!.split(',');
          return Response.json({
            metadata: { total: 1, page: 0, per_page: 1 },
            results: [
              Object.fromEntries(Object.entries(record).filter(([key]) => fields.includes(key))),
            ],
          });
        },
      });
      for (const definition of [getEarningsTool, getSchoolTool]) {
        const result = await runToolContract(definition, { id: 236948 });
        expect(result.isError).toBeFalsy();
        const data = result.structuredContent as {
          current?: Record<string, unknown>;
          schools?: Record<string, unknown>[];
        };
        expect(data.current ?? data.schools?.[0]).toMatchObject({
          earnings_6yr_p25: 0,
          earnings_6yr_p75: 70000,
          earnings_10yr_p25: 40000,
          earnings_10yr_p75: 80000,
        });
        expect(textOf(result)).toContain('$0');
        expect(textOf(result)).toContain('70,000');
        if (definition === getEarningsTool)
          expect(data.current).toMatchObject({
            earnings_6yr_non_male_median: 45000,
            earnings_6yr_male_median: 55000,
          });
      }
      expect(requests).toHaveLength(2);
      for (const request of requests)
        expect(request.searchParams.get('fields')).not.toMatch(
          /percentile25|percentile75|female_students|male_students/,
        );
      expect(
        FIELD_CATALOG.some((field) =>
          /percent_greater_than_100000|mean_annual_increment/.test(field.path),
        ),
      ).toBe(false);
    });
    it('validates data-file years without losing valid old or unavailable observations', async () => {
      serve([
        {
          ...school(),
          '2003.earnings.6_yrs_after_entry.median': 30000,
          '2005.earnings.6_yrs_after_entry.median': 35000,
          '2011.earnings.6_yrs_after_entry.median': 41300,
          '2011.earnings.10_yrs_after_entry.median': 52100,
        },
      ]);
      const result = await runToolContract(getEarningsTool, {
        id: 236948,
        years: [1996, 2003, 2005, 2011, 2021, 2025],
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        trend: [
          { year: 1996, availability: { earnings_6yr_median: 'unavailable' } },
          { year: 2003, earnings_6yr_median: 30000 },
          { year: 2005, earnings_6yr_median: 35000 },
          {
            year: 2011,
            earnings_6yr_median: 41300,
            context: {
              earnings_6yr_median: {
                data_file_year: 2011,
                entry_cohorts: ['2004-05', '2005-06'],
                measurement_years: [2011, 2012],
                dollar_year: 2014,
              },
              earnings_10yr_median: { entry_cohorts: ['2000-01', '2001-02'] },
            },
          },
          { year: 2021, availability: { earnings_6yr_median: 'unavailable' } },
          { year: 2025 },
        ],
      });
      expect(textOf(result)).toContain('Data-file');
      expect(textOf(result)).toContain('2004-05');
      expect(textOf(result)).toContain('2014');
      for (const year of [-1, 1995, 2026, 9999]) {
        const invalid = await runToolContract(getEarningsTool, { id: 236948, years: [year] });
        expect(invalid.isError).toBe(true);
        expect(invalid.structuredContent).toMatchObject({
          error: { code: JsonRpcErrorCode.InvalidParams },
        });
      }
      expect(requests).toHaveLength(1);
    });
    it.each([
      { raw: 0, availability: 'available', suppressed: false, value: 0 },
      { raw: null, availability: 'unavailable', suppressed: false, value: undefined },
      { raw: undefined, availability: 'unavailable', suppressed: false, value: undefined },
      { raw: 'PS', availability: 'privacy_suppressed', suppressed: true, value: undefined },
      {
        raw: 'PrivacySuppressed',
        availability: 'privacy_suppressed',
        suppressed: true,
        value: undefined,
      },
    ])(
      'distinguishes program metric availability for $raw',
      async ({ raw, availability, suppressed, value }) => {
        serve([
          school([
            { ...program(), earnings: { highest: { '1_yr': { overall_median_earnings: raw } } } },
          ]),
        ]);
        for (const definition of [getProgramsTool, searchProgramsTool]) {
          const result = await runToolContract(
            definition,
            definition === getProgramsTool ? { id: 236948 } : {},
          );
          expect(result.isError).toBeFalsy();
          expect(result.structuredContent).toMatchObject({
            suppressed_count: Number(suppressed),
            unavailable_count: Number(availability === 'unavailable'),
            programs: [{ earnings_availability: availability, suppressed }],
          });
          const row = (result.structuredContent as { programs: Record<string, unknown>[] })
            .programs[0]!;
          expect(row.earnings_1yr_median).toBe(value);
          expect(textOf(result)).toContain(availability);
          expect(textOf(result)).not.toMatch(/FERPA|small cohort/);
        }
      },
    );
    it('rejects unknown metric strings through the availability contract', async () => {
      serve([
        school([
          {
            ...program(),
            earnings: { highest: { '1_yr': { overall_median_earnings: 'unknown-value' } } },
          },
        ]),
      ]);
      const result = await runToolContract(getProgramsTool, { id: 236948 });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.ServiceUnavailable, data: { reason: 'api_error' } },
      });
      expect(textOf(result)).toContain('provider metric');
      expect(textOf(result)).toContain('report persistent provider failures');
    });
    const statusCases = [
      [400, JsonRpcErrorCode.InvalidParams, 'api_invalid_params', 1],
      [422, JsonRpcErrorCode.ValidationError, 'api_validation', 1],
      [401, JsonRpcErrorCode.Unauthorized, 'api_unauthorized', 1],
      [403, JsonRpcErrorCode.Forbidden, 'api_forbidden', 1],
      [409, JsonRpcErrorCode.Conflict, 'api_conflict', 1],
      [429, JsonRpcErrorCode.RateLimited, 'api_rate_limited', 4],
      [408, JsonRpcErrorCode.Timeout, 'api_timeout', 4],
      [504, JsonRpcErrorCode.Timeout, 'api_timeout', 4],
      [500, JsonRpcErrorCode.ServiceUnavailable, 'api_error', 4],
    ] as const;

    it.each(statusCases)(
      'maps provider HTTP %i through actual retry on tool and resource handlers',
      async (status, code, reason, attempts) => {
        vi.useFakeTimers();
        let calls = 0;
        api.route({
          match: endpoint,
          respond: () => {
            calls++;
            return Response.json(
              {
                message: `Provider detail https://api.data.gov/path?api_key=test-key token=test-key`,
              },
              { status },
            );
          },
        });
        const resultPending = runToolContract(getSchoolTool, { id: 236948 });
        await vi.runAllTimersAsync();
        const result = await resultPending;
        expect(result.structuredContent).toMatchObject({
          error: { code, data: { reason, status, recovery: { hint: expect.any(String) } } },
        });
        expect(calls).toBe(attempts);
        expect(textOf(result)).toContain(`Scorecard API returned HTTP ${status}.`);
        expect(textOf(result)).not.toContain('Provider detail');
        expect(JSON.stringify(result.structuredContent)).not.toContain('Provider detail');
        expect(result.structuredContent).not.toHaveProperty('error.data.body');
        expect(result.structuredContent).not.toHaveProperty('error.data.responseBody');
        expect(JSON.stringify(result)).not.toContain('test-key');
        for (const definition of [schoolResource, programsResource]) {
          calls = 0;
          const pending = Promise.resolve(
            definition.handler({ id: '236948' }, createMockContext({ errors: definition.errors })),
          ).catch((error: unknown) => error);
          await vi.runAllTimersAsync();
          const error = await pending;
          expect(error).toMatchObject({
            code,
            data: { reason, status, recovery: { hint: expect.any(String) } },
          });
          expect(calls).toBe(attempts);
          expect(JSON.stringify(error)).not.toContain('test-key');
        }
      },
    );

    it.each([schoolResource, programsResource])(
      'returns resource recovery for missing $name',
      async (definition) => {
        serve([]);
        await expect(
          definition.handler({ id: '987654321' }, createMockContext({ errors: definition.errors })),
        ).rejects.toMatchObject({
          code: JsonRpcErrorCode.NotFound,
          data: { reason: 'school_not_found' },
        });
        expect(
          definition.errors?.find((entry) => entry.reason === 'school_not_found')?.recovery,
        ).toContain('scorecard_search_schools');
      },
    );

    it.each([schoolResource, programsResource])(
      'preserves sparse/null successful resource JSON for $name',
      async (definition) => {
        serve([
          {
            id: 236948,
            'school.name': 'Sparse school',
            'latest.cost.tuition.in_state': null,
            'latest.programs.cip_4_digit': [],
          },
        ]);
        const result = await definition.handler(
          { id: ' 0236948 ' },
          createMockContext({ errors: definition.errors }),
        );
        expect(JSON.parse(JSON.stringify(result))).toMatchObject(
          definition === schoolResource
            ? { id: 236948, tuition_in_state: null }
            : { school_id: 236948, programs: [], total: 0 },
        );
        expect(requests[0]!.searchParams.get('id')).toBe('236948');
      },
    );

    it.each([schoolResource, programsResource])(
      'rejects invalid resource IDs before fetch for $name',
      async (definition) => {
        serve([school()]);
        for (const id of [' ', '-1', '0', '1.5', 'abc', '9007199254740992'])
          expect(() => definition.params?.parse({ id })).toThrow();
        expect(requests).toHaveLength(0);
      },
    );

    it('keeps the deadline armed while reading the body, then retries and recovers', async () => {
      vi.useFakeTimers();
      let calls = 0;
      let cancelled = 0;
      api.route({
        match: endpoint,
        respond: (request) => {
          calls++;
          if (calls === 1)
            return new Response(
              new ReadableStream({
                start(stream) {
                  request.signal.addEventListener(
                    'abort',
                    () => {
                      cancelled++;
                      stream.error(request.signal.reason);
                    },
                    { once: true },
                  );
                },
              }),
            );
          return Response.json({
            metadata: { total: 1, page: 0, per_page: 1 },
            results: [school()],
          });
        },
      });
      const pending = runToolContract(getSchoolTool, { id: 236948 });
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(result.isError).toBeFalsy();
      expect(calls).toBe(2);
      expect(cancelled).toBe(1);
      expect(result.structuredContent).toMatchObject({ total_found: 1 });
    });

    it('stops a pending body read on caller cancellation without retrying', async () => {
      const controller = new AbortController();
      let announceHeaders: (() => void) | undefined;
      const headers = new Promise<void>((resolve) => {
        announceHeaders = resolve;
      });
      let calls = 0;
      api.route({
        match: endpoint,
        respond: (request) => {
          calls++;
          announceHeaders?.();
          return new Response(
            new ReadableStream({
              start(stream) {
                request.signal.addEventListener(
                  'abort',
                  () => stream.error(request.signal.reason),
                  { once: true },
                );
              },
            }),
          );
        },
      });
      const pending = runToolContract(
        getSchoolTool,
        { id: 236948 },
        { context: { signal: controller.signal } },
      );
      await headers;
      await Promise.resolve();
      controller.abort();
      const result = await pending;
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.RequestCancelled },
      });
      expect(textOf(result).toLowerCase()).toMatch(/abort|cancel/);
      expect(calls).toBe(1);
    });

    it.each([
      '',
      '   ',
      'abc',
      '0',
      '-1',
      '1.5',
      '9007199254740992',
      '0x39d94',
      'Infinity',
      'NaN',
      0,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
    ])('rejects invalid ID %s on every lookup surface without fetching', async (id) => {
      serve([school()]);
      for (const tool of [getSchoolTool, getProgramsTool, getEarningsTool, valueAnalysisTool]) {
        const result = await runToolContract(tool, { id });
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({
          error: { code: JsonRpcErrorCode.InvalidParams },
        });
        expect(textOf(result)).toContain('Invalid arguments');
      }
      const comparison = await runToolContract(compareSchoolsTool, {
        ids: [236948, id],
        topic: 'costs',
      });
      expect(comparison.isError).toBe(true);
      expect(() =>
        getScorecardService().getSchoolProfiles([id], undefined, createMockContext()),
      ).toThrow();
      expect(() => getScorecardService().getSchoolEarnings(id, [], createMockContext())).toThrow();
      expect(() => getScorecardService().getValueAnalysisData(id, createMockContext())).toThrow();
      expect(() =>
        getScorecardService().getSchoolPrograms(
          id,
          undefined,
          undefined,
          undefined,
          createMockContext(),
        ),
      ).toThrow();
      expect(requests).toHaveLength(0);
    });

    it.each([236948, '236948', ' 0236948 ', '236948.0', '+236948', '2.36948e5'])(
      'normalizes valid ID %s for every service entry point',
      async (id) => {
        serve([school()]);
        const service = getScorecardService();
        const ctx = createMockContext();
        await service.getSchoolProfiles([id], undefined, ctx);
        await service.getSchoolPrograms(id, undefined, undefined, undefined, ctx);
        await service.getSchoolEarnings(id, [], ctx);
        await service.getValueAnalysisData(id, ctx);
        await service.getComparisonData([id, 123], 'costs', ctx);
        expect(requests.map((url) => url.searchParams.get('id'))).toEqual([
          '236948',
          '236948',
          '236948',
          '236948',
          '236948',
          '236948,123',
        ]);
      },
    );

    it.each([100, 101, 1000, 1001])(
      'serves or rejects %i raw IDs at the documented boundaries',
      async (count) => {
        const ids = Array.from({ length: count }, (_, index) => index + 1);
        api.route({
          match: endpoint,
          respond: (request) => {
            const url = new URL(request.url);
            requests.push(url);
            const processed = url.searchParams.get('id')!.split(',').map(Number);
            return Response.json({
              metadata: { total: processed.length, page: 0, per_page: processed.length },
              results: processed.map((id) => ({ id, 'school.name': `School ${id}` })),
            });
          },
        });
        const result = await runToolContract(getSchoolTool, { id: ids });
        if (count > 1000) {
          expect(result.isError).toBe(true);
          expect(requests).toHaveLength(0);
        } else {
          expect(result.isError).toBeFalsy();
          expect(result.structuredContent).toMatchObject({
            total_requested: count,
            total_found: Math.min(count, 100),
            missing_ids: [],
            unprocessed_ids: ids.slice(100),
          });
          expect(textOf(result)).toContain(`**Requested:** ${count}`);
          expect(textOf(result)).toContain('Unprocessed IDs');
        }
      },
    );

    it('does not truncate duplicate-heavy batches', async () => {
      serve([school()]);
      const result = await runToolContract(getSchoolTool, {
        id: Array.from({ length: 1000 }, (_, index) => (index % 2 ? '0236948' : 236948)),
      });
      expect(result.structuredContent).toMatchObject({
        total_requested: 1,
        total_found: 1,
        missing_ids: [],
        unprocessed_ids: [],
      });
      expect(requests[0]!.searchParams.get('id')).toBe('236948');
    });

    it('keeps missing processed and unchecked excess separate in error text', async () => {
      serve([]);
      const result = await runToolContract(getSchoolTool, {
        id: Array.from({ length: 101 }, (_, index) => index + 1),
      });
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.NotFound, data: { unprocessed_ids: [101] } },
      });
      expect(textOf(result)).toContain('100 processed IDs');
      expect(textOf(result)).toContain('Unprocessed IDs: 101');
      expect(textOf(result)).toContain('have not been checked');
    });

    it.each([
      {
        state: ' wa, ca ',
        zip: '98105-1234',
        distance: '5.5KM',
        sort: 'id:ASC',
        cip_code: ' 11.07 ',
        size_range: { min: 100, max: 10 },
      },
      { state: '', zip: '98105', distance: '', sort: 'id', cip_code: ' ' },
      { state: 'ZZ', zip: '98105', distance: '0mi', sort: 'id:desc', cip_code: '99.99' },
      { zip: '98105', distance: '.5' },
    ])('preserves supported selectors %j', async (input) => {
      serve([]);
      const result = await runToolContract(searchSchoolsTool, input);
      expect(result.isError).toBeFalsy();
      expect(requests).toHaveLength(1);
      const params = requests[0]!.searchParams;
      if (input.state?.includes(',')) expect(params.get('school.state')).toBe('WA,CA');
      if (input.size_range) expect(params.get('latest.student.size__range')).toBe('10..100');
      if (input.cip_code?.trim())
        expect(params.get('latest.programs.cip_4_digit.code')).toBe(
          input.cip_code.trim().replace('.', ''),
        );
      expect(textOf(result)).not.toContain('"state":""');
    });

    it.each([
      { zip: 'not-a-zip' },
      { distance: '-5mi', zip: '98105' },
      { distance: '5zz', zip: '98105' },
      { sort: 'id:sideways' },
      { sort: 'id:asc,school.name:desc' },
      { state: 'W' },
      { cip_code: '110701' },
    ])('rejects malformed meaningful selectors %j before fetch', async (input) => {
      serve([]);
      const result = await runToolContract(searchSchoolsTool, input);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: JsonRpcErrorCode.ValidationError,
          data: { reason: 'api_validation', recovery: { hint: expect.any(String) } },
        },
      });
      expect(requests).toHaveLength(0);
    });

    it.each([getProgramsTool, searchProgramsTool])(
      'rejects malformed CIP locally for $name',
      async (tool) => {
        serve([school()]);
        const result = await runToolContract(tool, { id: 236948, cip_code: '11.0701' });
        expect(result.isError).toBe(true);
        expect(requests).toHaveLength(0);
      },
    );

    it.each([listFieldsTool, lookupCipTool])(
      'rejects required blank queries and reports catalog cap/total honestly for $name',
      async (tool) => {
        const invalid = await runToolContract(tool, { query: '   ', limit: 1 });
        expect(invalid.isError).toBe(true);
        const query = tool === listFieldsTool ? 'latest' : 'business';
        const short = await runToolContract(tool, { query, limit: 1 });
        const full = await runToolContract(tool, { query, limit: 1000 });
        const shortData = short.structuredContent as { totalMatches: number; truncated: boolean };
        const fullData = full.structuredContent as { totalMatches: number; cap: number };
        expect(shortData.totalMatches).toBe(fullData.totalMatches);
        expect(shortData.truncated).toBe(true);
        expect(textOf(short)).toMatch(/Narrow/);
        expect(fullData.cap).toBe(tool === listFieldsTool ? 100 : 50);
        const empty = await runToolContract(tool, { query: 'nonexistent-xyzzy', limit: 1 });
        expect(empty.isError).toBeFalsy();
        expect(empty.structuredContent).toMatchObject({
          results: [],
          totalMatches: 0,
          truncated: false,
        });
        expect(textOf(empty)).toContain('No ');
        const tooLarge = await runToolContract(tool, { query, limit: 1001 });
        expect(tooLarge.isError).toBe(true);
      },
    );

    it('uses a meaningful program name if CIP is blank and ignores a blank program name', async () => {
      serve([school([program()])]);
      const nameOnly = await runToolContract(searchProgramsTool, {
        cip_code: '  ',
        program_name: 'Computer',
      });
      expect(nameOnly.structuredContent).toMatchObject({
        shown: 1,
        query: { program_name: 'Computer' },
      });
      expect(textOf(nameOnly)).not.toContain('program_name was ignored');
      const cipOnly = await runToolContract(searchProgramsTool, {
        cip_code: '11.07',
        program_name: '  ',
      });
      expect(cipOnly.structuredContent).toMatchObject({ shown: 1, query: { cip_code: '1107' } });
      expect(textOf(cipOnly)).not.toContain('program_name was ignored');
    });

    it.each(['&', '& &', 'William & Mary'])(
      'preserves the school name filter %s',
      async (query) => {
        serve([]);
        const result = await runToolContract(searchSchoolsTool, { query });
        expect(requests[0]!.searchParams.get('school.name')).toBe(query);
        expect(result.structuredContent).toMatchObject({ query: { query } });
      },
    );

    it('reports ignored program names without echoing them as effective selectors', async () => {
      serve([school([program()])]);
      const result = await runToolContract(searchProgramsTool, {
        cip_code: ' 11.07 ',
        program_name: 'ignored',
        state: 'wa',
      });
      expect(result.structuredContent).toMatchObject({
        query: { cip_code: '1107', state: 'WA', per_page: 20, page: 0 },
      });
      expect((result.structuredContent as { query: unknown }).query).not.toHaveProperty(
        'program_name',
      );
      expect(result.structuredContent).toMatchObject({
        shown: 1,
        notice: expect.stringContaining('program_name was ignored because cip_code was supplied.'),
      });
      expect(textOf(result)).toContain('program_name was ignored because cip_code was supplied.');
    });
    it('characterizes default identity and cost rendering', async () => {
      serve([{ ...school(), 'latest.cost.tuition.in_state': 1234 }]);
      const result = await runToolContract(getSchoolTool, { id: 236948 });
      expect(result.structuredContent).toMatchObject({
        schools: [{ id: 236948, tuition_in_state: 1234 }],
      });
      expect(textOf(result)).toContain('$1,234');
    });

    it('rejects blank lookup IDs before fetching', async () => {
      serve([school()]);
      const result = await runToolContract(getSchoolTool, { id: '' });
      expect(result.isError).toBe(true);
      expect(requests).toHaveLength(0);
    });

    it('preserves selected values and identifies absent paths without default metrics', async () => {
      serve([
        {
          ...school(),
          'custom.null': null,
          'custom.zero': 0,
          'custom.false': false,
          'custom.empty': '',
          'custom.tree': { rows: [{ values: [null, 0, false, ''] }] },
        },
      ]);
      const result = await runToolContract(getSchoolTool, {
        id: 236948,
        fields: 'custom.null,custom.zero,custom.false,custom.empty,custom.tree,custom.absent',
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        schools: [
          {
            id: 236948,
            name: 'Test University',
            selected_fields: {
              'custom.null': null,
              'custom.zero': 0,
              'custom.false': false,
              'custom.empty': '',
              'custom.tree': { rows: [{ values: [null, 0, false, ''] }] },
            },
            absent_fields: ['custom.absent'],
          },
        ],
      });
      expect(requests[0]!.searchParams.get('fields')).toContain('id,school.name');
      expect(textOf(result)).toContain('**custom.null:** `null`');
      expect(textOf(result)).toContain('**custom.zero:** `0`');
      expect(textOf(result)).toContain('**custom.false:** `false`');
      expect(textOf(result)).toContain('**custom.empty:** `""`');
      expect(textOf(result)).toContain('[null,0,false,""]');
      expect(textOf(result)).not.toContain('Not available');
    });

    it('preserves requested program leaves returned in the provider parent array', async () => {
      serve([
        school([
          { code: '1107', earnings: { highest: { '1_yr': { overall_median_earnings: 101710 } } } },
          { code: '1107', earnings: { highest: { '1_yr': { overall_median_earnings: null } } } },
          { code: '1108' },
        ]),
      ]);
      const codePath = 'latest.programs.cip_4_digit.code';
      const earningsPath =
        'latest.programs.cip_4_digit.earnings.highest.1_yr.overall_median_earnings';
      const absentPath = 'latest.programs.cip_4_digit.nonexistent';
      const result = await runToolContract(getSchoolTool, {
        id: 236948,
        fields: [codePath, earningsPath, absentPath].join(','),
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        schools: [
          {
            selected_fields: {
              'latest.programs.cip_4_digit': [
                {
                  code: '1107',
                  earnings: { highest: { '1_yr': { overall_median_earnings: 101710 } } },
                },
                {
                  code: '1107',
                  earnings: { highest: { '1_yr': { overall_median_earnings: null } } },
                },
                { code: '1108' },
              ],
            },
            absent_fields: [absentPath],
          },
        ],
      });
      const selected = (
        result.structuredContent as { schools: { selected_fields: Record<string, unknown> }[] }
      ).schools[0]!.selected_fields;
      expect(textOf(result)).toContain(
        `**latest.programs.cip_4_digit:** \`${JSON.stringify(selected['latest.programs.cip_4_digit'])}\``,
      );
      expect(Object.keys(selected)).toEqual(['latest.programs.cip_4_digit']);
    });

    it.each([1, 0, null, undefined])('maps the actual HBCU provider field (%s)', async (flag) => {
      serve([
        {
          ...school(),
          ...(flag === undefined ? {} : { 'school.minority_serving.historically_black': flag }),
        },
      ]);
      const result = await runToolContract(getSchoolTool, { id: 236948 });
      const row = (result.structuredContent as { schools: Record<string, unknown>[] }).schools[0]!;
      if (flag == null) expect(row).not.toHaveProperty('hbcu');
      else {
        expect(row.hbcu).toBe(flag === 1);
        expect(textOf(result)).toContain(`**HBCU:** ${flag === 1 ? 'Yes' : 'No'}`);
      }
      expect(requests[0]!.searchParams.get('fields')).toContain(
        'school.minority_serving.historically_black',
      );
    });
    it('preserves the captured Howard and Washington HBCU provider records', async () => {
      serve([
        {
          id: 131520,
          'school.name': 'Howard University',
          'school.minority_serving.historically_black': 1,
        },
        {
          id: 236948,
          'school.name': 'University of Washington-Seattle Campus',
          'school.minority_serving.historically_black': 0,
        },
      ]);
      const result = await runToolContract(getSchoolTool, { id: [131520, 236948] });
      expect(result.structuredContent).toMatchObject({
        schools: [
          { id: 131520, name: 'Howard University', hbcu: true },
          { id: 236948, name: 'University of Washington-Seattle Campus', hbcu: false },
        ],
      });
      expect(textOf(result)).toContain('**HBCU:** Yes');
      expect(textOf(result)).toContain('**HBCU:** No');
    });

    it('deduplicates normalized IDs before capping and separates unprocessed IDs', async () => {
      serve([school()]);
      const ids = [236948, ' 0236948 ', ...Array.from({ length: 100 }, (_, i) => 1000 + i)];
      const result = await runToolContract(getSchoolTool, { id: ids });
      expect(result.structuredContent).toMatchObject({
        total_requested: 101,
        total_found: 1,
        unprocessed_ids: [1099],
        missing_ids: Array.from({ length: 99 }, (_, i) => 1000 + i),
      });
      expect(requests[0]!.searchParams.get('id')!.split(',')).toHaveLength(100);
      expect(requests[0]!.searchParams.get('id')).not.toContain('1099');
      expect(textOf(result)).toContain('Unprocessed');
    });

    it.each([
      [listFieldsTool, 'school.name'],
      [lookupCipTool, '11.07'],
    ] as const)(
      'counts before slicing and preserves exact-limit guidance for $0.name',
      async (tool, query) => {
        const result = await runToolContract(tool, { query, limit: 1 });
        expect(result.structuredContent).toMatchObject({ totalMatches: 1, truncated: false });
      },
    );

    it('rejects invalid geographic relationships without fetching', async () => {
      serve([]);
      const result = await runToolContract(searchSchoolsTool, { distance: '5mi' });
      expect(result.isError).toBe(true);
      expect(requests).toHaveLength(0);
    });

    it('classifies permanent provider validation once with actionable recovery', async () => {
      vi.useFakeTimers();
      let calls = 0;
      api.route({
        match: endpoint,
        respond: () => {
          calls++;
          return Response.json({ errors: [{ message: 'Invalid ZIP' }] }, { status: 400 });
        },
      });
      const pending = runToolContract(searchSchoolsTool, {});
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(result.structuredContent).toMatchObject({
        error: {
          code: JsonRpcErrorCode.InvalidParams,
          data: {
            reason: 'api_invalid_params',
            status: 400,
            recovery: { hint: expect.stringContaining('Check ZIP and distance filters') },
          },
        },
      });
      expect(textOf(result)).toContain('Check ZIP and distance filters');
      expect(textOf(result)).toContain('Invalid ZIP');
      expect(result.structuredContent).not.toHaveProperty('error.data.body');
      expect(result.structuredContent).not.toHaveProperty('error.data.responseBody');
      expect(textOf(result)).not.toContain('SCORECARD_API_KEY');
      expect(calls).toBe(1);
    });

    it('echoes normalized filters and distinguishes exhausted school pages', async () => {
      serve([], { total: 2, page: 2, per_page: 1 });
      const result = await runToolContract(searchSchoolsTool, {
        state: 'wa',
        page: 2,
        per_page: 1,
      });
      expect(result.structuredContent).toMatchObject({
        query: { state: 'WA', page: 2, per_page: 1 },
        notice: expect.stringContaining('exhausted'),
      });
      expect(textOf(result)).toContain('WA');
      expect(textOf(result)).not.toContain('No schools matched');
    });
    it('echoes replayable normalized range bounds', async () => {
      serve([]);
      const result = await runToolContract(searchSchoolsTool, {
        size_range: { min: 100, max: 10 },
        acceptance_rate_range: { min: 0.9, max: 0.1 },
      });
      const query = (result.structuredContent as { query: Record<string, unknown> }).query;
      expect(query).toMatchObject({
        size_range: { min: 10, max: 100 },
        acceptance_rate_range: { min: 0.1, max: 0.9 },
      });
      expect(searchSchoolsTool.input.safeParse(query).success).toBe(true);
      const replay = await runToolContract(searchSchoolsTool, query);
      expect(replay.isError).toBeFalsy();
      expect(requests[1]!.searchParams.toString()).toBe(requests[0]!.searchParams.toString());
    });
  });

  describe('characterization', () => {
    it('rejects empty IDs semantically without fetching, through service and tool', async () => {
      serve([]);
      expect(() =>
        getScorecardService().getSchoolProfiles([], undefined, createMockContext()),
      ).toThrow(expect.objectContaining({ code: JsonRpcErrorCode.ValidationError }));
      const result = await runToolContract(getSchoolTool, { id: [] });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: -32007,
          message: 'No school IDs provided.',
          data: {
            reason: 'api_validation',
            recovery: {
              hint: 'Check selectors and required IDs before retrying the request.',
            },
          },
        },
      });
      expect(textOf(result)).toContain('No school IDs provided.');
      expect(requests).toHaveLength(0);
    });

    it('keeps nonempty unmatched IDs on the not_found path', async () => {
      serve([]);
      const result = await runToolContract(getSchoolTool, { id: 999999 });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.NotFound, data: { reason: 'not_found' } },
      });
      expect(textOf(result)).toContain('Search for valid school IDs');
      expect(requests).toHaveLength(1);
    });

    it('preserves program ordering and missing values on both tool surfaces and resource JSON', async () => {
      serve([school([program(null), program(70000), program(0)])]);
      const result = await runToolContract(getProgramsTool, { id: 236948 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        total: 3,
        suppressed_count: 0,
        unavailable_count: 1,
        programs: [
          {
            code: '1107',
            credential_level: "Bachelor's",
            earnings_1yr_median: 70000,
            suppressed: false,
          },
          { earnings_1yr_median: 0, suppressed: false },
          { suppressed: false, earnings_availability: 'unavailable' },
        ],
      });
      expect(textOf(result)).toContain('$70,000');
      expect(textOf(result)).toContain('$0');
      expect(textOf(result)).toContain('Suppressed');
      const resource = await programsResource.handler(
        { id: '236948' },
        createMockContext({ errors: programsResource.errors }),
      );
      expect(resource).toMatchObject({
        total: 3,
        programs: [
          { earnings_1yr_median: null, median_debt: null },
          { earnings_1yr_median: 70000, median_debt: null },
          { earnings_1yr_median: 0, median_debt: null },
        ],
      });
    });

    it.each([429, 503])('retries HTTP %i and recovers on the next response', async (status) => {
      vi.useFakeTimers();
      let calls = 0;
      api.route({
        match: endpoint,
        respond: () =>
          ++calls === 1
            ? new Response('unavailable', { status })
            : Response.json({ metadata: { total: 1, page: 0, per_page: 1 }, results: [school()] }),
      });
      const pending = runToolContract(getSchoolTool, { id: 236948 });
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(calls).toBe(2);
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ total_found: 1, schools: [{ id: 236948 }] });
      expect(textOf(result)).toContain('Test University');
    });

    it.each([searchSchoolsTool, searchProgramsTool])(
      'keeps school page metadata for $name',
      async (tool) => {
        serve([school([program(), program(null)])], { total: 8, page: 1, per_page: 2 });
        const result = await runToolContract(tool, { page: 1, per_page: 2 });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          total: 8,
          page: 1,
          per_page: 2,
          totalCount: 8,
          shown: tool === searchProgramsTool ? 2 : 1,
          cap: tool === searchProgramsTool ? 20 : 2,
          ...(tool === searchProgramsTool && { schools_shown: 1 }),
        });
        expect(textOf(result)).toContain(
          tool === searchProgramsTool ? 'Program rows: 2' : '**shown:** 1',
        );
        expect(textOf(result)).toContain('**8 total**');
      },
    );
  });

  describe('program metrics', () => {
    it.each([0, 16118])(
      'maps real nested metrics including zero (%i) on every consumption path',
      async (value) => {
        serve([
          school([
            {
              ...program(),
              debt: {
                staff_grad_plus: {
                  all: { all_inst: { median: value }, eval_inst: { median: 999 } },
                },
              },
              counts: { ipeds_awards1: value, ipeds_awards2: value + 1 },
              earnings: {
                highest: {
                  '1_yr': {
                    overall_median_earnings: 70000,
                    working_not_enrolled: { overall_count: value },
                  },
                },
              },
            },
          ]),
        ]);
        const metrics = {
          median_debt: value,
          ipeds_awards_year1: value,
          ipeds_awards_year2: value + 1,
        };
        for (const [tool, input] of [
          [getProgramsTool, { id: 236948 }],
          [searchProgramsTool, {}],
        ] as const) {
          const result = await runToolContract(tool, input);
          expect(result.isError).toBeFalsy();
          expect(result.structuredContent).toMatchObject({ programs: [metrics] });
          const row = (result.structuredContent as { programs: Record<string, unknown>[] })
            .programs[0]!;
          expect(row).not.toHaveProperty('enrollment');
          const text = textOf(result);
          expect(text).toContain(`$${value.toLocaleString()}`);
          expect(text).toContain(`IPEDS Awards (debt cohort year 1): ${value.toLocaleString()}`);
          expect(text).toContain(
            `IPEDS Awards (debt cohort year 2): ${(value + 1).toLocaleString()}`,
          );
          expect(text).toContain('Stafford/Grad PLUS');
          expect(text).not.toContain('Enrollment:');
          if (tool === getProgramsTool) {
            expect(row.earnings_count).toBe(value);
            expect(text).toContain(
              `Legacy highest-credential 1-year earnings: $70,000 (available) | Population count: ${value.toLocaleString('en-US')} (available)`,
            );
          }
        }
        const resource = await programsResource.handler(
          { id: '236948' },
          createMockContext({ errors: programsResource.errors }),
        );
        expect(resource).toMatchObject({ programs: [metrics] });
        expect(JSON.stringify(resource)).not.toContain('"enrollment":');
      },
    );

    it.each(['omitted', 'null'] as const)(
      'preserves %s program metrics as unknown',
      async (kind) => {
        serve([
          school([
            {
              ...program(null),
              ...(kind === 'null'
                ? {
                    debt: { staff_grad_plus: { all: { all_inst: { median: null } } } },
                    counts: { ipeds_awards1: null, ipeds_awards2: null },
                    earnings: {
                      highest: {
                        '1_yr': {
                          overall_median_earnings: null,
                          working_not_enrolled: { overall_count: null },
                        },
                      },
                    },
                  }
                : {}),
            },
          ]),
        ]);
        for (const [tool, input] of [
          [getProgramsTool, { id: 236948 }],
          [searchProgramsTool, {}],
        ] as const) {
          const result = await runToolContract(tool, input);
          expect(result.isError).toBeFalsy();
          const row = (result.structuredContent as { programs: Record<string, unknown>[] })
            .programs[0]!;
          for (const key of [
            'median_debt',
            'ipeds_awards_year1',
            'ipeds_awards_year2',
            'earnings_count',
            'enrollment',
          ]) {
            expect(row).not.toHaveProperty(key);
          }
          expect(textOf(result)).not.toContain('IPEDS Awards');
        }
        const resource = await programsResource.handler(
          { id: '236948' },
          createMockContext({ errors: programsResource.errors }),
        );
        expect(resource).toMatchObject({
          programs: [{ median_debt: null, ipeds_awards_year1: null, ipeds_awards_year2: null }],
        });
      },
    );

    it.each([
      {
        min: undefined,
        max: undefined,
        expected: ['above', 'equal', 'below', 'zero', 'null', 'missing'],
      },
      { min: 50000, max: undefined, expected: ['above', 'equal'] },
      { min: 0, max: undefined, expected: ['above', 'equal', 'below', 'zero'] },
      { min: undefined, max: 20000, expected: ['equal', 'below', 'zero'] },
      { min: undefined, max: 0, expected: ['zero'] },
      { min: 50000, max: 20000, expected: ['equal'] },
      { min: 999999, max: undefined, expected: [] },
    ])(
      'filters local rows at inclusive boundaries: min=$min max=$max',
      async ({ min, max, expected }) => {
        const rows = [
          ['above', 60000, 20001],
          ['equal', 50000, 20000],
          ['below', 49999, 19999],
          ['zero', 0, 0],
          ['null', null, null],
          ['missing', undefined, undefined],
        ] as const;
        serve(
          [
            school(
              rows.map(([title, earnings, debt]) => ({
                ...program(),
                title,
                ...(earnings === undefined
                  ? { earnings: {} }
                  : {
                      earnings: {
                        highest: { '1_yr': { overall_median_earnings: earnings } },
                        '1_yr': { overall_median_earnings: earnings },
                      },
                    }),
                ...(debt === undefined
                  ? {}
                  : { debt: { staff_grad_plus: { all: { all_inst: { median: debt } } } } }),
              })),
            ),
          ],
          { total: 4, page: 0, per_page: 1 },
        );
        const result = await runToolContract(searchProgramsTool, {
          cip_code: '11.07',
          credential_level: 3,
          min_earnings: min,
          max_debt: max,
          per_page: 1,
        });
        expect(result.isError).toBeFalsy();
        const data = result.structuredContent as {
          programs: { program_title: string }[];
          notice?: string;
        };
        expect(data.programs.map((p) => p.program_title)).toEqual(expected);
        expect(result.structuredContent).toMatchObject({
          total: 4,
          totalCount: 4,
          schools_shown: 1,
          shown: expected.length,
          cap: 20,
          truncated: true,
        });
        const params = requests[0]!.searchParams;
        expect(params.get('latest.programs.cip_4_digit.code')).toBe('1107');
        expect(
          params.has(
            'latest.programs.cip_4_digit.earnings.highest.1_yr.overall_median_earnings__range',
          ),
        ).toBe(false);
        expect(
          params.get('latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.median__range'),
        ).toBe(max === undefined ? null : max === 0 ? '..0.0' : `..${max}`);
        expect(params.has('latest.programs.cip_4_digit.debt.median_debt__range')).toBe(false);
        for (const title of expected) expect(textOf(result)).toContain(`— ${title}`);
        if (expected.length === 0) expect(textOf(result)).toContain('No programs matched');
      },
    );

    it.each([3, 5, 99, undefined])(
      'uses the row debt series at credential %s',
      async (credential_level) => {
        const row = (title: string, level: number, all: unknown, at: unknown) => ({
          ...program(),
          title,
          credential: { level },
          debt: {
            staff_grad_plus: { all: { all_inst: { median: all }, eval_inst: { median: at } } },
          },
        });
        serve(
          [
            school([
              row('Bachelor at limit', 3, 100, 500),
              row('Graduate zero', 5, null, 0),
              row('Graduate above limit', 5, 0, 101),
              row('Graduate suppressed', 5, 0, 'PrivacySuppressed'),
              row('Non-credential match', 99, 0, 500),
              row('Bachelor suppressed', 3, 'PS', 0),
            ]),
          ],
          { total: 4, page: 0, per_page: 1 },
        );
        const result = await runToolContract(searchProgramsTool, {
          cip_code: '11.07',
          credential_level,
          max_debt: 100,
          per_page: 1,
        });
        const params = requests[0]!.searchParams;
        const base = 'latest.programs.cip_4_digit.debt.staff_grad_plus.all';
        expect(params.get(`${base}.eval_inst.median__range`)).toBe(
          credential_level === 5 ? '..100' : null,
        );
        expect(params.get(`${base}.all_inst.median__range`)).toBe(
          credential_level === 3 || credential_level === 99 ? '..100' : null,
        );
        const expected = [
          { title: 'Bachelor at limit', level: 3, debt: { median_debt: 100 } },
          { title: 'Graduate zero', level: 5, debt: { median_debt_at_institution: 0 } },
          { title: 'Non-credential match', level: 99, debt: { median_debt: 0 } },
        ].filter(({ level }) => credential_level === undefined || level === credential_level);
        expect(result.structuredContent).toMatchObject({
          programs: expected.map(({ title, debt }) => ({ program_title: title, ...debt })),
          total: 4,
          next: { page: 1, offset: 0 },
        });
        const rendered = textOf(result);
        for (const { title } of expected) expect(rendered).toContain(title);
        if (credential_level === 5 || credential_level === undefined)
          expect(rendered).toContain('debt disbursed at this institution: $0');
        if (credential_level === undefined) {
          expect(result.structuredContent).toMatchObject({
            notice: expect.stringContaining('School totals are before the debt filter'),
          });
          expect(rendered).toContain('School totals are before the debt filter');
        }
      },
    );

    it('keeps school continuation when mixed credentials have no qualifying debt', async () => {
      serve([school([program()])], { total: 3, page: 1, per_page: 1 });
      const result = await runToolContract(searchProgramsTool, {
        max_debt: -1,
        page: 1,
        per_page: 1,
      });
      expect(result.structuredContent).toMatchObject({
        total: 3,
        shown: 0,
        next: { page: 2, offset: 0 },
        query: { max_debt: 0 },
      });
      expect(textOf(result)).toContain('Request page 2 with offset 0');
      expect(textOf(result)).toContain('max_debt normalized to $0 (requested -1).');
    });

    it('returns national earnings separately from the school earnings used to filter', async () => {
      serve([
        school([
          {
            ...program(86200),
            earnings: {
              '1_yr': {
                overall_median_earnings: 86200,
                overall_median_earnings_national: 80182,
                overall_p25_earnings_national: 53663,
                overall_p75_earnings_national: 106060,
                working_not_enrolled: { overall_count_national: 35263 },
              },
              '4_yr': { overall_median_earnings_national: 'PS' },
            },
          },
        ]),
      ]);
      const result = await runToolContract(searchProgramsTool, { min_earnings: 85000 });
      expect(result.structuredContent).toMatchObject({
        shown: 1,
        programs: [
          {
            completion_1yr_median: 86200,
            completion_1yr_national: { median: 80182, p25: 53663, p75: 106060, count: 35263 },
            completion_4yr_national: {
              availability: { median: 'privacy_suppressed', p25: 'unavailable' },
            },
          },
        ],
      });
      expect(textOf(result)).toContain('80,182');
      expect(textOf(result)).toContain('35,263');
    });

    it('publishes real program paths and supported sort flags', () => {
      const paths = FIELD_CATALOG.map((field) => field.path);
      for (const suffix of [
        'credential.level',
        'debt.staff_grad_plus.all.all_inst.median',
        'earnings.highest.1_yr.working_not_enrolled.overall_count',
        'counts.ipeds_awards1',
        'counts.ipeds_awards2',
      ]) {
        expect(paths).toContain(`latest.programs.cip_4_digit.${suffix}`);
      }
      expect(paths).not.toContain('latest.programs.cip_4_digit.counts.ipeds_enrollment');
      expect(
        FIELD_CATALOG.find((f) => f.path === 'latest.earnings.6_yrs_after_entry.median')?.sortable,
      ).toBe(false);
      expect(
        FIELD_CATALOG.find((f) => f.path === 'latest.cost.avg_net_price.overall')?.sortable,
      ).toBe(true);
    });
  });

  describe('program geography', () => {
    it('keeps geographic filters and the CIP and credential pair on each continuation', async () => {
      const rows = [
        { ...program(80000), title: 'First' },
        { ...program(90000), title: 'Second' },
      ];
      api.route({
        match: endpoint,
        respond: (request) => {
          const url = new URL(request.url);
          requests.push(url);
          const page = Number(url.searchParams.get('page'));
          return Response.json({
            metadata: { total: 2, page, per_page: 1 },
            results: page === 0 ? [school(rows)] : [school([rows[0]!])],
          });
        },
      });
      const selectors = {
        zip: ' 98105-1234 ',
        distance: ' 5.5KM ',
        state: ' wa, wa ',
        cip_code: '11.07',
        credential_level: 3,
        per_page: 1,
        limit: 1,
      };
      for (const [page, offset, next, title] of [
        [0, 0, { page: 0, offset: 1 }, 'Second'],
        [0, 1, { page: 1, offset: 0 }, 'First'],
        [1, 0, null, 'First'],
        [1, 2, null, undefined],
      ] as const) {
        const result = await runToolContract(searchProgramsTool, { ...selectors, page, offset });
        expect(result.structuredContent).toMatchObject({
          total: 2,
          page,
          offset,
          next,
          programs: title ? [{ program_title: title }] : [],
          query: { zip: '98105-1234', distance: '5.5km', page, offset },
        });
        const rendered = textOf(result);
        expect(rendered).toContain('"zip":"98105-1234"');
        expect(rendered).toContain('"distance":"5.5km"');
        expect(rendered).toContain(
          next ? `Continuation: page ${next.page}, offset ${next.offset}` : 'Continuation: null',
        );
        if (!title) expect(rendered).toContain('program offset is exhausted');
        const params = requests.at(-1)!.searchParams;
        expect(params.get('zip')).toBe('98105-1234');
        expect(params.get('distance')).toBe('5.5km');
        expect(params.get('school.state')).toBe('WA');
        expect(params.get('latest.programs.cip_4_digit.code')).toBe('1107');
        expect(params.get('latest.programs.cip_4_digit.credential.level')).toBe('3');
        expect(params.get('page')).toBe(String(page));
      }
      expect(requests).toHaveLength(4);
    });

    it.each([undefined, '  ', '0mi', '.5', '1km'])(
      'preserves supported radii %s with ZIP',
      async (distance) => {
        serve([]);
        const result = await runToolContract(searchProgramsTool, { zip: '98105', distance });
        expect(result.structuredContent).toMatchObject({ total: 0, query: { zip: '98105' } });
        expect(requests[0]!.searchParams.get('zip')).toBe('98105');
        expect(requests[0]!.searchParams.get('distance')).toBe(distance?.trim() || null);
      },
    );

    it.each([
      { distance: '1mi' },
      { distance: '1mi', zip: ' ' },
      { zip: '981' },
      { zip: '98105', distance: '-1mi' },
      { zip: '98105', distance: '1zz' },
    ])('rejects invalid program geography %j before fetching', async (input) => {
      serve([]);
      const result = await runToolContract(searchProgramsTool, input);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: JsonRpcErrorCode.ValidationError,
          data: {
            reason: 'api_validation',
            recovery: { hint: expect.any(String) },
          },
        },
      });
      expect(textOf(result)).toContain('reason api_validation');
      expect(requests).toHaveLength(0);
    });
  });

  describe('pagination and notices', () => {
    const pages = [
      { label: 'first with more', total: 5, page: 0, per_page: 2, count: 2, more: true },
      { label: 'second with more', total: 5, page: 1, per_page: 2, count: 2, more: true },
      { label: 'full final', total: 4, page: 1, per_page: 2, count: 2, more: false },
      { label: 'short final', total: 5, page: 2, per_page: 2, count: 1, more: false },
      { label: 'empty', total: 0, page: 0, per_page: 2, count: 0, more: false },
      { label: 'past end', total: 4, page: 2, per_page: 2, count: 0, more: false },
      { label: 'full first final', total: 2, page: 0, per_page: 2, count: 2, more: false },
    ];
    for (const tool of [searchSchoolsTool, searchProgramsTool]) {
      it.each(pages)(`${tool.name}: $label`, async ({ total, page, per_page, count, more }) => {
        serve(
          Array.from({ length: count }, () => school([program(), program(null), program(0)])),
          { total, page, per_page },
        );
        const result = await runToolContract(tool, { page, per_page });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          total,
          page,
          per_page,
          totalCount: total,
          shown: tool === searchProgramsTool ? count * 3 : count,
          cap: tool === searchProgramsTool ? 20 : per_page,
          ...(tool === searchProgramsTool && { schools_shown: count }),
          truncated: more,
        });
        const text = textOf(result);
        expect(text).toContain(`**truncated:** ${more}`);
        expect(text).toContain(
          tool === searchProgramsTool ? `Program rows: ${count * 3}` : `**shown:** ${count}`,
        );
        expect(text).toContain(`**cap:** ${tool === searchProgramsTool ? 20 : per_page}`);
        if (more) {
          expect(text).toContain(`Request page ${page + 1}`);
          expect(text.match(/Request page/g)).toHaveLength(1);
        } else {
          expect(text).not.toContain('Request page');
        }
        if (count === 0)
          expect(text).toContain(total > 0 ? 'page is exhausted' : 'No schools matched');
      });
    }

    it.each([
      { mode: 'unavailable', rows: [program(null)], hint: 'unavailable with unknown cause' },
      { mode: 'empty', rows: [program()], hint: 'No programs matched' },
    ])(
      'composes $mode guidance once with continuation and keeps it at exhaustion',
      async ({ mode, rows, hint }) => {
        let page = 0;
        api.route({
          match: endpoint,
          respond: () =>
            Response.json({ metadata: { total: 2, page, per_page: 1 }, results: [school(rows)] }),
        });
        for (page = 0; page < 2; page++) {
          const result = await runToolContract(searchProgramsTool, {
            per_page: 1,
            page,
            ...(mode === 'empty' ? { program_name: 'does not match' } : {}),
          });
          expect(result.isError).toBeFalsy();
          const data = result.structuredContent as { notice: string };
          expect(data.notice).toContain(hint);
          const text = textOf(result);
          expect(text.split(hint)).toHaveLength(2);
          expect(result.structuredContent).toMatchObject({
            truncated: page === 0,
            shown: mode === 'empty' ? 0 : 1,
            schools_shown: 1,
            cap: 20,
            totalCount: 2,
          });
          if (page === 0) {
            expect(data.notice).toContain('Request page 1');
            expect(text.match(/Request page 1/g)).toHaveLength(1);
          } else {
            expect(data.notice).not.toContain('Request page');
            expect(text).not.toContain('Request page');
          }
        }
      },
    );
  });

  describe('authentication retry boundary', () => {
    it.each([
      { status: 401, body: {} },
      { status: 403, body: {} },
      { status: 200, body: { error: { code: 'API_KEY_MISSING', message: 'Missing key' } } },
      { status: 200, body: { error: { code: 'API_KEY_INVALID', message: 'Invalid key' } } },
      { status: 200, body: { errors: [{ error: 'API_KEY_INVALID', message: 'Invalid key' }] } },
      { status: 200, body: { errors: [{ error: 'API_KEY_MISSING', message: 'Missing key' }] } },
    ])('fails once without delay for $status $body', async ({ status, body }) => {
      vi.useFakeTimers();
      const started = Date.now();
      let calls = 0;
      api.route({
        match: endpoint,
        respond: () => {
          calls++;
          return Response.json(body, { status });
        },
      });
      const pending = runToolContract(getSchoolTool, { id: 236948 });
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: status === 403 ? JsonRpcErrorCode.Forbidden : JsonRpcErrorCode.Unauthorized,
          data: {
            reason: status === 403 ? 'api_forbidden' : 'api_unauthorized',
            retryable: false,
            recovery: { hint: expect.stringContaining('SCORECARD_API_KEY') },
          },
        },
      });
      expect(textOf(result)).toContain('SCORECARD_API_KEY');
      expect(textOf(result)).toContain('not retryable');
      expect(calls).toBe(1);
      expect(Date.now()).toBe(started);
    });
    it.each([429, 503])('still exhausts transient HTTP %i retries', async (status) => {
      vi.useFakeTimers();
      let calls = 0;
      api.route({
        match: endpoint,
        respond: () => {
          calls++;
          return new Response('unavailable', { status });
        },
      });
      const pending = runToolContract(getSchoolTool, { id: 236948 });
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: status === 429 ? JsonRpcErrorCode.RateLimited : JsonRpcErrorCode.ServiceUnavailable,
          data: { reason: status === 429 ? 'api_rate_limited' : 'api_error', retryAttempts: 4 },
        },
      });
      expect(calls).toBe(4);
      expect(textOf(result).toLowerCase()).toContain('retry');
    });
  });

  describe('school sorting and single-sex flags', () => {
    it.each([
      ['Texas A&M', 'Texas A & M', 228723],
      ['North Carolina A&T', 'North Carolina A & T', 199102],
    ])(
      'searches for %s with provider-compatible ampersand spacing',
      async (query, effective, id) => {
        api.route({
          match: endpoint,
          respond: (request) => {
            const url = new URL(request.url);
            requests.push(url);
            const matched = url.searchParams.get('school.name') === effective;
            return Response.json({
              metadata: { total: matched ? 2 : 0, page: 0, per_page: 1 },
              results: matched ? [{ ...school(), id }] : [],
            });
          },
        });
        const result = await runToolContract(searchSchoolsTool, {
          query,
          state: ' WA ',
          per_page: 1,
        });
        expect(requests).toHaveLength(1);
        expect(requests[0]!.searchParams.get('school.state')).toBe('WA');
        expect(result.structuredContent).toMatchObject({
          schools: [{ id }],
          query: { query: effective },
          total: 2,
          truncated: true,
        });
        expect(textOf(result)).toContain(`"query":${JSON.stringify(effective)}`);
        expect(textOf(result)).toContain('Request page 1');
      },
    );

    it('uses decimal zero for every closed zero school upper endpoint', async () => {
      serve([school()]);
      const result = await runToolContract(searchSchoolsTool, {
        max_net_price: 0,
        size_range: { min: 0, max: 0 },
        acceptance_rate_range: { min: 0, max: 0 },
        min_completion_rate: 0,
      });
      const params = requests[0]!.searchParams;
      expect(params.get('latest.cost.avg_net_price.overall__range')).toBe('..0.0');
      expect(params.get('latest.student.size__range')).toBe('0..0.0');
      expect(params.get('latest.admissions.admission_rate.overall__range')).toBe('0..0.0');
      expect(params.get('latest.completion.rate_suppressed.overall__range')).toBe('0..');
      expect(result.structuredContent).toMatchObject({
        shown: 1,
        query: { max_net_price: 0, size_range: { min: 0, max: 0 } },
      });
      expect(textOf(result)).toContain('"max_net_price":0');
    });

    it('serializes combined zero program ceilings while keeping numeric query and notices', async () => {
      serve([]);
      const result = await runToolContract(searchProgramsTool, {
        credential_level: 3,
        max_net_price: -1,
        max_debt: 0,
      });
      const params = requests[0]!.searchParams;
      expect(params.get('latest.cost.avg_net_price.overall__range')).toBe('..0.0');
      expect(
        params.get('latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.median__range'),
      ).toBe('..0.0');
      expect(result.structuredContent).toMatchObject({
        total: 0,
        query: { max_net_price: 0, max_debt: 0 },
        notice: expect.stringContaining('max_net_price normalized to $0 (requested -1).'),
      });
      expect(textOf(result)).toContain('"max_debt":0');
      expect(textOf(result)).toContain('No schools matched');
    });

    it.each([
      { page: 0, total: 2, count: 1, more: true },
      { page: 1, total: 2, count: 1, more: false },
      { page: 2, total: 2, count: 0, more: false },
      { page: 0, total: 0, count: 0, more: false },
    ])(
      'forwards combined school filters for page $page, total $total',
      async ({ page, total, count, more }) => {
        const filters = {
          max_net_price: 0,
          min_completion_rate: 0,
          hbcu: false,
          operating: false,
          locale: 'city',
        } as const;
        serve(count ? [{ ...school(), id: page + 1, 'school.operating': 0 }] : [], {
          total,
          page,
          per_page: 1,
        });
        const result = await runToolContract(searchSchoolsTool, { ...filters, page, per_page: 1 });
        expect(requests).toHaveLength(1);
        const params = requests[0]!.searchParams;
        expect(params.get('latest.cost.avg_net_price.overall__range')).toBe('..0.0');
        expect(params.get('latest.completion.rate_suppressed.overall__range')).toBe('0..');
        expect(params.get('school.minority_serving.historically_black')).toBe('0');
        expect(params.get('school.operating')).toBe('0');
        expect(params.get('school.locale__range')).toBe('11..13');
        expect(params.get('page')).toBe(String(page));
        expect(params.get('fields')?.split(',')).toContain('school.operating');
        expect(result.structuredContent).toMatchObject({
          total,
          page,
          shown: count,
          cap: 1,
          truncated: more,
          query: filters,
        });
        for (const [key, value] of Object.entries(filters))
          expect(textOf(result)).toContain(`"${key}":${JSON.stringify(value)}`);
        if (more) expect(textOf(result)).toContain('Request page 1');
        if (count === 0)
          expect(textOf(result)).toContain(total ? 'page is exhausted' : 'No schools matched');
      },
    );

    it.each([
      ['city', '11..13'],
      ['suburb', '21..23'],
      ['town', '31..33'],
      ['rural', '41..43'],
    ] as const)('encodes the %s locale group', async (locale, range) => {
      serve([]);
      await runToolContract(searchSchoolsTool, {
        locale,
        hbcu: true,
        operating: true,
        max_net_price: 15000.5,
        min_completion_rate: 0.8,
      });
      const params = requests[0]!.searchParams;
      expect(params.get('school.locale__range')).toBe(range);
      expect(params.get('school.minority_serving.historically_black')).toBe('1');
      expect(params.get('school.operating')).toBe('1');
      expect(params.get('latest.cost.avg_net_price.overall__range')).toBe('..15000.5');
      expect(params.get('latest.completion.rate_suppressed.overall__range')).toBe('0.8..');
    });

    it('clamps negative net price with an echoed selector and a notice alongside empty recovery', async () => {
      serve([]);
      const result = await runToolContract(searchSchoolsTool, { max_net_price: -1 });
      expect(requests[0]!.searchParams.get('latest.cost.avg_net_price.overall__range')).toBe(
        '..0.0',
      );
      expect(result.structuredContent).toMatchObject({
        query: { max_net_price: 0 },
        notice: expect.stringMatching(/max_net_price.*0.*No schools matched/),
      });
      expect(textOf(result)).toContain('"max_net_price":0');
      expect(textOf(result)).toContain('No schools matched');
    });

    it.each([
      [-1.5, '..0.0'],
      [15000.5, '..15000.5'],
    ])(
      'forwards program search net price %s as an inclusive ceiling',
      async (max_net_price, range) => {
        serve([]);
        const result = await runToolContract(searchProgramsTool, { max_net_price });
        expect(result.isError).toBeFalsy();
        expect(requests).toHaveLength(1);
        expect(requests[0]!.searchParams.get('latest.cost.avg_net_price.overall__range')).toBe(
          range,
        );
      },
    );

    it.each([
      { max_net_price: 'unknown' },
      { min_completion_rate: 1.01 },
      { min_completion_rate: -0.01 },
      { hbcu: 'yes' },
      { operating: 1 },
      { locale: 'metro' },
    ])('rejects invalid school filters without a provider request: %j', async (input) => {
      serve([]);
      const result = await runToolContract(searchSchoolsTool, input as never);
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.InvalidParams, data: { reason: 'invalid_arguments' } },
      });
      expect(textOf(result)).toContain('Invalid arguments');
      expect(requests).toHaveLength(0);
    });

    it('keeps default certification out of caller-selected field projections', async () => {
      serve([{ ...school(), 'school.operating': 1 }]);
      const result = await runToolContract(getSchoolTool, { id: 236948, fields: 'school.state' });
      expect(requests[0]!.searchParams.get('fields')?.split(',')).not.toContain('school.operating');
      const { schools } = result.structuredContent as { schools: unknown[] };
      expect(schools[0]).not.toHaveProperty('operating');
      expect(textOf(result)).not.toContain('Operating certification');
    });
    it.each(['asc', 'desc'])(
      'forwards a supported %s sort and preserves upstream order',
      async (direction) => {
        const prices = direction === 'asc' ? [1000, 2000] : [2000, 1000];
        serve(
          prices.map((price, i) => ({
            id: i + 1,
            'school.name': `School ${price}`,
            'latest.cost.avg_net_price.overall': price,
          })),
        );
        const sort = `latest.cost.avg_net_price.overall:${direction}`;
        const result = await runToolContract(searchSchoolsTool, { sort });
        expect(result.isError).toBeFalsy();
        expect(requests[0]!.searchParams.get('sort')).toBe(sort);
        expect(result.structuredContent).toMatchObject({
          schools: prices.map((price) => ({ net_price_overall: price })),
        });
        expect(textOf(result).indexOf(`School ${prices[0]}`)).toBeLessThan(
          textOf(result).indexOf(`School ${prices[1]}`),
        );
      },
    );
    it.each([
      ['men_only', true],
      ['men_only', false],
      ['men_only', undefined],
      ['women_only', true],
      ['women_only', false],
      ['women_only', undefined],
    ] as const)('forwards %s independently as tri-state (%s)', async (field, flag) => {
      serve([school()]);
      const result = await runToolContract(searchSchoolsTool, {
        [field]: flag,
      });
      expect(result.isError).toBeFalsy();
      expect(requests).toHaveLength(1);
      for (const key of ['school.men_only', 'school.women_only'])
        expect(requests[0]!.searchParams.get(key)).toBe(
          key !== `school.${field}` || flag === undefined ? null : flag ? '1' : '0',
        );
      expect(requests[0]!.searchParams.has('sort')).toBe(false);
    });
    it.each([1, 0, null, undefined])(
      'preserves known and unknown profile flags (%s)',
      async (flag) => {
        serve([
          {
            ...school(),
            'school.minority_serving.historically_black': 1,
            'latest.student.size': 42,
            ...(flag === undefined ? {} : { 'school.men_only': flag, 'school.women_only': flag }),
          },
        ]);
        const result = await runToolContract(getSchoolTool, { id: 236948 });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          schools: [{ hbcu: true, enrollment: 42 }],
        });
        const row = (result.structuredContent as { schools: Record<string, unknown>[] })
          .schools[0]!;
        const text = textOf(result);
        for (const [key, label] of [
          ['men_only', 'Men-only'],
          ['women_only', 'Women-only'],
        ]) {
          if (flag == null) {
            expect(row).not.toHaveProperty(key!);
            expect(text).not.toContain(`${label}:`);
          } else {
            expect(row[key!]).toBe(flag === 1);
            expect(text).toContain(`**${label}:** ${flag === 1 ? 'Yes' : 'No'}`);
          }
        }
      },
    );
    it.each([
      { sort: true },
      { men_only: 'perhaps' },
      { women_only: 2 },
      { per_page: 101 },
      { page: -1 },
    ])('rejects invalid search arguments without fetching: %j', async (input) => {
      serve([]);
      // Deliberately invalid wire values exercise runtime validation.
      // @ts-expect-error The contract helper otherwise requires schema-valid input types.
      const result = await runToolContract(searchSchoolsTool, input);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: { code: JsonRpcErrorCode.InvalidParams, data: { reason: 'invalid_arguments' } },
      });
      expect(textOf(result)).toContain('Invalid arguments');
      expect(requests).toHaveLength(0);
    });

    describe('Wave 1 & Wave 2 contracts (#68, #70, #71, #72, #73, #77, #79)', () => {
      it('emits name-only miss guidance ignoring default/explicit sort and blank filters, while keeping filter-removal notice (#68)', async () => {
        serve([], { total: 0, page: 0, per_page: 20 });
        const nameOnly = await runToolContract(searchSchoolsTool, {
          query: 'Univeristy of Michigan Ann Arbor',
          state: '  ',
        });
        expect(nameOnly.structuredContent).toMatchObject({
          notice: expect.stringMatching(/No school name matched.*spelling/i),
        });
        expect(textOf(nameOnly)).toContain('No school name matched');

        const withExplicitSort = await runToolContract(searchSchoolsTool, {
          query: 'Univeristy of Michigan',
          sort: 'latest.student.size:desc',
        });
        expect(withExplicitSort.structuredContent).toMatchObject({
          notice: expect.stringMatching(/No school name matched.*spelling/i),
        });

        const withActiveFilter = await runToolContract(searchSchoolsTool, {
          query: 'Michigan',
          state: 'WA',
        });
        expect(withActiveFilter.structuredContent).toMatchObject({
          notice: expect.stringContaining('No schools matched the applied filters'),
        });
      });

      it('keeps exhausted-page notice for name-only query when total > 0 (#68)', async () => {
        serve([], { total: 5, page: 2, per_page: 2 });
        const exhausted = await runToolContract(searchSchoolsTool, {
          query: 'Michigan',
          page: 2,
          per_page: 2,
        });
        expect(exhausted.structuredContent).toMatchObject({
          notice: expect.stringContaining('This school page is exhausted'),
        });
      });

      it('defaults sort to latest.student.size:desc on query searches without firing group-ordering notice, and fires it on explicit sort (#70, #71)', async () => {
        serve([school()]);
        const defaultSort = await runToolContract(searchSchoolsTool, { query: 'Texas A&M' });
        expect(requests[0]!.searchParams.get('sort')).toBe('latest.student.size:desc');
        expect(defaultSort.structuredContent).toMatchObject({
          query: { query: 'Texas A & M', sort: 'latest.student.size:desc' },
        });
        expect((defaultSort.structuredContent as { notice?: string }).notice ?? '').not.toContain(
          'name-match groups',
        );

        const explicitSort = await runToolContract(searchSchoolsTool, {
          query: 'Texas A&M',
          sort: 'latest.student.size:desc',
        });
        expect(explicitSort.structuredContent).toMatchObject({
          notice: expect.stringContaining('name-match groups'),
        });
        expect(textOf(explicitSort)).toContain('name-match groups');

        const noQuerySort = await runToolContract(searchSchoolsTool, {
          state: 'WA',
          sort: 'latest.student.size:desc',
        });
        expect((noQuerySort.structuredContent as { notice?: string }).notice ?? '').not.toContain(
          'name-match groups',
        );
      });

      it('normalizes punctuation/apostrophes and rejects punctuation-only queries before fetching (#72)', async () => {
        serve([school()]);
        const punct = await runToolContract(searchSchoolsTool, {
          query: 'University of Minnesota, "Twin Cities"*',
        });
        expect(requests[0]!.searchParams.get('school.name')).toBe(
          'University of Minnesota Twin Cities',
        );
        expect(punct.structuredContent).toMatchObject({
          query: { query: 'University of Minnesota Twin Cities' },
        });

        const hawaii = await runToolContract(searchSchoolsTool, {
          query: 'University of Hawai\u02BBi',
        });
        expect(requests[1]!.searchParams.get('school.name')).toBe('University of Hawaii');
        expect(hawaii.structuredContent).toMatchObject({
          query: { query: 'University of Hawaii' },
        });

        const kapiolani = await runToolContract(searchSchoolsTool, {
          query: 'Kapi\u02BBolani',
        });
        expect(requests[2]!.searchParams.get('school.name')).toBe('Kapiolani');
        expect(kapiolani.structuredContent).toMatchObject({
          query: { query: 'Kapiolani' },
        });

        const dyouville = await runToolContract(searchSchoolsTool, {
          query: 'D\u2019Youville',
        });
        expect(requests[3]!.searchParams.get('school.name')).toBe("D'Youville");
        expect(dyouville.isError).toBeFalsy();

        const curlyOnly = await runToolContract(searchSchoolsTool, {
          query: '\u201C\u201D',
        });
        expect(curlyOnly.isError).toBeFalsy();
        expect(requests[4]!.searchParams.get('school.name')).toBe('\u201C\u201D');

        const beforeInvalid = requests.length;
        for (const bad of [',"***"', '\u201C\u201D*']) {
          const invalid = await runToolContract(searchSchoolsTool, { query: bad });
          expect(invalid.isError).toBe(true);
          expect(invalid.structuredContent).toMatchObject({
            error: { code: JsonRpcErrorCode.ValidationError, data: { reason: 'api_validation' } },
          });
        }
        expect(requests.length).toBe(beforeInvalid);
      });

      it('retries standalone stop-words once on zero matches and echoes retried query (#72)', async () => {
        api.route({
          match: endpoint,
          respond: (request) => {
            const url = new URL(request.url);
            requests.push(url);
            const name = url.searchParams.get('school.name');
            const matched = name === 'Ohio State University';
            return Response.json({
              metadata: { total: matched ? 1 : 0, page: 0, per_page: 20 },
              results: matched ? [{ ...school(), 'school.name': 'Ohio State University' }] : [],
            });
          },
        });
        const retried = await runToolContract(searchSchoolsTool, {
          query: 'The Ohio State University',
        });
        expect(requests.map((u) => u.searchParams.get('school.name'))).toEqual([
          'The Ohio State University',
          'Ohio State University',
        ]);
        expect(retried.structuredContent).toMatchObject({
          total: 1,
          query: { query: 'Ohio State University' },
        });
        expect(textOf(retried)).toContain('"query":"Ohio State University"');
      });

      it('surfaces Scorecard 400 zip_not_found across search_schools and search_programs without leaking body (#79)', async () => {
        let calls = 0;
        api.route({
          match: endpoint,
          respond: () => {
            calls++;
            return Response.json(
              {
                errors: {
                  error: 'zip_not_found',
                  input: 'zip_code',
                  message: 'The ZIP code supplied is not included in our dataset.',
                },
              },
              { status: 400 },
            );
          },
        });
        for (const toolDef of [searchSchoolsTool, searchProgramsTool]) {
          calls = 0;
          const res = await runToolContract(toolDef, { zip: '99164' });
          expect(calls).toBe(1);
          expect(res.structuredContent).toMatchObject({
            error: {
              code: JsonRpcErrorCode.InvalidParams,
              message: expect.stringContaining('99164'),
              data: {
                reason: 'api_invalid_params',
                status: 400,
                retryable: false,
                recovery: { hint: expect.stringMatching(/nearby ZIP|state/i) },
              },
            },
          });
          expect(res.structuredContent).not.toHaveProperty('error.data.body');
          expect(res.structuredContent).not.toHaveProperty('error.data.responseBody');
        }
      });

      it('surfaces Scorecard 400 improper_parameter_format sort rejection naming caller sort (#79)', async () => {
        let calls = 0;
        api.route({
          match: endpoint,
          respond: () => {
            calls++;
            return Response.json(
              {
                errors: {
                  error: 'improper_parameter_format',
                  input: 'earnings_6_yrs_after_entry_median',
                  message:
                    "The input parameter 'earnings_6_yrs_after_entry_median' is not formatted correctly.",
                },
              },
              { status: 400 },
            );
          },
        });
        const badSort1 = await runToolContract(searchSchoolsTool, {
          state: 'WA',
          sort: 'latest.earnings.6_yrs_after_entry.median:desc',
        });
        expect(calls).toBe(1);
        expect(textOf(badSort1)).toContain('latest.earnings.6_yrs_after_entry.median:desc');
        expect(textOf(badSort1)).not.toContain('earnings_6_yrs_after_entry_median');
        expect(textOf(badSort1)).toContain('scorecard_list_fields');
        expect(badSort1.structuredContent).not.toHaveProperty('error.data.body');
      });

      it('surfaces Scorecard 400 unknown_column order-clause sort rejection naming caller sort (#79)', async () => {
        let calls = 0;
        api.route({
          match: endpoint,
          respond: () => {
            calls++;
            return Response.json(
              {
                error: {
                  error: 'unknown_column',
                  message: 'Only select columns are available for filtering.',
                  input: "Unknown column 'programs_cip_4_digit_code' in 'order clause'",
                },
              },
              { status: 400 },
            );
          },
        });
        const badSort2 = await runToolContract(searchSchoolsTool, {
          state: 'WA',
          sort: 'latest.programs.cip_4_digit.code',
        });
        expect(calls).toBe(1);
        expect(textOf(badSort2)).toContain('latest.programs.cip_4_digit.code');
        expect(textOf(badSort2)).not.toContain('programs_cip_4_digit_code');
        expect(textOf(badSort2)).toContain('scorecard_list_fields');
        expect(badSort2.structuredContent).not.toHaveProperty('error.data.body');
      });

      it('does not blame default query sort on unrelated improper_parameter_format 400 and redacts message (#79)', async () => {
        let calls = 0;
        api.route({
          match: endpoint,
          respond: () => {
            calls++;
            return Response.json(
              {
                errors: {
                  error: 'improper_parameter_format',
                  input: 'distance',
                  message:
                    "The input parameter 'distance' is not formatted correctly (https://api.data.gov?api_key=test-key).",
                },
              },
              { status: 400 },
            );
          },
        });
        const nonSort = await runToolContract(searchSchoolsTool, {
          query: 'Washington',
          zip: '98105',
          distance: '25mi',
        });
        expect(calls).toBe(1);
        expect(textOf(nonSort)).toContain(
          "The input parameter 'distance' is not formatted correctly",
        );
        expect(textOf(nonSort)).not.toContain('latest.student.size');
        expect(textOf(nonSort)).not.toContain('test-key');
        expect(nonSort.structuredContent).not.toHaveProperty('error.data.body');
      });

      it('splits 50-ID HTTP 500 batch in getSchoolTool without retrying the 50-ID failure and preserves order and missing_ids (#77)', async () => {
        const ids = Array.from({ length: 50 }, (_, i) => 200050 - i);
        const missingId = 200025;
        api.route({
          match: endpoint,
          respond: (request) => {
            const url = new URL(request.url);
            requests.push(url);
            const batch = url.searchParams.get('id')!.split(',').map(Number);
            if (batch.length > 25) {
              return new Response('<html><title>Internal Server Error</title></html>', {
                status: 500,
              });
            }
            const results = [...batch]
              .reverse()
              .filter((id) => id !== missingId)
              .map((id) => ({
                id,
                'school.name': `School ${id}`,
                '2020.earnings.6_yrs_after_entry.median': id,
              }));
            return Response.json({
              metadata: { total: results.length, page: 0, per_page: batch.length },
              results,
            });
          },
        });
        const result = await runToolContract(getSchoolTool, {
          id: ids,
          fields: '2020.earnings.6_yrs_after_entry.median',
        });
        expect(result.isError).toBeFalsy();
        expect(requests.map((u) => u.searchParams.get('id')!.split(',').length)).toEqual([
          50, 25, 25,
        ]);
        const data = result.structuredContent as {
          schools: { id: number }[];
          missing_ids: number[];
          total_found: number;
          total_requested: number;
        };
        expect(data.total_requested).toBe(50);
        expect(data.total_found).toBe(49);
        expect(data.missing_ids).toEqual([missingId]);
        expect(data.schools.map((s) => s.id)).toEqual(ids.filter((id) => id !== missingId));
        expect(textOf(result)).toContain(`**Missing IDs:** ${missingId}`);
      });

      it('exposes completion_window, leaves single-reporter and mixed-window rows unranked, and groups full summary in compareSchoolsTool (#73)', async () => {
        const threeSchools = [
          {
            id: 236212,
            'school.name': 'Perry Technical Institute',
            ope6_id: '009387',
            'latest.completion.rate_suppressed.overall': 0.8158,
            'latest.completion.rate_suppressed.four_year': null,
            'latest.completion.rate_suppressed.lt_four_year_150percent': 0.8158,
            'latest.cost.tuition.program_year': 53635,
            'latest.cost.attendance.program_year': 30780,
            'latest.cost.avg_net_price.overall': 21006,
            'latest.earnings.6_yrs_after_entry.median': 58000,
            'latest.earnings.10_yrs_after_entry.median': 62000,
            'latest.aid.median_debt.completers.overall': 12000,
          },
          {
            id: 236939,
            'school.name': 'Washington State University',
            ope6_id: '003800',
            'latest.completion.rate_suppressed.overall': 0.6163,
            'latest.completion.rate_suppressed.four_year': 0.6163,
            'latest.completion.rate_suppressed.lt_four_year_150percent': null,
            'latest.cost.tuition.in_state': 13888,
            'latest.cost.tuition.out_of_state': 30994,
            'latest.cost.attendance.academic_year': 27914,
            'latest.cost.avg_net_price.overall': 13462,
            'latest.earnings.6_yrs_after_entry.median': 52000,
            'latest.earnings.10_yrs_after_entry.median': 68000,
            'latest.aid.median_debt.completers.overall': 19000,
          },
          {
            id: 235422,
            'school.name': 'Heritage University',
            ope6_id: '003777',
            'latest.completion.rate_suppressed.overall': 0.5513,
            'latest.completion.rate_suppressed.four_year': 0.5513,
            'latest.completion.rate_suppressed.lt_four_year_150percent': null,
            'latest.cost.tuition.in_state': 21556,
            'latest.cost.tuition.out_of_state': 21556,
            'latest.cost.attendance.academic_year': 30168,
            'latest.cost.avg_net_price.overall': 10747,
            'latest.earnings.6_yrs_after_entry.median': 44000,
            'latest.earnings.10_yrs_after_entry.median': 54000,
            'latest.aid.median_debt.completers.overall': 21000,
          },
        ];
        serve(threeSchools);
        const costs = await runToolContract(compareSchoolsTool, {
          ids: [236212, 236939, 235422],
          topic: 'costs',
        });
        const costsData = compareSchoolsTool.output.parse(costs.structuredContent);
        expect(
          costsData.rows
            .find((r) => r.metric === 'Program-Year Tuition')!
            .values.every((v) => v.rank === undefined),
        ).toBe(true);
        expect(costsData.summary).toBe(
          'Washington State University leads on In-State Tuition; Heritage University leads on Out-of-State Tuition, Avg Net Price (overall); Perry Technical Institute leads on Median Debt at Graduation; Mixed academic-year and program-year price rows are unranked.',
        );

        const outcomes = await runToolContract(compareSchoolsTool, {
          ids: [236212, 236939, 235422],
          topic: 'outcomes',
        });
        const outcomeFields = requests[1]!.searchParams.get('fields')!.split(',');
        expect(outcomeFields).toContain('latest.completion.rate_suppressed.four_year');
        expect(outcomeFields).toContain(
          'latest.completion.rate_suppressed.lt_four_year_150percent',
        );
        const outcomesData = compareSchoolsTool.output.parse(outcomes.structuredContent);
        const completionRow = outcomesData.rows.find((r) => r.metric === 'Completion Rate')!;
        expect(completionRow.values.every((v) => v.rank === undefined)).toBe(true);
        expect(completionRow.values.map((v) => v.completion_window)).toEqual([
          'lt_four_year_150percent',
          'four_year',
          'four_year',
        ]);
        expect(outcomesData.summary).toContain('four_year');
        expect(outcomesData.summary).toContain('lt_four_year_150percent');
        expect(textOf(outcomes)).toContain('| Completion window: lt_four_year_150percent');
        expect(textOf(outcomes)).toContain('| Completion window: four_year');
      });
    });
  });
});
