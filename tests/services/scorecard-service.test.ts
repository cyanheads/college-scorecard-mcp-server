/**
 * @fileoverview Tests for ScorecardService request building and upstream-failure classification.
 * @module tests/services/scorecard-service.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getProgramsTool } from '@/mcp-server/tools/definitions/get-programs.tool.js';
import { getSchoolTool } from '@/mcp-server/tools/definitions/get-school.tool.js';
import { ScorecardService } from '@/services/scorecard/scorecard-service.js';
import { PROGRAM_LEAF_FIELDS, type RawProgram } from '@/services/scorecard/types.js';

const apiErrorRecovery = getSchoolTool.errors?.find((e) => e.reason === 'api_error')?.recovery;

describe('ScorecardService', () => {
  it('selects pooling identity and both cost bases on institution requests', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request) =>
      Response.json({ metadata: { total: 0, page: 0, per_page: 1 }, results: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const service = new ScorecardService({} as never, {} as never);
    const ctx = createMockContext();
    await service.searchSchools({}, ctx);
    await service.getSchoolProfiles([235088], undefined, ctx);
    await service.getComparisonData([235088], 'costs', ctx);
    await service.getValueAnalysisData(235088, ctx);
    for (const call of fetchMock.mock.calls) {
      const fields = new URL(String(call[0])).searchParams.get('fields')!.split(',');
      expect(fields).toContain('ope6_id');
      if (fields.includes('latest.cost.tuition.in_state')) {
        expect(fields).toContain('latest.cost.tuition.program_year');
        expect(fields).toContain('latest.cost.attendance.academic_year');
        expect(fields).toContain('latest.cost.attendance.program_year');
      }
    }
  });
  it('sends CIP and credential filters before provider school pagination', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request) =>
      Response.json({ metadata: { total: 0, page: 2, per_page: 5 }, results: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await new ScorecardService({} as never, {} as never).searchPrograms(
      { cipCode: '11.07', credentialLevel: 3, page: 2, perPage: 5 },
      createMockContext(),
    );
    const params = new URL(String(fetchMock.mock.calls[0]![0])).searchParams;
    expect(params.get('latest.programs.cip_4_digit.code')).toBe('1107');
    expect(params.get('latest.programs.cip_4_digit.credential.level')).toBe('3');
    expect(params.get('page')).toBe('2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('requests operating certification on default school and value cost projections', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request) =>
      Response.json({ metadata: { total: 0, page: 0, per_page: 1 }, results: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const service = new ScorecardService({} as never, {} as never);
    const ctx = createMockContext();
    await service.searchSchools({}, ctx);
    await service.getSchoolProfiles([235088], undefined, ctx);
    for (const topic of ['costs', 'admissions', 'outcomes', 'aid'] as const)
      await service.getComparisonData([235088], topic, ctx);
    await service.getValueAnalysisData(235088, ctx);
    expect(fetchMock).toHaveBeenCalledTimes(8);
    const fields = fetchMock.mock.calls.map(([url]) =>
      new URL(String(url)).searchParams.get('fields')?.split(','),
    );
    for (const projection of fields.slice(0, 7)) expect(projection).toContain('school.operating');
    expect(fields[7]).not.toContain('school.operating');
  });
  beforeEach(() => {
    vi.stubEnv('SCORECARD_API_KEY', 'test-key');
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('tags an upstream failure with the api_error reason and its declared recovery', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('unavailable', { status: 503 })),
    );
    const ctx = createMockContext({ errors: getSchoolTool.errors });
    const service = new ScorecardService({} as never, {} as never);

    const assertion = expect(
      service.getSchoolProfiles([236948], undefined, ctx),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'api_error', recovery: { hint: apiErrorRecovery } },
    });
    await vi.runAllTimersAsync();
    await assertion;
  });

  it('keeps the upstream error code alongside the reason for an API-level error body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ errors: [{ error: 'field_not_found', message: 'bad' }] }), {
            status: 200,
          }),
      ),
    );
    const ctx = createMockContext({ errors: getSchoolTool.errors });
    const service = new ScorecardService({} as never, {} as never);

    const assertion = expect(
      service.getSchoolProfiles([236948], undefined, ctx),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'api_error', code: 'field_not_found' },
    });
    await vi.runAllTimersAsync();
    await assertion;
  });

  describe('getSchoolPrograms', () => {
    const EXPECTED_PROGRAM_LEAVES = [
      'latest.programs.cip_4_digit.code',
      'latest.programs.cip_4_digit.title',
      'latest.programs.cip_4_digit.credential.level',
      'latest.programs.cip_4_digit.credential.title',
      'latest.programs.cip_4_digit.counts.ipeds_awards1',
      'latest.programs.cip_4_digit.counts.ipeds_awards2',
      'latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.median',
      'latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.count',
      'latest.programs.cip_4_digit.debt.staff_grad_plus.all.eval_inst.median',
      'latest.programs.cip_4_digit.debt.staff_grad_plus.all.eval_inst.count',
      'latest.programs.cip_4_digit.earnings.1_yr.overall_median_earnings',
      'latest.programs.cip_4_digit.earnings.1_yr.overall_median_earnings_national',
      'latest.programs.cip_4_digit.earnings.1_yr.overall_p25_earnings_national',
      'latest.programs.cip_4_digit.earnings.1_yr.overall_p75_earnings_national',
      'latest.programs.cip_4_digit.earnings.1_yr.working_not_enrolled.overall_count',
      'latest.programs.cip_4_digit.earnings.1_yr.working_not_enrolled.overall_count_national',
      'latest.programs.cip_4_digit.earnings.4_yr.overall_median_earnings',
      'latest.programs.cip_4_digit.earnings.4_yr.overall_median_earnings_national',
      'latest.programs.cip_4_digit.earnings.4_yr.overall_p25_earnings_national',
      'latest.programs.cip_4_digit.earnings.4_yr.overall_p75_earnings_national',
      'latest.programs.cip_4_digit.earnings.4_yr.working_not_enrolled.overall_count',
      'latest.programs.cip_4_digit.earnings.4_yr.working_not_enrolled.overall_count_national',
      'latest.programs.cip_4_digit.earnings.highest.1_yr.overall_median_earnings',
      'latest.programs.cip_4_digit.earnings.highest.1_yr.working_not_enrolled.overall_count',
    ];

    const fetchPrograms = async (cipCode: string | undefined) => {
      const fetchMock = vi.fn(async (_url: string | URL | Request) =>
        Response.json({
          metadata: { total: 1, page: 0, per_page: 1 },
          results: [{ id: 236948, 'school.name': 'Test', 'latest.programs.cip_4_digit': [] }],
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const service = new ScorecardService({} as never, {} as never);
      await service.getSchoolPrograms(
        236948,
        cipCode,
        undefined,
        undefined,
        createMockContext({ errors: getProgramsTool.errors }),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      return new URL(String(fetchMock.mock.calls[0]![0])).searchParams;
    };

    it('requests one school by ID with the exact program leaf fields', async () => {
      const params = await fetchPrograms(undefined);
      expect(params.get('id')).toBe('236948');
      const fields = params.get('fields')!.split(',');
      expect(fields).toEqual(['id', 'ope6_id', 'school.name', ...EXPECTED_PROGRAM_LEAVES]);
      expect(fields).not.toContain('latest.programs.cip_4_digit');
      expect(params.get('per_page')).toBe('1');
    });

    it('leaves CIP filtering to the caller instead of sending it upstream', async () => {
      const params = await fetchPrograms('11.07');
      expect(params.has('latest.programs.cip_4_digit.code')).toBe(false);
    });

    it('requests exact program leaf fields in searchPrograms instead of the bare array', async () => {
      const fetchMock = vi.fn(async (_url: string | URL | Request) =>
        Response.json({ metadata: { total: 0, page: 0, per_page: 20 }, results: [] }),
      );
      vi.stubGlobal('fetch', fetchMock);
      await new ScorecardService({} as never, {} as never).searchPrograms({}, createMockContext());
      const fields = new URL(String(fetchMock.mock.calls[0]![0])).searchParams
        .get('fields')!
        .split(',');
      expect(fields).toEqual([
        'id',
        'ope6_id',
        'school.name',
        'school.state',
        'school.ownership',
        'latest.cost.avg_net_price.overall',
        ...EXPECTED_PROGRAM_LEAVES,
      ]);
      expect(fields).not.toContain('latest.programs.cip_4_digit');
    });

    it('pins PROGRAM_LEAF_FIELDS 1-to-1 against every leaf property of RawProgram', () => {
      type DeepRequired<T> = T extends object
        ? { [K in keyof T]-?: DeepRequired<NonNullable<T[K]>> }
        : T;
      const sample: DeepRequired<RawProgram> = {
        code: '1107',
        title: 'Computer Science.',
        credential: { level: 3, title: "Bachelor's Degree" },
        counts: { ipeds_awards1: 10, ipeds_awards2: 12 },
        debt: {
          staff_grad_plus: {
            all: {
              all_inst: { count: 21, median: 8510 },
              eval_inst: { count: 14, median: 96504 },
            },
          },
        },
        earnings: {
          '1_yr': {
            overall_median_earnings: 100000,
            overall_median_earnings_national: 80000,
            overall_p25_earnings_national: 50000,
            overall_p75_earnings_national: 110000,
            working_not_enrolled: { overall_count: 20, overall_count_national: 500 },
          },
          '4_yr': {
            overall_median_earnings: 120000,
            overall_median_earnings_national: 95000,
            overall_p25_earnings_national: 60000,
            overall_p75_earnings_national: 130000,
            working_not_enrolled: { overall_count: 18, overall_count_national: 450 },
          },
          highest: {
            '1_yr': {
              overall_median_earnings: 90000,
              working_not_enrolled: { overall_count: 15 },
            },
          },
        },
      };
      const collectLeaves = (obj: Record<string, unknown>, prefix: string): string[] =>
        Object.entries(obj).flatMap(([k, v]) =>
          v !== null && typeof v === 'object'
            ? collectLeaves(v as Record<string, unknown>, `${prefix}.${k}`)
            : [`${prefix}.${k}`],
        );
      const rawLeaves = collectLeaves(sample, 'latest.programs.cip_4_digit').sort();
      expect([...PROGRAM_LEAF_FIELDS].sort()).toEqual(rawLeaves);
      expect(PROGRAM_LEAF_FIELDS).toHaveLength(24);
      expect([...PROGRAM_LEAF_FIELDS]).toEqual(EXPECTED_PROGRAM_LEAVES);
    });
  });

  describe('getComparisonData (#73)', () => {
    it('requests completion window component fields alongside overall for outcomes', async () => {
      const fetchMock = vi.fn(async (_url: string | URL | Request) =>
        Response.json({ metadata: { total: 0, page: 0, per_page: 2 }, results: [] }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const service = new ScorecardService({} as never, {} as never);
      await service.getComparisonData([236212, 236939], 'outcomes', createMockContext());
      const fields = new URL(String(fetchMock.mock.calls[0]![0])).searchParams
        .get('fields')!
        .split(',');
      expect(fields).toContain('latest.completion.rate_suppressed.overall');
      expect(fields).toContain('latest.completion.rate_suppressed.four_year');
      expect(fields).toContain('latest.completion.rate_suppressed.lt_four_year_150percent');
    });
  });

  describe('HTTP 400 body parsing (#79)', () => {
    it('parses zip_not_found from { errors: {...} } and names params.zip with nearby-ZIP recovery', async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              errors: {
                error: 'zip_not_found',
                input: 'zip_code',
                message: 'The ZIP code supplied is not included in our dataset.',
              },
            }),
            { status: 400 },
          ),
      );
      vi.stubGlobal('fetch', fetchMock);
      const service = new ScorecardService({} as never, {} as never);
      await expect(
        service.searchSchools({ zip: '99164', distance: '25' }, createMockContext()),
      ).rejects.toMatchObject({
        code: JsonRpcErrorCode.InvalidParams,
        message: expect.stringContaining('99164'),
        data: {
          reason: 'api_invalid_params',
          status: 400,
          retryable: false,
          recovery: { hint: expect.stringMatching(/nearby ZIP|state/i) },
        },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
      [
        'latest.earnings.6_yrs_after_entry.median:desc',
        {
          errors: {
            error: 'improper_parameter_format',
            input: 'earnings_6_yrs_after_entry_median',
            message:
              "The input parameter 'earnings_6_yrs_after_entry_median' is not formatted correctly.",
          },
        },
        'earnings_6_yrs_after_entry_median',
      ],
      [
        '2020.earnings.6_yrs_after_entry.median:asc',
        {
          errors: {
            error: 'improper_parameter_format',
            input: 'earnings_6_yrs_after_entry_median',
            message:
              "The input parameter 'earnings_6_yrs_after_entry_median' is not formatted correctly.",
          },
        },
        'earnings_6_yrs_after_entry_median',
      ],
      [
        'latest.programs.cip_4_digit.code',
        {
          error: {
            error: 'unknown_column',
            message: 'Only select columns are available for filtering.',
            input: "Unknown column 'programs_cip_4_digit_code' in 'order clause'",
          },
        },
        'programs_cip_4_digit_code',
      ],
    ])(
      'identifies rejected sort %s without leaking provider underscored column name',
      async (sort, body, mangledInput) => {
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 400 }));
        vi.stubGlobal('fetch', fetchMock);
        const service = new ScorecardService({} as never, {} as never);
        const error = await service
          .searchSchools({ state: 'WA', sort }, createMockContext())
          .catch((err: unknown) => err);
        expect(error).toMatchObject({
          code: JsonRpcErrorCode.InvalidParams,
          message: expect.stringContaining(sort),
          data: {
            reason: 'api_invalid_params',
            status: 400,
            retryable: false,
            recovery: { hint: expect.stringContaining('scorecard_list_fields') },
          },
        });
        expect((error as Error).message).not.toContain(mangledInput);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      },
    );

    it('does not blame default query sort on unrelated improper_parameter_format 400s', async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              errors: {
                error: 'improper_parameter_format',
                input: 'distance',
                message: "The input parameter 'distance' is not formatted correctly.",
              },
            }),
            { status: 400 },
          ),
      );
      vi.stubGlobal('fetch', fetchMock);
      const service = new ScorecardService({} as never, {} as never);
      const error = await service
        .searchSchools({ name: 'Washington', zip: '98105', distance: '25mi' }, createMockContext())
        .catch((err: unknown) => err);
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.InvalidParams,
        message: expect.stringContaining(
          "The input parameter 'distance' is not formatted correctly.",
        ),
        data: { reason: 'api_invalid_params', status: 400, retryable: false },
      });
      expect((error as Error).message).not.toContain('latest.student.size');
    });

    it('surfaces redacted message for { errors: [...] } and falls back cleanly for unrecognized 400s', async () => {
      const service = new ScorecardService({} as never, {} as never);
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                errors: [
                  {
                    error: 'parameter_not_found',
                    input: 'bogus_param',
                    message:
                      "The input parameter 'bogus_param' is not known at https://api.data.gov?api_key=test-key.",
                  },
                ],
              }),
              { status: 400 },
            ),
        ),
      );
      const parsedErr = await service
        .searchSchools({ extraParams: { bogus_param: '1' } }, createMockContext())
        .catch((err: unknown) => err);
      expect(parsedErr).toMatchObject({
        code: JsonRpcErrorCode.InvalidParams,
        message: expect.stringContaining("The input parameter 'bogus_param' is not known"),
        data: { reason: 'api_invalid_params', retryable: false },
      });
      expect((parsedErr as Error).message).not.toContain('test-key');
      expect((parsedErr as Error).message).not.toContain('https://api.data.gov');

      for (const rawBody of [
        '<html><body>Bad Request</body></html>',
        JSON.stringify({ message: 'raw' }),
      ]) {
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => new Response(rawBody, { status: 400 })),
        );
        const fallbackErr = await service
          .searchSchools({}, createMockContext())
          .catch((err: unknown) => err);
        expect(fallbackErr).toMatchObject({
          code: JsonRpcErrorCode.InvalidParams,
          message: 'Scorecard API returned HTTP 400.',
          data: { reason: 'api_invalid_params', retryable: false },
        });
      }
    });
  });

  describe('getSchoolProfiles batch splitting on HTTP 500 (#77)', () => {
    const ids = (count: number) => Array.from({ length: count }, (_, i) => 100001 + i);

    it('splits a 50-ID HTTP 500 batch into 25+25 in 3 requests without retrying the 50-ID 500 and preserves caller order and missing_ids', async () => {
      const requestedOrder = [200050, ...ids(49).reverse()];
      const missingId = 100025;
      const calls: number[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request) => {
          const batchIds = new URL(String(url)).searchParams.get('id')!.split(',').map(Number);
          calls.push(batchIds.length);
          if (batchIds.length > 25) {
            return new Response('<html><title>Internal Server Error</title></html>', {
              status: 500,
            });
          }
          // Return records in reversed order and omit missingId to verify order preservation
          const results = [...batchIds]
            .reverse()
            .filter((id) => id !== missingId)
            .map((id) => ({ id, 'school.name': `School ${id}` }));
          return Response.json({
            metadata: { total: results.length, page: 0, per_page: batchIds.length },
            results,
          });
        }),
      );
      const service = new ScorecardService({} as never, {} as never);
      const result = await service.getSchoolProfiles(
        requestedOrder,
        '2020.earnings.6_yrs_after_entry.median',
        createMockContext(),
      );
      expect(calls).toEqual([50, 25, 25]);
      const expectedOrder = requestedOrder.filter((id) => id !== missingId);
      expect(result.results.map((r) => r.id)).toEqual(expectedOrder);
      expect(result.metadata).toEqual({
        total: expectedOrder.length,
        page: 0,
        per_page: 50,
      });
    });

    it('splits 100 IDs down to 25-ID batches in 7 requests with concurrency <= 2', async () => {
      let inFlight = 0;
      let maxInFlight = 0;
      let totalCalls = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request) => {
          totalCalls++;
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await Promise.resolve();
          const batchIds = new URL(String(url)).searchParams.get('id')!.split(',').map(Number);
          inFlight--;
          if (batchIds.length > 25) return new Response('error', { status: 500 });
          return Response.json({
            metadata: { total: batchIds.length, page: 0, per_page: batchIds.length },
            results: batchIds.map((id) => ({ id, 'school.name': `School ${id}` })),
          });
        }),
      );
      const service = new ScorecardService({} as never, {} as never);
      const result = await service.getSchoolProfiles(ids(100), 'school.state', createMockContext());
      expect(totalCalls).toBe(7);
      expect(maxInFlight).toBeLessThanOrEqual(2);
      expect(result.results.map((r) => r.id)).toEqual(ids(100));
    });

    it('splits 100 IDs down to 6/7-ID leaves: 31 requests on first-try leaf success and 79 on 4th-attempt leaf success', async () => {
      const service = new ScorecardService({} as never, {} as never);

      // First-try leaf success: 31 requests
      let callsFirstTry = 0;
      let maxConcurrent = 0;
      let active = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request) => {
          callsFirstTry++;
          active++;
          maxConcurrent = Math.max(maxConcurrent, active);
          await Promise.resolve();
          const batchIds = new URL(String(url)).searchParams.get('id')!.split(',').map(Number);
          active--;
          if (batchIds.length > 10) return new Response('err', { status: 500 });
          return Response.json({
            metadata: { total: batchIds.length, page: 0, per_page: batchIds.length },
            results: batchIds.map((id) => ({ id, 'school.name': `School ${id}` })),
          });
        }),
      );
      const res1 = await service.getSchoolProfiles(ids(100), 'school.state', createMockContext());
      expect(callsFirstTry).toBe(31);
      expect(maxConcurrent).toBeLessThanOrEqual(2);
      expect(res1.results).toHaveLength(100);

      // 4th-attempt leaf success: 15 internal + 16*4 = 79 requests
      let callsFourthTry = 0;
      const attemptsByBatch = new Map<string, number>();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request) => {
          callsFourthTry++;
          const key = new URL(String(url)).searchParams.get('id')!;
          const batchIds = key.split(',').map(Number);
          const attempt = (attemptsByBatch.get(key) ?? 0) + 1;
          attemptsByBatch.set(key, attempt);
          if (batchIds.length > 10 || attempt < 4) return new Response('err', { status: 500 });
          return Response.json({
            metadata: { total: batchIds.length, page: 0, per_page: batchIds.length },
            results: batchIds.map((id) => ({ id, 'school.name': `School ${id}` })),
          });
        }),
      );
      const pending = service.getSchoolProfiles(ids(100), 'school.state', createMockContext());
      await vi.runAllTimersAsync();
      const res2 = await pending;
      expect(callsFourthTry).toBe(79);
      expect(res2.results).toHaveLength(100);
    });

    it('cancels siblings and surfaces primary HTTP 500 in at most 23 requests when every batch returns 500', async () => {
      let calls = 0;
      let inFlight = 0;
      let maxInFlight = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
          calls++;
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          try {
            if (init?.signal?.aborted) {
              throw init.signal.reason ?? new DOMException('Aborted', 'AbortError');
            }
            return new Response('internal error', { status: 500 });
          } finally {
            inFlight--;
          }
        }),
      );
      const ctx = createMockContext({ errors: getSchoolTool.errors });
      const service = new ScorecardService({} as never, {} as never);
      const assertion = expect(
        service.getSchoolProfiles(ids(100), 'school.state', ctx),
      ).rejects.toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        message: 'Scorecard API returned HTTP 500.',
        data: { reason: 'api_error', status: 500 },
      });
      await vi.runAllTimersAsync();
      await assertion;
      expect(calls).toBeLessThanOrEqual(23);
      expect(maxInFlight).toBeLessThanOrEqual(2);
    });

    it('aborts an in-flight sibling half on terminal failure and rethrows the primary error', async () => {
      let siblingAborted = false;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
          const batchIds = new URL(String(url)).searchParams.get('id')!.split(',').map(Number);
          if (batchIds.length > 25) return new Response('err', { status: 500 });
          if (batchIds[0] === 100001) {
            // Left half fails immediately with a terminal 401
            return new Response('unauthorized', { status: 401 });
          }
          // Right half stays in flight until aborted by sibling failure
          return await new Promise<Response>((_resolve, reject) => {
            const onAbort = () => {
              siblingAborted = true;
              reject(init?.signal?.reason ?? new DOMException('Aborted', 'AbortError'));
            };
            if (init?.signal?.aborted) onAbort();
            else init?.signal?.addEventListener('abort', onAbort, { once: true });
          });
        }),
      );
      const service = new ScorecardService({} as never, {} as never);
      await expect(
        service.getSchoolProfiles(ids(50), 'school.state', createMockContext()),
      ).rejects.toMatchObject({
        code: JsonRpcErrorCode.Unauthorized,
        data: { reason: 'api_unauthorized', status: 401 },
      });
      expect(siblingAborted).toBe(true);
    });

    it.each([502, 503, 504, 429, 408])(
      'never splits on HTTP %i and keeps full 4-attempt retry',
      async (status) => {
        const sizes: number[] = [];
        vi.stubGlobal(
          'fetch',
          vi.fn(async (url: string | URL | Request) => {
            sizes.push(new URL(String(url)).searchParams.get('id')!.split(',').length);
            return new Response('transient', { status });
          }),
        );
        const service = new ScorecardService({} as never, {} as never);
        const assertion = expect(
          service.getSchoolProfiles(ids(50), 'school.state', createMockContext()),
        ).rejects.toMatchObject({ data: { status } });
        await vi.runAllTimersAsync();
        await assertion;
        expect(sizes).toEqual([50, 50, 50, 50]);
      },
    );

    it('keeps 4-attempt retry without splitting for <= 10 IDs on HTTP 500', async () => {
      const sizes: number[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request) => {
          sizes.push(new URL(String(url)).searchParams.get('id')!.split(',').length);
          return new Response('err', { status: 500 });
        }),
      );
      const service = new ScorecardService({} as never, {} as never);
      const assertion = expect(
        service.getSchoolProfiles(ids(10), 'school.state', createMockContext()),
      ).rejects.toMatchObject({ data: { status: 500, reason: 'api_error' } });
      await vi.runAllTimersAsync();
      await assertion;
      expect(sizes).toEqual([10, 10, 10, 10]);
    });

    it('surfaces RequestCancelled when caller ctx.signal aborts during split', async () => {
      const controller = new AbortController();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
          const batchIds = new URL(String(url)).searchParams.get('id')!.split(',');
          if (batchIds.length > 25) return new Response('err', { status: 500 });
          controller.abort();
          return await new Promise<Response>((_resolve, reject) => {
            const onAbort = () =>
              reject(init?.signal?.reason ?? new DOMException('Aborted', 'AbortError'));
            if (init?.signal?.aborted) onAbort();
            else init?.signal?.addEventListener('abort', onAbort, { once: true });
          });
        }),
      );
      const ctx = createMockContext({ signal: controller.signal });
      const service = new ScorecardService({} as never, {} as never);
      await expect(service.getSchoolProfiles(ids(50), 'school.state', ctx)).rejects.toMatchObject({
        code: JsonRpcErrorCode.RequestCancelled,
      });
    });
  });
});
