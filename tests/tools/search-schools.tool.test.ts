/**
 * @fileoverview Tests for the searchSchools tool.
 * @module tests/tools/search-schools.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { searchSchoolsTool } from '@/mcp-server/tools/definitions/search-schools.tool.js';
import {
  normalizeSchoolName,
  normalizeSearchOptions,
  stripNameStopWords,
} from '@/services/scorecard/input-normalization.js';

const textOf = (result: Awaited<ReturnType<typeof runToolContract>>) =>
  result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');

const mockSearchSchools = vi.fn();
vi.mock('@/services/scorecard/scorecard-service.js', () => ({
  getScorecardService: () => ({ searchSchools: mockSearchSchools }),
}));

const makeResponse = (overrides: Record<string, unknown>[] = [{}]) => ({
  metadata: { total: overrides.length, page: 0, per_page: 20 },
  results: overrides.map((o) => ({
    id: 236948,
    'school.name': 'University of Washington',
    'school.city': 'Seattle',
    'school.state': 'WA',
    'school.ownership': 1,
    'school.degrees_awarded.predominant': 3,
    'latest.student.size': 47000,
    'latest.admissions.admission_rate.overall': 0.52,
    'latest.cost.tuition.in_state': 11839,
    'latest.cost.tuition.out_of_state': 38614,
    'latest.cost.avg_net_price.overall': 15000,
    'latest.aid.median_debt.completers.overall': 17000,
    'latest.earnings.6_yrs_after_entry.median': 50000,
    ...o,
  })),
});

describe('searchSchoolsTool', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('returns a list of schools for a basic query', async () => {
    mockSearchSchools.mockResolvedValue(makeResponse());
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({ query: 'University of Washington' });
    const result = await searchSchoolsTool.handler(input, ctx);
    expect(result.schools.length).toBe(1);
    expect(result.schools[0]!.name).toBe('University of Washington');
    expect(result.schools[0]!.ownership).toBe('Public');
    expect(result.schools[0]!.degree_level).toBe("Bachelor's");
    expect(result.total).toBe(1);
  });

  it('applies optional filters (state, ownership, degree_level)', async () => {
    mockSearchSchools.mockResolvedValue(makeResponse());
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({
      state: 'WA',
      ownership: 1,
      degree_level: 3,
      per_page: 10,
      page: 0,
    });
    const result = await searchSchoolsTool.handler(input, ctx);
    expect(mockSearchSchools).toHaveBeenCalledOnce();
    expect(result.schools.length).toBeGreaterThanOrEqual(0);
  });

  it('uses default values for per_page and page', async () => {
    mockSearchSchools.mockResolvedValue(makeResponse());
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({});
    expect(input.per_page).toBe(20);
    expect(input.page).toBe(0);
    await searchSchoolsTool.handler(input, ctx);
    expect(mockSearchSchools).toHaveBeenCalledOnce();
  });

  it('rejects unrecognized input keys at the root (strict input schema)', () => {
    expect(() => searchSchoolsTool.input.parse({ query: 'x', bogus_key: 1 })).toThrow(
      /unrecognized_keys|Unrecognized/i,
    );
  });

  it('handles sparse upstream records with missing optional fields', async () => {
    mockSearchSchools.mockResolvedValue(
      makeResponse([
        {
          id: 999,
          'school.name': 'Sparse College',
          'school.city': undefined,
          'school.state': undefined,
          'school.ownership': 1,
          'school.degrees_awarded.predominant': 3,
          'latest.student.size': null,
          'latest.admissions.admission_rate.overall': null,
          'latest.cost.tuition.in_state': null,
          'latest.cost.tuition.out_of_state': null,
          'latest.cost.avg_net_price.overall': null,
          'latest.aid.median_debt.completers.overall': null,
          'latest.earnings.6_yrs_after_entry.median': null,
        },
      ]),
    );
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({ query: 'Sparse College' });
    const result = await searchSchoolsTool.handler(input, ctx);
    expect(result.schools[0]!.enrollment).toBeUndefined();
    expect(result.schools[0]!.admission_rate).toBeUndefined();
    expect(result.schools[0]!.tuition_in_state).toBeUndefined();
  });

  it('enriches a notice when no schools are returned', async () => {
    mockSearchSchools.mockResolvedValue(makeResponse([]));
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({ query: 'ZZZ nonexistent' });
    const result = await searchSchoolsTool.handler(input, ctx);
    expect(result.schools.length).toBe(0);
    expect(getEnrichment(ctx).notice).toBeDefined();
  });

  it('enriches total and truncation when a page fills to per_page', async () => {
    const response = makeResponse(Array.from({ length: 3 }, () => ({})));
    response.metadata.total = 42;
    response.metadata.per_page = 3;
    mockSearchSchools.mockResolvedValue(response);
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({ query: 'University', per_page: 3 });
    await searchSchoolsTool.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.totalCount).toBe(42);
    expect(enrichment.truncated).toBe(true);
    expect(enrichment.shown).toBe(3);
    expect(enrichment.cap).toBe(3);
  });

  it('throws api_error when the service rejects', async () => {
    mockSearchSchools.mockRejectedValue(Object.assign(new Error('API error'), { code: -32603 }));
    const ctx = createMockContext({ errors: searchSchoolsTool.errors });
    const input = searchSchoolsTool.input.parse({});
    await expect(searchSchoolsTool.handler(input, ctx)).rejects.toThrow();
  });

  describe('enrichment on every return path', () => {
    it('emits truncation fields as false on a sub-cap result', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse());
      const result = await runToolContract(searchSchoolsTool, {
        query: 'University of Washington',
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        total: 1,
        truncated: false,
        shown: 1,
        cap: 20,
        totalCount: 1,
      });
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain('**truncated:** false');
      expect(text).toContain('**shown:** 1');
      expect(text).toContain('**cap:** 20');
    });

    it('marks truncation when more pages remain', async () => {
      const response = makeResponse(Array.from({ length: 3 }, () => ({})));
      response.metadata = { total: 5, page: 0, per_page: 3 };
      mockSearchSchools.mockResolvedValue(response);
      const result = await runToolContract(searchSchoolsTool, { query: 'University', per_page: 3 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ truncated: true, shown: 3, cap: 3 });
    });

    it('does not mark a full final page as truncated', async () => {
      const response = makeResponse(Array.from({ length: 3 }, () => ({})));
      response.metadata = { total: 3, page: 0, per_page: 3 };
      mockSearchSchools.mockResolvedValue(response);
      const result = await runToolContract(searchSchoolsTool, { query: 'University', per_page: 3 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ truncated: false, shown: 3, cap: 3 });
    });

    it('emits truncation fields on an empty result with the recovery notice', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse([]));
      const result = await runToolContract(searchSchoolsTool, { query: 'ZZZ nonexistent' });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        total: 0,
        truncated: false,
        shown: 0,
        cap: 20,
      });
      const text = textOf(result);
      expect(text).toContain('No school name matched');
    });
  });

  it('formats output with school names, IDs, and reported acceptance rate (#80)', () => {
    const output = {
      total: 2,
      page: 0,
      per_page: 20,
      schools: [
        {
          id: 236948,
          name: 'University of Washington',
          city: 'Seattle',
          state: 'WA',
          ownership: 'Public',
          degree_level: "Bachelor's",
          enrollment: 47000,
          admission_rate: 0.8664,
          tuition_in_state: 11839,
          tuition_out_of_state: 38614,
          net_price_overall: 15000,
          median_debt: 17000,
          earnings_6yr_median: 50000,
        },
        {
          id: 100001,
          name: 'Zero Rate College',
          ownership: 'Private nonprofit',
          degree_level: "Bachelor's",
          admission_rate: 0,
        },
      ],
    };
    const blocks = searchSchoolsTool.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('University of Washington');
    expect(text).toContain('236948');
    expect(text).toContain('Public');
    expect(text).toContain('47');
    expect(text).toContain('**Acceptance Rate:** 86.6% | Reported value: 0.8664');
    expect(text).toContain('**Acceptance Rate:** 0.0% | Reported value: 0');

    const missingRate = searchSchoolsTool.format!({
      total: 1,
      page: 0,
      per_page: 20,
      schools: [
        {
          id: 100002,
          name: 'Open Admissions College',
          ownership: 'Public',
          degree_level: "Associate's",
        },
      ],
    });
    const missingText = (missingRate[0] as { text: string }).text;
    expect(missingText).not.toContain('Acceptance Rate:');
    expect(missingText).not.toContain('| Reported value:');
  });

  describe('input normalization characterization and replay (#62, #70, #72)', () => {
    it('preserves existing ampersand spacing, blank unsetting, and sort direction-case normalization', () => {
      expect(normalizeSearchOptions({ name: '   ' })).toMatchObject({
        name: undefined,
        sort: undefined,
      });
      expect(normalizeSearchOptions({ name: 'Texas A&M' }).name).toBe('Texas A & M');
      expect(normalizeSearchOptions({ name: 'North Carolina A&T' }).name).toBe(
        'North Carolina A & T',
      );
      expect(normalizeSearchOptions({ name: '&' }).name).toBe('&');
      expect(normalizeSearchOptions({ name: '& &' }).name).toBe('& &');
      expect(normalizeSearchOptions({ name: 'William & Mary' }).name).toBe('William & Mary');
      expect(normalizeSearchOptions({ sort: 'id:ASC' })).toMatchObject({
        name: undefined,
        sort: 'id:asc',
      });
      expect(normalizeSearchOptions({ sort: '   ' })).toMatchObject({
        name: undefined,
        sort: undefined,
      });
    });

    it('defaults sort to latest.student.size:desc iff normalized name is present and sort is omitted or blank (#70)', () => {
      expect(normalizeSearchOptions({ name: 'Columbia' }).sort).toBe('latest.student.size:desc');
      expect(normalizeSearchOptions({ name: 'Columbia', sort: '   ' }).sort).toBe(
        'latest.student.size:desc',
      );
      expect(
        normalizeSearchOptions({
          name: 'Columbia',
          sort: 'latest.cost.avg_net_price.overall:ASC',
        }).sort,
      ).toBe('latest.cost.avg_net_price.overall:asc');
      expect(normalizeSearchOptions({}).sort).toBeUndefined();
      expect(normalizeSearchOptions({ name: '   ' }).sort).toBeUndefined();
      expect(normalizeSearchOptions({ state: 'WA' }).sort).toBeUndefined();
    });

    it.each([
      ['University of Minnesota, Twin Cities', 'University of Minnesota Twin Cities'],
      ['"University of Washington"', 'University of Washington'],
      ['“University of Washington”', 'University of Washington'],
      ['MIT*', 'MIT'],
      ['Texas A&M, "College Station"*', 'Texas A & M College Station'],
      ["University of Hawai'i", 'University of Hawai i'],
      ['University of Hawaiʻi', 'University of Hawaii'],
      ['Kapiʻolani', 'Kapiolani'],
      ['University of Hawai’i', 'University of Hawai i'],
      ['University of Hawaiʼi', 'University of Hawai i'],
      ['University of Hawai‘i', 'University of Hawai i'],
      ["Kaua'i", 'Kaua i'],
      ['Kauaʻi', 'Kauai'],
      ['ʻ', 'ʻ'],
      ["Tohono O'odham", 'Tohono O odham'],
      ['Tohono O’odham', 'Tohono O odham'],
      ["O'o'o", 'O o o'],
      ['D’Youville', "D'Youville"],
      ["D'Youville", "D'Youville"],
      ['St. John’s University', "St. John's University"],
      ["St. John's University", "St. John's University"],
      ['Saint Martin’s University', "Saint Martin's University"],
      ['O’Neill', "O'Neill"],
      ["O'Neill", "O'Neill"],
      ['  University  of   Minnesota,  Twin Cities  ', 'University of Minnesota Twin Cities'],
    ])('normalizes school name %s -> %s (#72)', (raw, expected) => {
      const normalized = normalizeSearchOptions({ name: raw });
      expect(normalized.name).toBe(expected);
      // Normalization must stay idempotent because ScorecardService re-normalizes options.
      expect(normalizeSearchOptions(normalized).name).toBe(expected);
    });

    it.each([',', ' , ', '***', '""', '", *"', '“”*', '“, ”', ' , * " “ ” '])(
      'rejects upstream-500 punctuation-only query %j with api_validation before fetch (#72)',
      async (query) => {
        const result = await runToolContract(searchSchoolsTool, { query });
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({
          error: {
            code: JsonRpcErrorCode.ValidationError,
            data: { reason: 'api_validation' },
          },
        });
        expect(mockSearchSchools).not.toHaveBeenCalled();
      },
    );

    it.each(['“”', '“', '”'])(
      'preserves curly-quotes-only query %j without throwing api_validation (#72)',
      async (query) => {
        mockSearchSchools.mockResolvedValue(makeResponse([]));
        const result = await runToolContract(searchSchoolsTool, { query });
        expect(result.isError).toBeFalsy();
        expect(mockSearchSchools).toHaveBeenCalledOnce();
        expect(mockSearchSchools.mock.calls[0]![0]).toMatchObject({
          name: query,
          sort: 'latest.student.size:desc',
        });
        expect(result.structuredContent).toMatchObject({
          total: 0,
          schools: [],
          query: { query, sort: 'latest.student.size:desc' },
        });
      },
    );

    it('keeps whitespace-only query unset without error or default sort (#70, #72)', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse());
      const result = await runToolContract(searchSchoolsTool, { query: '   ' });
      expect(result.isError).toBeFalsy();
      expect(mockSearchSchools).toHaveBeenCalledOnce();
      const sentOptions = mockSearchSchools.mock.calls[0]![0] as Record<string, unknown>;
      expect(sentOptions.name).toBeUndefined();
      expect(sentOptions.sort).toBeUndefined();
      const query = (result.structuredContent as { query: Record<string, unknown> }).query;
      expect(query).not.toHaveProperty('query');
      expect(query).not.toHaveProperty('sort');
    });
  });

  describe('default sort echo and group-scoped ordering notice (#70, #71)', () => {
    it('echoes default sort on both surfaces without firing the #71 notice', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse());
      const result = await runToolContract(searchSchoolsTool, { query: 'Columbia' });
      expect(result.isError).toBeFalsy();
      expect(mockSearchSchools.mock.calls[0]![0]).toMatchObject({
        name: 'Columbia',
        sort: 'latest.student.size:desc',
      });
      expect(result.structuredContent).toMatchObject({
        query: { query: 'Columbia', sort: 'latest.student.size:desc' },
      });
      expect((result.structuredContent as { notice?: string }).notice).toBeUndefined();
      const text = textOf(result);
      expect(text).toContain('"sort":"latest.student.size:desc"');
      expect(text).not.toContain('name-match groups');
    });

    it('treats blank sort with query as omitted (applies #70 default, omits #71 notice)', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse());
      const result = await runToolContract(searchSchoolsTool, { query: 'MIT', sort: '   ' });
      expect(result.structuredContent).toMatchObject({
        query: { query: 'MIT', sort: 'latest.student.size:desc' },
      });
      expect((result.structuredContent as { notice?: string }).notice).toBeUndefined();
    });

    it.each(['latest.cost.avg_net_price.overall:asc', 'latest.student.size:desc'])(
      'emits the group-scoped ordering notice on both surfaces for query + explicit sort %s (#71)',
      async (sort) => {
        mockSearchSchools.mockResolvedValue(makeResponse());
        const result = await runToolContract(searchSchoolsTool, {
          query: 'community college',
          sort,
        });
        expect(result.isError).toBeFalsy();
        const notice = (result.structuredContent as { notice?: string }).notice;
        expect(notice).toBeDefined();
        expect(notice).toContain('name-match groups');
        expect(notice).toMatch(/drop query.*degree_level.*ownership.*state/i);
        expect(notice).toMatch(/read every page.*order.*locally/i);
        const text = textOf(result);
        expect(text).toContain('name-match groups');
        expect(text).toContain('degree_level');
      },
    );

    it('omits the #71 notice when sort is used without query or with blank query', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse());
      for (const input of [
        { state: 'WA', sort: 'latest.cost.avg_net_price.overall:asc' },
        { query: '   ', sort: 'latest.cost.avg_net_price.overall:asc' },
      ]) {
        const result = await runToolContract(searchSchoolsTool, input);
        expect((result.structuredContent as { notice?: string }).notice).toBeUndefined();
        expect(textOf(result)).not.toContain('name-match groups');
      }
    });
  });

  describe('stop-word retry on zero matches (#72)', () => {
    it.each([
      ['The Ohio State University', 'Ohio State University'],
      ['William and Mary', 'William Mary'],
      ['"The University of Hawaiʻi, Manoa"', 'University of Hawaii Manoa'],
    ])(
      'retries once without standalone the/and on total === 0 and echoes retried name (%s -> %s)',
      async (query, retriedName) => {
        mockSearchSchools
          .mockResolvedValueOnce(makeResponse([]))
          .mockResolvedValueOnce(makeResponse([{ id: 204796, 'school.name': retriedName }]));
        const result = await runToolContract(searchSchoolsTool, { query, state: 'OH' });
        expect(result.isError).toBeFalsy();
        expect(mockSearchSchools).toHaveBeenCalledTimes(2);
        expect(mockSearchSchools.mock.calls[1]![0]).toMatchObject({
          name: retriedName,
          state: 'OH',
          sort: 'latest.student.size:desc',
        });
        expect(result.structuredContent).toMatchObject({
          total: 1,
          query: { query: retriedName, state: 'OH', sort: 'latest.student.size:desc' },
        });
        expect((result.structuredContent as { notice?: string }).notice).toBeUndefined();
        expect(textOf(result)).toContain(`"query":${JSON.stringify(retriedName)}`);
      },
    );

    it('does not retry when Pass 1 hits (official name containing the/and)', async () => {
      mockSearchSchools.mockResolvedValue(
        makeResponse([{ id: 190372, 'school.name': 'Cooper Union' }]),
      );
      const query = 'The Cooper Union for the Advancement of Science and Art';
      const result = await runToolContract(searchSchoolsTool, { query });
      expect(mockSearchSchools).toHaveBeenCalledOnce();
      expect(result.structuredContent).toMatchObject({
        total: 1,
        query: { query },
      });
    });

    it('does not retry on an exhausted page where total > 0', async () => {
      mockSearchSchools.mockResolvedValue({
        metadata: { total: 6, page: 5, per_page: 20 },
        results: [],
      });
      const result = await runToolContract(searchSchoolsTool, {
        query: 'The Ohio State University',
        page: 5,
      });
      expect(mockSearchSchools).toHaveBeenCalledOnce();
      expect((result.structuredContent as { notice?: string }).notice).toContain(
        'This school page is exhausted.',
      );
    });

    it.each(['The', 'and', 'the and', 'The & And', 'THE AND', 'Athens State', "The's College"])(
      'does not retry on stopword-only or unaffected query %j when total === 0',
      async (query) => {
        mockSearchSchools.mockResolvedValue(makeResponse([]));
        await runToolContract(searchSchoolsTool, { query });
        expect(mockSearchSchools).toHaveBeenCalledOnce();
      },
    );
  });

  describe('empty-result recovery notices (#68)', () => {
    it.each([
      { label: 'query-only miss', input: { query: 'Univeristy of Michigan Ann Arbor' } },
      {
        label: 'query + explicit sort miss',
        input: { query: 'Univeristy of Michigan Ann Arbor', sort: 'latest.student.size:desc' },
      },
      {
        label: 'query + blank optional filters miss',
        input: {
          query: 'Univeristy of Michigan Ann Arbor',
          state: '   ',
          zip: '',
          distance: ' ',
          cip_code: '  ',
        },
      },
    ])('emits name-specific notice for $label on both surfaces', async ({ input }) => {
      mockSearchSchools.mockResolvedValue(makeResponse([]));
      const result = await runToolContract(searchSchoolsTool, input);
      const notice = (result.structuredContent as { notice?: string }).notice;
      expect(notice).toBeDefined();
      expect(notice).toContain('No school name matched');
      expect(notice).toMatch(/spelling/i);
      expect(notice).toMatch(/shorter distinctive fragment/i);
      expect(notice).not.toContain('applied filters');
      const text = textOf(result);
      expect(text).toContain('No school name matched');
      expect(text).not.toContain('applied filters');
    });

    it('runs #68 notice after #72 retry when retry also misses', async () => {
      mockSearchSchools.mockResolvedValue(makeResponse([]));
      const result = await runToolContract(searchSchoolsTool, {
        query: 'The Univeristy of Michigan Ann Arbor',
      });
      expect(mockSearchSchools).toHaveBeenCalledTimes(2);
      expect(result.structuredContent).toMatchObject({
        query: { query: 'Univeristy of Michigan Ann Arbor' },
        notice: expect.stringContaining('No school name matched'),
      });
    });

    it.each([
      { query: 'Michigan', state: 'WA' },
      { query: 'Michigan', ownership: 1 },
      { query: 'Michigan', degree_level: 3 },
      { query: 'Michigan', size_range: { min: 1000, max: 5000 } },
      { query: 'Michigan', acceptance_rate_range: { min: 0.1, max: 0.2 } },
      { query: 'Michigan', zip: '98105' },
      { query: 'Michigan', cip_code: '11.07' },
      { query: 'Michigan', men_only: true },
      { query: 'Michigan', women_only: false },
      { query: 'Michigan', operating: false },
      { query: 'Michigan', hbcu: true },
      { query: 'Michigan', locale: 'rural' as const },
      { query: 'Michigan', max_net_price: 5000 },
      { query: 'Michigan', min_completion_rate: 0.9 },
      { state: 'WA' },
    ])('keeps filter-removal notice when another filter is active: %j', async (input) => {
      mockSearchSchools.mockResolvedValue(makeResponse([]));
      const result = await runToolContract(searchSchoolsTool, input);
      const notice = (result.structuredContent as { notice?: string }).notice;
      expect(notice).toContain('No schools matched the applied filters.');
      expect(textOf(result)).toContain('No schools matched the applied filters.');
    });

    it('keeps exhausted-page notice when total > 0', async () => {
      mockSearchSchools.mockResolvedValue({
        metadata: { total: 5, page: 2, per_page: 2 },
        results: [],
      });
      const result = await runToolContract(searchSchoolsTool, {
        query: 'Michigan',
        page: 2,
        per_page: 2,
      });
      const notice = (result.structuredContent as { notice?: string }).notice;
      expect(notice).toContain('This school page is exhausted. Valid page range: 0–2.');
      expect(notice).not.toContain('No school name matched');
    });
  });

  describe('input descriptions (#70, #71, #72, #73)', () => {
    it('documents normalization, default/group-scoped sort, and institution-level completion window', () => {
      const shape = searchSchoolsTool.input.shape;
      const queryDesc = shape.query.description ?? '';
      const sortDesc = shape.sort.description ?? '';
      const completionDesc = shape.min_completion_rate.description ?? '';

      expect(queryDesc).not.toContain('all words must appear');
      expect(queryDesc).toMatch(/the.*and/i);

      expect(sortDesc).not.toContain('Omission keeps provider ordering');
      expect(sortDesc).toContain('latest.student.size:desc');
      expect(sortDesc).toContain('name-match groups');

      expect(completionDesc).toMatch(/institution level/i);
      expect(completionDesc).toMatch(/four-year/i);
      expect(completionDesc).toMatch(/less-than-four-year/i);
    });
  });

  describe('stripNameStopWords direct unit checks and linear-time regex scaling (#72)', () => {
    it.each([
      ['The Ohio State University', 'Ohio State University'],
      ['William and Mary', 'William Mary'],
      ['THE University AND College', 'University College'],
      ['The', undefined],
      ['and', undefined],
      ['the and', undefined],
      ['The & And', undefined],
      ['The - and', undefined],
      ['Athens State University', undefined],
      ['Vanderbilt University', undefined],
      ["The's College", undefined],
      ['A-and-B Institute', undefined],
    ])('stripNameStopWords(%j) -> %j', (input, expected) => {
      expect(stripNameStopWords(input)).toBe(expected);
    });

    it('keeps normalizeSchoolName and stripNameStopWords linear across worst-case 5k -> 320k inputs', () => {
      const cpuUs = (fn: () => void, reps: number): number => {
        const start = process.threadCpuUsage();
        for (let i = 0; i < reps; i++) fn();
        const delta = process.threadCpuUsage(start);
        return delta.user + delta.system;
      };
      const bestUs = (fn: () => void, reps: number): number => {
        let best = Number.POSITIVE_INFINITY;
        for (let trial = 0; trial < 5; trial++) {
          const elapsed = cpuUs(fn, reps);
          if (elapsed < best) best = elapsed;
        }
        return best;
      };
      const repeatTo = (unit: string, targetLen: number): string =>
        unit.repeat(Math.max(1, Math.ceil(targetLen / unit.length))).slice(0, targetLen);

      const shapes: Array<{
        name: string;
        build: (len: number) => string;
        run: (s: string) => void;
      }> = [
        {
          name: 'repeated vowel-apostrophe-vowel and punctuation openers',
          build: (len) => `“${repeatTo('a\'e, "*ʻ', len)}b`,
          run: (s) => {
            normalizeSchoolName(s);
          },
        },
        {
          name: 'repeated joined ampersands and overlapping stop-word prefixes',
          build: (len) => repeatTo('A&B the and these android ', len),
          run: (s) => {
            const normalized = normalizeSchoolName(s);
            if (normalized) stripNameStopWords(normalized);
          },
        },
        {
          name: 'line-break section shape (§1 x + newline)',
          build: (len) => `${repeatTo('§1 x', len)}\ny`,
          run: (s) => {
            const normalized = normalizeSchoolName(s);
            if (normalized) stripNameStopWords(normalized);
          },
        },
        {
          name: 'repeated whitespace CRLF line-break shape with terminal token',
          build: (len) => `${repeatTo('  \r\n', len)}x`,
          run: (s) => {
            const normalized = normalizeSchoolName(s);
            if (normalized) stripNameStopWords(normalized);
          },
        },
      ];

      const sizes = [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000];
      for (const shape of shapes) {
        // Warm up JIT across doubling steps before measuring the 64x span.
        const inputs = sizes.map((len) => shape.build(len));
        for (const sample of inputs) shape.run(sample);

        const small = inputs[0]!;
        const large = inputs[inputs.length - 1]!;
        const baseUs = bestUs(() => shape.run(small), 4);
        const largeUs = bestUs(() => shape.run(large), 4);
        const ratio = largeUs / Math.max(baseUs, 100);
        expect(ratio, `${shape.name}: base=${baseUs}us, large=${largeUs}us`).toBeLessThan(256);
      }
    }, 0);
  });
});
