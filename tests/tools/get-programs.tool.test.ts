/**
 * @fileoverview Tests for the getPrograms tool, driven through the real ScorecardService
 * against a fake College Scorecard API that models the live response shape.
 * @module tests/tools/get-programs.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  createFetchMock,
  createMockContext,
  type FetchMockHarness,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchFieldCatalog } from '@/data/field-catalog.js';
import { PROGRAM_METRIC_SCOPE, PROGRAM_PROVENANCE } from '@/data/program-provenance.js';
import { getProgramsTool } from '@/mcp-server/tools/definitions/get-programs.tool.js';
import { programOutcomes } from '@/services/scorecard/program-outcomes.js';
import { initScorecardService } from '@/services/scorecard/scorecard-service.js';

const SCHOOL_ID = 236948;
const SCHOOL_NAME = 'University of Washington-Seattle Campus';

/** Program records shaped like the live API — CIP codes come back undotted. */
const csBachelors = {
  code: '1107',
  title: 'Computer Science.',
  credential: { level: 3, title: "Bachelor's Degree" },
  earnings: {
    highest: { '1_yr': { overall_median_earnings: 101710 } },
    '1_yr': { overall_median_earnings: 128218 },
  },
};
const csMasters = {
  code: '1107',
  title: 'Computer Science.',
  credential: { level: 5, title: "Master's Degree" },
  earnings: { highest: { '1_yr': { overall_median_earnings: null } } },
};
const csDoctoral = {
  code: '1107',
  title: 'Computer Science.',
  credential: { level: 6, title: 'Doctoral Degree' },
  earnings: { highest: { '1_yr': { overall_median_earnings: null } } },
};
const businessBachelors = {
  code: '5202',
  title: 'Business Administration, Management and Operations.',
  credential: { level: 3, title: "Bachelor's Degree" },
  earnings: {
    highest: { '1_yr': { overall_median_earnings: 70000 } },
    '1_yr': { overall_median_earnings: 75000 },
  },
};

/**
 * Serves one school the way the live API does: a `latest.programs.cip_4_digit.code`
 * filter narrows the nested program list, and drops the school record entirely when
 * none of its programs match.
 */
const scorecardApi = (programs: Record<string, unknown>[]) => (request: Request) => {
  const url = new URL(request.url);
  const cip = url.searchParams.get('latest.programs.cip_4_digit.code');
  const matching = cip == null ? programs : programs.filter((p) => p.code === cip);
  const found =
    url.searchParams.get('id') === String(SCHOOL_ID) && (cip == null || matching.length > 0);
  return Response.json({
    metadata: { total: found ? 1 : 0, page: 0, per_page: 1 },
    results: found
      ? [{ id: SCHOOL_ID, 'school.name': SCHOOL_NAME, 'latest.programs.cip_4_digit': matching }]
      : [],
  });
};

let api: FetchMockHarness;

const serve = (programs: Record<string, unknown>[]) => {
  api.route({
    match: /^https:\/\/api\.data\.gov\/ed\/collegescorecard\/v1\/schools\?/,
    respond: scorecardApi(programs),
  });
};

const getPrograms = (input: Parameters<typeof getProgramsTool.input.parse>[0]) =>
  getProgramsTool.handler(
    getProgramsTool.input.parse(input),
    createMockContext({ errors: getProgramsTool.errors }),
  );

