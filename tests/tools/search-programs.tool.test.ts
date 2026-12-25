/**
 * @fileoverview Tests for the searchPrograms tool.
 * @module tests/tools/search-programs.tool.test
 */

import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROGRAM_METRIC_SCOPE, PROGRAM_PROVENANCE } from '@/data/program-provenance.js';
import { searchProgramsTool } from '@/mcp-server/tools/definitions/search-programs.tool.js';
import { programOutcomes } from '@/services/scorecard/program-outcomes.js';

const mockSearchPrograms = vi.fn();
vi.mock('@/services/scorecard/scorecard-service.js', () => ({
  getScorecardService: () => ({ searchPrograms: mockSearchPrograms }),
}));

const makeProgramRecord = (overrides: Record<string, unknown> = {}) => ({
  id: 236948,
  'school.name': 'University of Washington',
  'school.state': 'WA',
  'school.ownership': 1,
  'latest.cost.avg_net_price.overall': 15000,
  'latest.programs.cip_4_digit': [
    {
      code: '11.07',
      title: 'Computer Science',
      credential: { level: 3, title: "Bachelor's Degree" },
      earnings: { highest: { '1_yr': { overall_median_earnings: 72000 } } },
      debt: { staff_grad_plus: { all: { all_inst: { median: 18000 } } } },
      counts: { ipeds_awards1: 400, ipeds_awards2: 410 },
    },
  ],
  ...overrides,
});

const makeResponse = (records = [makeProgramRecord()]) => ({
  metadata: { total: records.length, page: 0, per_page: 20 },
  results: records,
});

