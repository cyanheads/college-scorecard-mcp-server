/**
 * @fileoverview Tests for the listFields tool.
 * @module tests/tools/list-fields.tool.test
 */

import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import { FIELD_CATALOG } from '@/data/field-catalog.js';
import { listFieldsTool } from '@/mcp-server/tools/definitions/list-fields.tool.js';

describe('listFieldsTool', () => {
  it('reports sort support from the provider sweep and discovers pooled retention', async () => {
    const supported = await runToolContract(listFieldsTool, { query: 'unique unit id' });
    expect(supported.structuredContent).toMatchObject({
      results: expect.arrayContaining([expect.objectContaining({ path: 'id', sortable: true })]),
    });
    const bracket = await runToolContract(listFieldsTool, { query: 'by_income_level.0-30000' });
    expect(bracket.structuredContent).toMatchObject({
      results: [
        { path: 'latest.cost.net_price.public.by_income_level.0-30000', sortable: false },
        { path: 'latest.cost.net_price.private.by_income_level.0-30000', sortable: false },
      ],
      tip: expect.stringContaining('sort support'),
    });
    const retention = await runToolContract(listFieldsTool, { query: 'retention' });
    const paths = [
      'latest.student.retention_rate_suppressed.four_year.full_time_pooled',
      'latest.student.retention_rate_suppressed.lt_four_year.full_time_pooled',
    ];
    expect(retention.structuredContent).toMatchObject({
      totalMatches: 2,
      results: paths.map((path) => ({ path, type: 'float', sortable: false })),
    });
    const text = retention.content.map((block) => ('text' in block ? block.text : '')).join('\n');
    for (const path of paths) {
      const row = text.split(`**${path}**\n`)[1]?.split('\n\n')[0];
      expect(row).toContain('Type: float | Category: retention | Sortable: No');
    }
  });
  it('advertises the verified OPEID6 sort index', async () => {
    const result = await runToolContract(listFieldsTool, { query: 'ope6_id' });
    expect(result.structuredContent).toMatchObject({
      results: [{ path: 'ope6_id', sortable: true }],
    });
  });
  it('discovers program-year tuition and OPEID6 pooling identity', async () => {
    for (const [query, path] of [
      ['tuition.program_year', 'latest.cost.tuition.program_year'],
      ['ope6_id', 'ope6_id'],
      [
        'earnings.1_yr.overall_median_earnings',
        'latest.programs.cip_4_digit.earnings.1_yr.overall_median_earnings',
      ],
      [
        'earnings.4_yr.overall_median_earnings',
        'latest.programs.cip_4_digit.earnings.4_yr.overall_median_earnings',
      ],
      [
        'earnings.1_yr.working_not_enrolled.overall_count',
        'latest.programs.cip_4_digit.earnings.1_yr.working_not_enrolled.overall_count',
      ],
      [
        'earnings.4_yr.working_not_enrolled.overall_count',
        'latest.programs.cip_4_digit.earnings.4_yr.working_not_enrolled.overall_count',
      ],
    ] as const) {
      const result = await runToolContract(listFieldsTool, { query });
      expect(result.structuredContent).toMatchObject({
        results: expect.arrayContaining([expect.objectContaining({ path })]),
      });
      expect(result.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'text', text: expect.stringContaining(path) }),
        ]),
      );
    }
  });

  it('renders query syntax as literal text while preserving the structured query', async () => {
    const query = '<b>_[tuition](https://example.com)_</b>';
    const result = await runToolContract(listFieldsTool, { query });
    expect(result.structuredContent).toMatchObject({ query });
    const text = result.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n');
    expect(text).toContain('\\<b>');
    expect(text).toContain('\\_\\[tuition\\]');
    expect(text).toContain('```json');
  });
  it('returns matching fields for a known keyword', async () => {
    const ctx = createMockContext({ errors: listFieldsTool.errors });
    const input = listFieldsTool.input.parse({ query: 'tuition' });
    const result = await listFieldsTool.handler(input, ctx);
    expect(result.query).toBe('tuition');
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.totalMatches).toBeGreaterThan(0);
    for (const f of result.results) {
      expect(f).toHaveProperty('path');
      expect(f).toHaveProperty('description');
      expect(f).toHaveProperty('type');
      expect(f).toHaveProperty('sortable');
      expect(f).toHaveProperty('category');
    }
  });

  it('respects the limit parameter and enriches truncation when the cap is hit', async () => {
    const ctx = createMockContext({ errors: listFieldsTool.errors });
    const input = listFieldsTool.input.parse({ query: 'earnings', limit: 5 });
    const result = await listFieldsTool.handler(input, ctx);
    expect(result.results.length).toBeLessThanOrEqual(5);
    if (result.results.length >= 5) {
      const enrichment = getEnrichment(ctx);
      expect(enrichment.truncated).toBe(true);
      expect(enrichment.shown).toBe(result.results.length);
      expect(enrichment.cap).toBe(5);
    }
  });

  it('includes a tip when unsortable fields are present', async () => {
    const ctx = createMockContext({ errors: listFieldsTool.errors });
    const input = listFieldsTool.input.parse({ query: 'earnings' });
    const result = await listFieldsTool.handler(input, ctx);
    // If any results are unsortable, tip should be set
    const hasUnsortable = result.results.some((r) => !r.sortable);
    if (hasUnsortable) {
      expect(result.tip).toBeDefined();
      expect(result.tip).toContain('sortable=false');
    }
  });

  it('returns successful empty matches for an unknown query', async () => {
    const ctx = createMockContext({ errors: listFieldsTool.errors });
    const input = listFieldsTool.input.parse({ query: 'xyzzy_nonexistent_field_9999' });
    expect(await listFieldsTool.handler(input, ctx)).toMatchObject({
      results: [],
      totalMatches: 0,
    });
  });

  describe('enrichment on every return path', () => {
    it('emits truncation fields as false on a sub-cap result', async () => {
      const result = await runToolContract(listFieldsTool, { query: 'tuition', limit: 30 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        totalMatches: 3,
        truncated: false,
        shown: 3,
        cap: 30,
      });
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain('**truncated:** false');
      expect(text).toContain('**shown:** 3');
      expect(text).toContain('**cap:** 30');
    });

    it('marks truncation when matches fill the limit exactly', async () => {
      const result = await runToolContract(listFieldsTool, { query: 'earnings', limit: 5 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        truncated: true,
        shown: 5,
        cap: 5,
      });
    });
  });

  it('formats output with path, type, category, and sortable', () => {
    const output = {
      query: 'tuition',
      results: [
        {
          path: 'latest.cost.tuition.in_state',
          description: 'In-state tuition and fees',
          type: 'integer',
          sortable: true,
          category: 'cost',
        },
      ],
      totalMatches: 1,
      tip: undefined,
    };
    const blocks = listFieldsTool.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('latest.cost.tuition.in_state');
    expect(text).toContain('integer');
    expect(text).toContain('cost');
    expect(text).toContain('tuition');
  });

  it('maintains 118 unique catalog entries with 30 sortable fields', () => {
    expect(FIELD_CATALOG).toHaveLength(118);
    expect(new Set(FIELD_CATALOG.map((entry) => entry.path)).size).toBe(118);
    expect(FIELD_CATALOG.filter((entry) => entry.sortable)).toHaveLength(30);
  });

  it('discovers single-cohort 150% completion rates and pooled four-year companion (#69 + fold-in)', async () => {
    const result = await runToolContract(listFieldsTool, { query: '150' });
    expect(result.isError).toBeFalsy();
    const expected = [
      {
        path: 'latest.completion.completion_rate_4yr_150nt',
        type: 'float',
        category: 'completion',
        sortable: false,
      },
      {
        path: 'latest.completion.completion_rate_less_than_4yr_150nt',
        type: 'float',
        category: 'completion',
        sortable: false,
      },
      {
        path: 'latest.completion.rate_suppressed.four_year',
        type: 'float',
        category: 'completion',
        sortable: false,
      },
    ];
    expect(result.structuredContent).toMatchObject({
      results: expect.arrayContaining(expected.map((entry) => expect.objectContaining(entry))),
    });
    const text = result.content.map((block) => ('text' in block ? block.text : '')).join('\n');
    for (const entry of expected) {
      expect(text).toContain(`**${entry.path}**`);
      const row = text.split(`**${entry.path}**\n`)[1]?.split('\n\n')[0] ?? '';
      expect(row).toContain('Type: float | Category: completion | Sortable: No');
    }
    const single4yr = FIELD_CATALOG.find(
      (f) => f.path === 'latest.completion.completion_rate_4yr_150nt',
    );
    const singleLt4yr = FIELD_CATALOG.find(
      (f) => f.path === 'latest.completion.completion_rate_less_than_4yr_150nt',
    );
    expect(single4yr?.description).toMatch(/single-cohort|unpooled/i);
    expect(single4yr?.description).toMatch(/rate_suppressed/);
    expect(singleLt4yr?.description).toMatch(/single-cohort|unpooled/i);
    expect(singleLt4yr?.description).toMatch(/rate_suppressed/);
  });

  it('emits year-keyed and unsortable tips across all four combinations on both surfaces (#69)', async () => {
    const textOf = (res: Awaited<ReturnType<typeof runToolContract>>) =>
      res.content.map((block) => ('text' in block ? block.text : '')).join('\n');

    // 1. Sortable latest.* only → year-keyed tip only
    const sortableLatest = await runToolContract(listFieldsTool, { query: 'student.size' });
    const slData = sortableLatest.structuredContent as { tip?: string };
    expect(slData.tip).toBeDefined();
    expect(slData.tip).toContain('1996–2025');
    expect(slData.tip).toContain('latest.');
    expect(slData.tip).not.toContain('sortable=false');
    expect(textOf(sortableLatest)).toContain('> **Tip:**');
    expect(textOf(sortableLatest)).toContain('1996–2025');

    // 2. Unsortable + latest.* → both tips combined
    const both = await runToolContract(listFieldsTool, { query: '150' });
    const bothData = both.structuredContent as { tip?: string };
    expect(bothData.tip).toContain('sortable=false');
    expect(bothData.tip).toContain('1996–2025');
    expect(textOf(both)).toContain('sortable=false');
    expect(textOf(both)).toContain('1996–2025');

    // 3. Unsortable non-latest.* → unsortable tip only
    const unsortableNonLatest = await runToolContract(listFieldsTool, {
      query: 'institutional_characteristics.level',
    });
    const unlData = unsortableNonLatest.structuredContent as { tip?: string };
    expect(unlData.tip).toContain('sortable=false');
    expect(unlData.tip).not.toContain('1996–2025');
    expect(textOf(unsortableNonLatest)).toContain('sortable=false');
    expect(textOf(unsortableNonLatest)).not.toContain('1996–2025');

    // 4. Sortable non-latest.* → tip omitted
    for (const input of [{ query: 'ope6_id' }, { query: 'unique unit id', limit: 1 }] as const) {
      const neither = await runToolContract(listFieldsTool, input);
      expect(neither.structuredContent).not.toHaveProperty('tip');
      expect(textOf(neither)).not.toContain('> **Tip:**');
    }

    // 5. Empty results → tip omitted
    const empty = await runToolContract(listFieldsTool, { query: 'xyzzy_nonexistent_field_9999' });
    expect(empty.structuredContent).not.toHaveProperty('tip');
    expect(textOf(empty)).not.toContain('> **Tip:**');
  });

  it('documents retired series, adds women share, fixes age_entry type, clarifies consumer_rate, and lists all 12 locale codes (#75)', async () => {
    const byPath = new Map(FIELD_CATALOG.map((entry) => [entry.path, entry]));

    for (const path of [
      'latest.student.demographics.female_share',
      'latest.student.demographics.first_generation',
      'latest.student.demographics.age_entry',
    ]) {
      const entry = byPath.get(path);
      expect(entry).toBeDefined();
      expect(entry!.description).toContain('2016–17');
      expect(entry!.description).toContain('NSLDS');
      expect(entry!.description).toMatch(/discontinued/i);
    }
    expect(byPath.get('latest.student.demographics.age_entry')?.type).toBe('integer');

    const gt25k = byPath.get('latest.earnings.6_yrs_after_entry.percent_greater_than_25000');
    expect(gt25k?.description).toContain('2013–14');
    expect(gt25k?.description).toContain('Treasury');
    expect(gt25k?.description).toContain('2016 dollars');
    expect(gt25k?.description).toMatch(/discontinued/i);
    expect(gt25k?.description).toContain('latest.earnings.6_yrs_after_entry.gt_threshold');

    const women = byPath.get('latest.student.demographics.women');
    expect(women).toMatchObject({
      path: 'latest.student.demographics.women',
      type: 'float',
      category: 'demographics',
      sortable: false,
    });
    const femaleQuery = await runToolContract(listFieldsTool, { query: 'female' });
    expect(femaleQuery.structuredContent).toMatchObject({
      results: expect.arrayContaining([
        expect.objectContaining({ path: 'latest.student.demographics.female_share' }),
        expect.objectContaining({ path: 'latest.student.demographics.women', sortable: false }),
      ]),
    });

    const consumerRate = byPath.get('latest.completion.consumer_rate');
    expect(consumerRate?.sortable).toBe(true);
    expect(consumerRate?.description).toMatch(/website/i);
    expect(consumerRate?.description).toMatch(/not defined in the data dictionary/i);
    expect(consumerRate?.description).toContain('rate_suppressed.overall');

    const locale = byPath.get('school.locale');
    expect(locale?.sortable).toBe(true);
    for (const code of [
      '11=city-large',
      '12=city-midsize',
      '13=city-small',
      '21=suburb-large',
      '22=suburb-midsize',
      '23=suburb-small',
      '31=town-fringe',
      '32=town-distant',
      '33=town-remote',
      '41=rural-fringe',
      '42=rural-distant',
      '43=rural-remote',
    ]) {
      expect(locale?.description).toContain(code);
    }
  });

  it('lists all 9 graduate and high-school benchmark earnings fields and program debt borrower counts (#74 + fold-in)', async () => {
    const byPath = new Map(FIELD_CATALOG.map((entry) => [entry.path, entry]));
    const earningsExpected: Array<{
      path: string;
      type: 'integer' | 'float';
      sortable: boolean;
    }> = [
      { path: 'latest.earnings.1_yr_after_completion.median', type: 'integer', sortable: false },
      { path: 'latest.earnings.4_yrs_after_completion.median', type: 'integer', sortable: true },
      { path: 'latest.earnings.5_yrs_after_completion.median', type: 'integer', sortable: false },
      { path: 'latest.earnings.7_yrs_after_completion.median', type: 'integer', sortable: false },
      { path: 'latest.earnings.hsearn.threshold.state', type: 'integer', sortable: false },
      { path: 'latest.earnings.hsearn.threshold.national', type: 'integer', sortable: false },
      { path: 'latest.earnings.6_yrs_after_entry.gt_threshold', type: 'float', sortable: false },
      { path: 'latest.earnings.8_yrs_after_entry.gt_threshold', type: 'float', sortable: false },
      { path: 'latest.earnings.10_yrs_after_entry.gt_threshold', type: 'float', sortable: false },
    ];
    for (const expected of earningsExpected) {
      const entry = byPath.get(expected.path);
      expect(entry).toMatchObject({ ...expected, category: 'earnings' });
      if (expected.path.endsWith('.gt_threshold')) {
        expect(entry?.description).toMatch(/national high-school-graduate benchmark/i);
      }
    }

    const sortableCheck = await runToolContract(listFieldsTool, {
      query: '4_yrs_after_completion',
    });
    expect(sortableCheck.structuredContent).toMatchObject({
      results: [
        expect.objectContaining({
          path: 'latest.earnings.4_yrs_after_completion.median',
          type: 'integer',
          sortable: true,
        }),
      ],
    });

    for (const path of [
      'latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.count',
      'latest.programs.cip_4_digit.debt.staff_grad_plus.all.eval_inst.count',
    ]) {
      expect(byPath.get(path)).toMatchObject({
        path,
        type: 'integer',
        category: 'programs',
        sortable: false,
      });
    }
  });
});