describe('getProgramsTool', () => {
  beforeEach(() => {
    vi.stubEnv('SCORECARD_API_KEY', 'test-key');
    initScorecardService({} as never, {} as never);
    api = createFetchMock();
    api.install();
  });

  afterEach(() => {
    api.restore();
    vi.unstubAllEnvs();
  });

  it('returns every program at the school, codes as the API sends them', async () => {
    serve([csBachelors, csMasters, businessBachelors]);
    const result = await getPrograms({ id: SCHOOL_ID });
    expect(result.school_id).toBe(SCHOOL_ID);
    expect(result.school_name).toBe(SCHOOL_NAME);
    expect(result.total).toBe(3);
    expect(result.programs.map((p) => p.code)).toEqual(['1107', '5202', '1107']);
    expect(result.programs[0]!.earnings_1yr_median).toBe(101710);
    expect(result.programs[0]!.suppressed).toBe(false);
    expect(result.suppressed_count).toBe(0);
    expect(result.unavailable_count).toBe(1);
  });

  it('marks missing earnings unavailable without inventing suppression', async () => {
    serve([{ ...csBachelors, earnings: null }]);
    const result = await getPrograms({ id: SCHOOL_ID });
    expect(result.programs[0]!.suppressed).toBe(false);
    expect(result.programs[0]!.suppression_note).toBeUndefined();
    expect(result.programs[0]!.earnings_availability).toBe('unavailable');
    expect(result.suppressed_count).toBe(0);
    expect(result.unavailable_count).toBe(1);
  });

  it('throws school_not_found when no record comes back for the ID', async () => {
    serve([csBachelors]);
    await expect(getPrograms({ id: 999999 })).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'school_not_found' },
    });
  });

  it('returns an empty collection when min_earnings filter yields no results', async () => {
    serve([csBachelors]);
    await expect(getPrograms({ id: SCHOOL_ID, min_earnings: 999999 })).resolves.toMatchObject({
      programs: [],
      total: 0,
    });
  });

  it('filters by an undotted cip_code', async () => {
    serve([csBachelors, csMasters, businessBachelors]);
    const result = await getPrograms({ id: SCHOOL_ID, cip_code: '1107' });
    expect(result.total).toBe(2);
    expect(result.programs.every((p) => p.code === '1107')).toBe(true);
  });

  it('matches a dotted cip_code against the undotted upstream code', async () => {
    serve([csBachelors, csMasters, businessBachelors]);
    const dotted = await runToolContract(getProgramsTool, { id: SCHOOL_ID, cip_code: '11.07' });
    const undotted = await runToolContract(getProgramsTool, { id: SCHOOL_ID, cip_code: '1107' });

    expect(dotted.isError).toBeFalsy();
    expect(dotted.structuredContent).toMatchObject({ school_id: SCHOOL_ID, total: 2 });
    const programs = (dotted.structuredContent as { programs: Array<{ code: string }> }).programs;
    expect(programs.map((p) => p.code)).toEqual(['1107', '1107']);
    const text = dotted.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('**Total:** 2');
    expect(text).toContain('**1107** — Computer Science.');
    expect(text).not.toContain('5202');

    expect(dotted.structuredContent).toEqual(undotted.structuredContent);
    expect(dotted.content).toEqual(undotted.content);
  });

  it('returns empty programs for an existing school with an unmatched CIP selector', async () => {
    serve([csBachelors, csMasters, businessBachelors]);
    const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID, cip_code: '99.99' });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      programs: [],
      total: 0,
    });
    const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
    expect(text).toContain('No programs matched at this existing school.');
    expect(text).toContain('Remove the cip_code or credential_level filter');
    expect(text).not.toContain('No school record found');
  });

  it('handles sparse upstream records with omitted earnings fields', async () => {
    serve([{ code: '1107', title: 'Computer Science.' }]);
    const result = await getPrograms({ id: SCHOOL_ID });
    expect(result.programs[0]!.earnings_1yr_median).toBeUndefined();
    expect(result.programs[0]!.median_debt).toBeUndefined();
    expect(result.programs[0]!.suppressed).toBe(false);
    expect(result.programs[0]!.earnings_availability).toBe('unavailable');
  });

  it('keeps undergraduate all-institutions debt on its existing surface', async () => {
    serve([
      {
        ...csBachelors,
        debt: {
          staff_grad_plus: { all: { all_inst: { median: 19500 }, eval_inst: { median: 19000 } } },
        },
      },
    ]);
    const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ programs: [{ median_debt: 19500 }] });
    expect(result.structuredContent).not.toMatchObject({
      programs: [{ median_debt_at_institution: 19000 }],
    });
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining('Median cumulative Stafford/Grad PLUS debt: $19,500'),
    });
  });

  it('reports graduate at-institution debt independently in both response surfaces', async () => {
    serve([
      {
        ...csMasters,
        debt: {
          staff_grad_plus: { all: { all_inst: { median: null }, eval_inst: { median: 96504 } } },
        },
      },
    ]);
    const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID, credential_level: 5 });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      programs: [{ median_debt_at_institution: 96504 }],
      provenance: { debt_at_institution: { cell: 'K18', variable: 'DEBT_ALL_STGP_EVAL_MDN' } },
    });
    expect(result.structuredContent).not.toMatchObject({
      programs: [{ median_debt: expect.any(Number) }],
    });
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining(
        'Median cumulative Stafford/Grad PLUS debt disbursed at this institution: $96,504',
      ),
    });
  });

  it('renders national benchmarks alongside school earnings with per-statistic availability', async () => {
    serve([
      {
        ...csBachelors,
        earnings: {
          '1_yr': {
            overall_median_earnings: 86200,
            overall_median_earnings_national: 80182,
            overall_p25_earnings_national: 'PS',
            overall_p75_earnings_national: 106060,
            working_not_enrolled: { overall_count_national: 0 },
          },
          '4_yr': { overall_median_earnings_national: null },
        },
      },
    ]);
    const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID, min_earnings: 85000 });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      programs: [
        {
          completion_1yr_median: 86200,
          completion_1yr_national: {
            median: 80182,
            p75: 106060,
            count: 0,
            availability: {
              median: 'available',
              p25: 'privacy_suppressed',
              p75: 'available',
              count: 'available',
            },
          },
          completion_4yr_national: {
            availability: {
              median: 'unavailable',
              p25: 'unavailable',
              p75: 'unavailable',
              count: 'unavailable',
            },
          },
        },
      ],
    });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain('National CIP × credential 1-year benchmark');
    expect(text).toContain('$80,182 (available)');
    expect(text).toContain('P25: Not available (privacy_suppressed)');
    expect(text).toContain('$106,060 (available)');
    expect(text).toContain('Population count: 0 (available)');
    expect(text).toContain('EARN_P25_1YR_NAT (K206)');
  });

  it('reports the provider error contract for an invalid national statistic', async () => {
    serve([
      {
        ...csBachelors,
        earnings: { '1_yr': { overall_median_earnings_national: 'not a number' } },
      },
    ]);
    const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'api_error' } },
    });
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining('Unexpected provider metric value'),
    });
  });

  it('formats output with earnings, debt, and suppression note', () => {
    const output = {
      ope6_id: null,
      metric_scope: PROGRAM_METRIC_SCOPE,
      provenance: PROGRAM_PROVENANCE,
      shown: 2,
      offset: 0,
      limit: 20,
      nextOffset: null,
      truncated: false,
      school_id: SCHOOL_ID,
      school_name: SCHOOL_NAME,
      programs: [
        {
          ...programOutcomes({}),
          code: '1107',
          title: 'Computer Science.',
          credential_level: "Bachelor's",
          earnings_1yr_median: 72000,
          median_debt: 18000,
          ipeds_awards_year1: 400,
          ipeds_awards_year2: 410,
          suppressed: false,
          earnings_availability: 'available' as const,
        },
        {
          ...programOutcomes({}),
          code: '5138',
          title:
            'Registered Nursing, Nursing Administration, Nursing Research and Clinical Nursing.',
          credential_level: "Bachelor's",
          suppressed: true,
          earnings_availability: 'privacy_suppressed' as const,
          suppression_note: 'Earnings are explicitly privacy-suppressed by the provider.',
        },
      ],
      total: 2,
      completion_1yr_reported_count: 0,
      completion_4yr_reported_count: 0,
      suppressed_count: 1,
      unavailable_count: 0,
    };
    const blocks = getProgramsTool.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('1107');
    expect(text).toContain('72,000');
    expect(text).toContain('18,000');
    expect(text).toContain('Suppression note');
    expect(text).toContain('privacy_suppressed');
  });

  it('reports current completion earnings counts before paging and leads summary and notice ahead of legacy counts', async () => {
    serve([
      {
        code: '1107',
        title: 'Computer Science.',
        credential: { level: 3, title: "Bachelor's Degree" },
        earnings: {
          '1_yr': { overall_median_earnings: 0 },
          '4_yr': { overall_median_earnings: 95000 },
          highest: { '1_yr': { overall_median_earnings: null } },
        },
        debt: { staff_grad_plus: { all: { all_inst: { median: 8510, count: 21 } } } },
      },
      {
        code: '5202',
        title: 'Business.',
        credential: { level: 5, title: "Master's Degree" },
        earnings: {
          '1_yr': { overall_median_earnings: null },
          '4_yr': { overall_median_earnings: 88000 },
          highest: { '1_yr': { overall_median_earnings: 'PS' } },
        },
        debt: {
          staff_grad_plus: {
            all: {
              all_inst: { median: null, count: null },
              eval_inst: { median: null, count: 11 },
            },
          },
        },
      },
      {
        code: '5138',
        title: 'Nursing.',
        credential: { level: 1, title: 'Undergraduate Certificate' },
        earnings: {
          '1_yr': { overall_median_earnings: null },
          '4_yr': { overall_median_earnings: null },
          highest: { '1_yr': { overall_median_earnings: null } },
        },
        debt: { staff_grad_plus: { all: { all_inst: { median: null, count: 15 } } } },
      },
    ]);

    const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID, limit: 1 });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      total: 3,
      shown: 1,
      completion_1yr_reported_count: 1,
      completion_4yr_reported_count: 2,
      suppressed_count: 1,
      unavailable_count: 2,
      programs: [
        {
          code: '1107',
          median_debt: 8510,
          median_debt_availability: 'available',
          median_debt_count: 21,
          median_debt_count_availability: 'available',
        },
      ],
    });
    const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
    expect(text).toContain(
      '**Total:** 3 | **Completion 1-yr reported:** 1 | **Completion 4-yr reported:** 2 | **Legacy earnings suppressed:** 1 | **Legacy earnings unavailable:** 2',
    );
    const notice = (result.structuredContent as { notice: string }).notice;
    expect(notice.indexOf('1 of 3')).toBeGreaterThan(-1);
    expect(notice.indexOf('2 of 3')).toBeGreaterThan(notice.indexOf('1 of 3'));
    expect(notice.indexOf('Legacy highest-credential')).toBeGreaterThan(notice.indexOf('2 of 3'));
    expect(text).toContain('Borrower count: 21 (available)');

    // Second row (graduate) exposes at-institution debt availability and borrower count
    const gradPage = await runToolContract(getProgramsTool, { id: SCHOOL_ID, offset: 1, limit: 1 });
    expect(gradPage.structuredContent).toMatchObject({
      programs: [
        {
          code: '5202',
          median_debt_at_institution_availability: 'unavailable',
          median_debt_at_institution_count: 11,
          median_debt_at_institution_count_availability: 'available',
        },
      ],
    });
    const gradText = gradPage.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
    expect(gradText).toContain(
      'Median cumulative Stafford/Grad PLUS debt disbursed at this institution: Not available (unavailable) | Borrower count: 11 (available)',
    );
  });

  describe('credential levels', () => {
    /** Live `credential: { level, title }` pairs from the API, with the label the tool renders. */
    const LIVE_CREDENTIALS: Array<[number, string, string]> = [
      [1, 'Undergraduate Certificate or Diploma', 'Undergraduate certificate'],
      [2, "Associate's Degree", "Associate's"],
      [3, "Bachelor's Degree", "Bachelor's"],
      [4, 'Post-baccalaureate Certificate', 'Post-baccalaureate certificate'],
      [5, "Master's Degree", "Master's"],
      [6, 'Doctoral Degree', 'Doctoral'],
      [7, 'First Professional Degree', 'First professional'],
      [8, 'Graduate/Professional Certificate', 'Graduate/professional certificate'],
      [
        99,
        'Non-Credential Program (Preparatory Coursework/Teacher Certification)',
        'Non-credential',
      ],
    ];

    /** The documented code for each level, as it must read in every filter description. */
    const DOCUMENTED_CODES = [
      /\b1=undergraduate certificate\b/,
      /\b2=associate\b/,
      /\b3=bachelor\b/,
      /\b4=post-baccalaureate certificate\b/,
      /\b5=master\b/,
      /\b6=doctoral\b/,
      /\b7=first professional\b/,
      /\b8=graduate\/professional certificate\b/,
      /\b99=non-credential\b/,
    ];

    /** Runs one program with the given credential and returns its label from both surfaces. */
    const labelOf = async (credential: Record<string, unknown> | undefined) => {
      serve([{ ...csBachelors, credential }]);
      const result = await runToolContract(getProgramsTool, { id: SCHOOL_ID });
      expect(result.isError).toBeFalsy();
      const { programs } = result.structuredContent as {
        programs: Array<{ credential_level: string }>;
      };
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain(`**1107** — Computer Science. (${programs[0]!.credential_level})`);
      return programs[0]!.credential_level;
    };

    it.each(LIVE_CREDENTIALS)('labels level %i (%s) as %s', async (level, title, label) => {
      expect(await labelOf({ level, title })).toBe(label);
    });

    it('labels a record without a credential as Unknown', async () => {
      expect(await labelOf(undefined)).toBe('Unknown');
    });

    it('falls back to the bare level when the level is unknown and carries no title', async () => {
      expect(await labelOf({ level: 42 })).toBe('42');
    });

    it("falls back to the record's own title when the level is unknown", async () => {
      expect(await labelOf({ level: 42, title: 'Future Credential Type' })).toBe(
        'Future Credential Type',
      );
    });

    it('filters by credential_level', async () => {
      serve([csBachelors, csMasters, businessBachelors]);
      const result = await getPrograms({ id: SCHOOL_ID, credential_level: 3 });
      expect(result.programs.map((p) => p.code)).toEqual(['1107', '5202']);
    });

    it("selects master's programs with credential_level 5", async () => {
      serve([csBachelors, csMasters, csDoctoral, businessBachelors]);
      const result = await runToolContract(getProgramsTool, {
        id: SCHOOL_ID,
        credential_level: 5,
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        total: 1,
        programs: [{ code: '1107', credential_level: "Master's" }],
      });
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain("**1107** — Computer Science. (Master's)");
    });

    it("documents the API's level codes in the credential_level filter and the field catalog", () => {
      const filterDoc = getProgramsTool.input.shape.credential_level.description ?? '';
      const [catalogEntry] = searchFieldCatalog('latest.programs.cip_4_digit.credential.level', 1);
      expect(catalogEntry?.path).toBe('latest.programs.cip_4_digit.credential.level');
      for (const doc of [filterDoc, catalogEntry!.description]) {
        for (const code of DOCUMENTED_CODES) expect(doc).toMatch(code);
        expect(doc).not.toMatch(/\b17=/);
      }
    });
  });

  it('documents that cip_code accepts both forms and returns one row per credential level', () => {
    const doc = getProgramsTool.input.shape.cip_code.description ?? '';
    expect(doc).toContain('"11.07"');
    expect(doc).toContain('"1107"');
    expect(doc).toMatch(/one row per credential level/);
  });
});