describe('searchProgramsTool', () => {
  it('clamps negative dollar bounds before forwarding, echoing and filtering', async () => {
    const row = (code: string, median: number) => ({
      code,
      debt: { staff_grad_plus: { all: { all_inst: { median } } } },
    });
    mockSearchPrograms.mockResolvedValue(
      makeResponse([
        makeProgramRecord({ 'latest.programs.cip_4_digit': [row('1107', 0), row('5138', 0.1)] }),
      ]),
    );
    const result = await runToolContract(searchProgramsTool, { max_net_price: -1.5, max_debt: -2 });
    expect(mockSearchPrograms.mock.calls[0]?.[0]).toMatchObject({ maxNetPrice: 0, maxDebt: 0 });
    expect(result.structuredContent).toMatchObject({
      programs: [{ program_code: '1107', median_debt: 0 }],
      query: { max_net_price: 0, max_debt: 0 },
      notice: expect.stringContaining(
        'max_net_price normalized to $0 (requested -1.5). max_debt normalized to $0 (requested -2).',
      ),
    });
    const text = result.content.map((block) => ('text' in block ? block.text : '')).join('\n');
    expect(text).toContain('max_net_price normalized to $0 (requested -1.5).');
    expect(text).toContain('max_debt normalized to $0 (requested -2).');
    expect(text).toContain('"max_net_price":0');
    expect(text).toContain('"max_debt":0');
  });
  it.each([5, 99, 123])(
    'echoes credential selector %i on a successful empty page',
    async (credential_level) => {
      mockSearchPrograms.mockResolvedValue(makeResponse([]));
      const result = await runToolContract(searchProgramsTool, { credential_level });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        programs: [],
        total: 0,
        query: { credential_level },
      });
      expect(mockSearchPrograms.mock.calls[0]![0]).toMatchObject({
        credentialLevel: credential_level,
      });
      expect(
        result.content.map((block) => (block as { text?: string }).text ?? '').join('\n'),
      ).toContain(`"credential_level":${credential_level}`);
    },
  );
  it('rejects noninteger credential input before calling the service', async () => {
    const result = await runToolContract(searchProgramsTool, { credential_level: 3.5 });
    expect(result.isError).toBe(true);
    expect(mockSearchPrograms).not.toHaveBeenCalled();
  });
  it('filters CIP and credential together and retains degree identity', async () => {
    const rows = [
      { code: '1107', credential: { level: 3, title: "Bachelor's Degree" } },
      { code: '1107', credential: { level: 5, title: "Master's Degree" } },
      { code: '5202', credential: { level: 3, title: "Bachelor's Degree" } },
    ];
    mockSearchPrograms.mockResolvedValue(
      makeResponse([makeProgramRecord({ 'latest.programs.cip_4_digit': rows })]),
    );
    const result = await runToolContract(searchProgramsTool, {
      cip_code: '11.07',
      credential_level: 3,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      programs: [
        { program_code: '1107', credential_level: 3, credential_title: "Bachelor's Degree" },
      ],
      total_programs: 1,
      query: { credential_level: 3 },
    });
    expect(mockSearchPrograms.mock.calls[0]![0]).toMatchObject({
      cipCode: '1107',
      credentialLevel: 3,
    });
    expect(
      result.content.map((block) => (block as { text?: string }).text ?? '').join('\n'),
    ).toContain("Bachelor's Degree");
  });
  it('retains separate unknown and missing credential identities without a selector', async () => {
    mockSearchPrograms.mockResolvedValue(
      makeResponse([
        makeProgramRecord({
          'latest.programs.cip_4_digit': [
            { code: '1107', credential: { level: 123, title: 'Future credential' } },
            { code: '1107' },
          ],
        }),
      ]),
    );
    const result = await runToolContract(searchProgramsTool, {});
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      total_programs: 2,
      programs: [
        { credential_level: 123, credential_title: 'Future credential' },
        { program_code: '1107' },
      ],
    });
    const programs = (result.structuredContent as { programs: Record<string, unknown>[] }).programs;
    expect(programs[1]).not.toHaveProperty('credential_level');
    expect(programs[1]).not.toHaveProperty('credential_title');
    const text = result.content.map((block) => (block as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('Credential: Future credential (level 123)');
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns programs for a cip_code search', async () => {
    mockSearchPrograms.mockResolvedValue(makeResponse());
    const ctx = createMockContext({ errors: searchProgramsTool.errors });
    const input = searchProgramsTool.input.parse({ cip_code: '11.07' });
    const result = await searchProgramsTool.handler(input, ctx);
    expect(result.programs.length).toBe(1);
    expect(result.programs[0]!.school_id).toBe(236948);
    expect(result.programs[0]!.program_code).toBe('11.07');
    expect(result.programs[0]!.earnings_1yr_median).toBe(72000);
    expect(result.programs[0]!.suppressed).toBe(false);
  });

  it('marks null earnings unavailable without inventing suppression', async () => {
    mockSearchPrograms.mockResolvedValue(
      makeResponse([
        makeProgramRecord({
          'latest.programs.cip_4_digit': [
            {
              code: '51.38',
              title: 'Nursing',
              credential: { level: 3, title: "Bachelor's Degree" },
              earnings: null,
            },
          ],
        }),
      ]),
    );
    const ctx = createMockContext({ errors: searchProgramsTool.errors });
    const input = searchProgramsTool.input.parse({ cip_code: '51.38' });
    const result = await searchProgramsTool.handler(input, ctx);
    expect(result.programs[0]!.suppressed).toBe(false);
    expect(result.programs[0]!.earnings_availability).toBe('unavailable');
    expect(result.suppressed_count).toBe(0);
    expect(result.unavailable_count).toBe(1);
  });

  it('enriches a notice when no programs match', async () => {
    mockSearchPrograms.mockResolvedValue(makeResponse([]));
    const ctx = createMockContext({ errors: searchProgramsTool.errors });
    const input = searchProgramsTool.input.parse({ cip_code: '99.99' });
    const result = await searchProgramsTool.handler(input, ctx);
    expect(getEnrichment(ctx).notice).toBeDefined();
    expect(result.programs.length).toBe(0);
  });

  describe('enrichment on every return path', () => {
    it('emits truncation fields as false on a sub-cap result', async () => {
      mockSearchPrograms.mockResolvedValue(makeResponse());
      const result = await runToolContract(searchProgramsTool, { cip_code: '11.07' });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        truncated: false,
        shown: 1,
        cap: 20,
        totalCount: 1,
      });
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain('**truncated:** false');
      expect(text).toContain('**schools_shown:** 1');
      expect(text).toContain('**cap:** 20');
    });

    it('marks truncation when more school pages remain', async () => {
      const response = makeResponse(Array.from({ length: 3 }, () => makeProgramRecord()));
      response.metadata = { total: 5, page: 0, per_page: 3 };
      mockSearchPrograms.mockResolvedValue(response);
      const result = await runToolContract(searchProgramsTool, { cip_code: '11.07', per_page: 3 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        truncated: true,
        shown: 3,
        schools_shown: 3,
        cap: 20,
        per_page: 3,
      });
    });

    it('does not mark a full final school page as truncated', async () => {
      const response = makeResponse(Array.from({ length: 3 }, () => makeProgramRecord()));
      response.metadata = { total: 3, page: 0, per_page: 3 };
      mockSearchPrograms.mockResolvedValue(response);
      const result = await runToolContract(searchProgramsTool, { cip_code: '11.07', per_page: 3 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        truncated: false,
        shown: 3,
        schools_shown: 3,
        cap: 20,
        per_page: 3,
      });
    });

    it('emits truncation fields on an empty result with the recovery notice', async () => {
      mockSearchPrograms.mockResolvedValue(makeResponse([]));
      const result = await runToolContract(searchProgramsTool, { cip_code: '99.99' });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        truncated: false,
        shown: 0,
        cap: 20,
      });
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain('No programs matched');
    });
  });

  it('sorts by earnings descending, suppressed last', async () => {
    mockSearchPrograms.mockResolvedValue(
      makeResponse([
        makeProgramRecord({
          'latest.programs.cip_4_digit': [
            {
              code: '52.01',
              title: 'Business',
              credential: { level: 3, title: "Bachelor's Degree" },
              earnings: {
                highest: { '1_yr': { overall_median_earnings: 40000 } },
                '1_yr': { overall_median_earnings: 45000 },
              },
            },
            {
              code: '11.07',
              title: 'Computer Science',
              credential: { level: 3, title: "Bachelor's Degree" },
              earnings: {
                highest: { '1_yr': { overall_median_earnings: 72000 } },
                '1_yr': { overall_median_earnings: 80000 },
              },
            },
          ],
        }),
      ]),
    );
    const ctx = createMockContext({ errors: searchProgramsTool.errors });
    const input = searchProgramsTool.input.parse({});
    const result = await searchProgramsTool.handler(input, ctx);
    expect(result.programs[0]!.earnings_1yr_median).toBeGreaterThan(
      result.programs[1]!.earnings_1yr_median!,
    );
  });

  it('uses default values for page and per_page', async () => {
    mockSearchPrograms.mockResolvedValue(makeResponse());
    const input = searchProgramsTool.input.parse({});
    expect(input.per_page).toBe(20);
    expect(input.page).toBe(0);
  });

  it('handles sparse upstream records with omitted program fields', async () => {
    mockSearchPrograms.mockResolvedValue(
      makeResponse([
        makeProgramRecord({
          'latest.programs.cip_4_digit': [{ code: '11.07', title: null }],
          'latest.cost.avg_net_price.overall': null,
        }),
      ]),
    );
    const ctx = createMockContext({ errors: searchProgramsTool.errors });
    const input = searchProgramsTool.input.parse({ cip_code: '11.07' });
    const result = await searchProgramsTool.handler(input, ctx);
    expect(result.programs[0]!.earnings_1yr_median).toBeUndefined();
    expect(result.programs[0]!.net_price_overall).toBeUndefined();
    expect(result.programs[0]!.suppressed).toBe(false);
    expect(result.programs[0]!.earnings_availability).toBe('unavailable');
  });

  it('formats output with school info and earnings', () => {
    const output = {
      metric_scope: PROGRAM_METRIC_SCOPE,
      provenance: PROGRAM_PROVENANCE,
      shown: 1,
      offset: 0,
      limit: 20,
      nextOffset: null,
      next: null,
      total: 1,
      page: 0,
      per_page: 20,
      programs: [
        {
          ...programOutcomes({}),
          ope6_id: null,
          school_id: 236948,
          school_name: 'University of Washington',
          school_state: 'WA',
          school_ownership: 'Public',
          net_price_overall: 15000,
          program_code: '11.07',
          program_title: 'Computer Science',
          earnings_1yr_median: 72000,
          median_debt: 18000,
          ipeds_awards_year1: 400,
          ipeds_awards_year2: 410,
          suppressed: false,
          earnings_availability: 'available' as const,
        },
      ],
      total_programs: 1,
      completion_1yr_reported_count: 0,
      completion_4yr_reported_count: 0,
      suppressed_count: 0,
      unavailable_count: 0,
    };
    const blocks = searchProgramsTool.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('11.07');
    expect(text).toContain('Computer Science');
    expect(text).toContain('University of Washington');
    expect(text).toContain('72,000');
  });

  it('reports current completion earnings counts before paging and surfaces partial coverage in summary and notice', async () => {
    mockSearchPrograms.mockResolvedValue(
      makeResponse([
        makeProgramRecord({
          'latest.programs.cip_4_digit': [
            {
              code: '5139',
              title: 'Practical Nursing.',
              credential: { level: 1, title: 'Undergraduate Certificate or Diploma' },
              earnings: {
                '1_yr': { overall_median_earnings: 0 },
                '4_yr': { overall_median_earnings: 54000 },
                highest: { '1_yr': { overall_median_earnings: 48000 } },
              },
              debt: { staff_grad_plus: { all: { all_inst: { median: 8510, count: 21 } } } },
            },
            {
              code: '5108',
              title: 'Allied Health.',
              credential: { level: 1, title: 'Undergraduate Certificate or Diploma' },
              earnings: {
                '1_yr': { overall_median_earnings: null },
                '4_yr': { overall_median_earnings: 49000 },
                highest: { '1_yr': { overall_median_earnings: null } },
              },
              debt: { staff_grad_plus: { all: { all_inst: { median: null, count: 15 } } } },
            },
            {
              code: '5202',
              title: 'Business.',
              credential: { level: 5, title: "Master's Degree" },
              earnings: {
                '1_yr': { overall_median_earnings: null },
                '4_yr': { overall_median_earnings: null },
                highest: { '1_yr': { overall_median_earnings: 'PS' } },
              },
              debt: {
                staff_grad_plus: {
                  all: {
                    all_inst: { median: null, count: null },
                    eval_inst: { median: 96504, count: null },
                  },
                },
              },
            },
          ],
        }),
      ]),
    );
    const result = await runToolContract(searchProgramsTool, { limit: 1 });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      total_programs: 3,
      shown: 1,
      completion_1yr_reported_count: 1,
      completion_4yr_reported_count: 2,
      suppressed_count: 1,
      unavailable_count: 1,
      programs: [
        {
          program_code: '5139',
          median_debt: 8510,
          median_debt_availability: 'available',
          median_debt_count: 21,
          median_debt_count_availability: 'available',
        },
      ],
    });
    const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
    expect(text).toContain(
      '**Schools Matched:** 1 | **Programs:** 3 | **Completion 1-yr reported:** 1 | **Completion 4-yr reported:** 2 | **Legacy earnings suppressed:** 1 | **Legacy earnings unavailable:** 1',
    );
    const notice = (result.structuredContent as { notice: string }).notice;
    expect(notice).toContain('1 of 3');
    expect(notice).toContain('2 of 3');
    expect(notice.indexOf('Legacy highest-credential')).toBeGreaterThan(notice.indexOf('2 of 3'));
  });

  it('guides api_invalid_params recovery toward ZIP/distance and CIP codes without scorecard_list_fields', () => {
    const recovery =
      searchProgramsTool.errors?.find((e) => e.reason === 'api_invalid_params')?.recovery ?? '';
    expect(recovery).toMatch(/ZIP/i);
    expect(recovery).toMatch(/distance/i);
    expect(recovery).toContain('scorecard_lookup_cip');
    expect(recovery).not.toContain('scorecard_list_fields');
  });
});
