/**
 * @fileoverview Tests for the lookupCip tool.
 * @module tests/tools/lookup-cip.tool.test
 */

import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import { CIP_ALIASES, CIP_CODES, CIP_SPECIALIZATIONS, searchCipCodes } from '@/data/cip-codes.js';
import { lookupCipTool } from '@/mcp-server/tools/definitions/lookup-cip.tool.js';
import official from '../fixtures/cip-2020.json' with { type: 'json' };

describe('lookupCipTool', () => {
  it.each(['11.0701', '110701'])(
    'groups specialization %s and echoes the effective query',
    async (query) => {
      const result = await runToolContract(lookupCipTool, { query, limit: 1 });
      const notice = `CIP code ${query} was grouped under the four-digit code 11.07.`;
      expect(result.structuredContent).toMatchObject({
        query: '11.07',
        queryContext: { query: '11.07', limit: 1, offset: 0 },
        results: [{ code: '11.07', title: 'Computer Science.' }],
        totalMatches: 1,
        truncated: false,
        notice,
      });
      expect(
        result.content.map((block) => ('text' in block ? block.text : '')).join('\n'),
      ).toContain(notice);
    },
  );

  it.each([
    ['110701', '11.07', 1, 'This CIP offset is exhausted; use offset 0 to restart.'],
    ['999999', '99.99', 0, 'No CIP codes matched.'],
  ] as const)(
    'keeps grouping and recovery guidance for empty pages of %s',
    async (query, group, totalMatches, guidance) => {
      const result = await runToolContract(lookupCipTool, { query, offset: 3 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        query: group,
        results: [],
        totalMatches,
        offset: 3,
      });
      for (const text of [
        (result.structuredContent as { notice?: string } | undefined)?.notice,
        result.content.map((block) => ('text' in block ? block.text : '')).join('\n'),
      ]) {
        expect(text).toContain(query);
        expect(text).toContain(guidance);
      }
    },
  );
  it('walks all capped pages in relevance order without duplicates', async () => {
    const expected = searchCipCodes('science', Infinity).map((entry) => entry.code);
    expect(expected.length).toBeGreaterThan(50);
    const codes: string[] = [];
    let offset = 0;
    for (;;) {
      const result = await runToolContract(lookupCipTool, {
        query: 'science',
        limit: 1000,
        offset,
      });
      expect(result.isError).toBeFalsy();
      const data = result.structuredContent as { results: { code: string }[]; nextOffset?: number };
      expect(result.structuredContent).toMatchObject({
        totalMatches: expected.length,
        offset,
        queryContext: { query: 'science', limit: 50, offset },
      });
      const text = result.content
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('\n');
      expect(text).toContain(`**Offset:** ${offset}`);
      codes.push(...data.results.map((row) => row.code));
      if (data.nextOffset === undefined) break;
      expect(data.nextOffset).toBe(offset + 50);
      expect(text).toContain(`**Next offset:** ${data.nextOffset}`);
      offset = data.nextOffset;
      if (offset > expected.length) throw new Error('Continuation exceeded total');
    }
    expect(codes).toEqual(expected);
    expect(new Set(codes).size).toBe(codes.length);
    for (const offset of [expected.length, expected.length + 1]) {
      const result = await runToolContract(lookupCipTool, { query: 'science', offset });
      expect(result.structuredContent).toMatchObject({
        results: [],
        totalMatches: expected.length,
        offset,
        truncated: false,
        shown: 0,
      });
      expect(result.structuredContent).not.toHaveProperty('nextOffset');
      const text = result.content
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('\n');
      expect(text).toContain(`**Offset:** ${offset}`);
      expect(text).not.toContain('**Next offset:**');
    }
  });

  it.each([
    { query: '' },
    { query: 'law', offset: -1 },
    { query: 'law', offset: 0.5 },
    { query: 'law', limit: 1001 },
  ])('rejects invalid selectors %j', async (input) => {
    const result = await runToolContract(lookupCipTool, input);
    expect(result.isError).toBe(true);
    expect(result.content.some((block) => block.type === 'text' && block.text.length > 0)).toBe(
      true,
    );
  });
  it('preserves verified descendant aliases and exact-match precedence', () => {
    expect(Object.values(CIP_ALIASES).flat().length).toBeGreaterThanOrEqual(15);
    for (const [code, aliases] of Object.entries(CIP_ALIASES))
      for (const alias of aliases)
        expect(searchCipCodes(alias.title.replace(/\.$/, ''))[0]?.code).toBe(code);
    expect(searchCipCodes('11.07')[0]?.code).toBe('11.07');
    expect(searchCipCodes('1107')[0]?.code).toBe('11.07');
    for (const [code, title] of Object.entries(official.descendants))
      expect(CIP_ALIASES[code.slice(0, 5)]).toContainEqual({ code, title });
  });

  it('omits continuation when matches end exactly at the cap', async () => {
    const result = await runToolContract(lookupCipTool, { query: '14.23', limit: 1 });
    expect(result.structuredContent).toMatchObject({
      totalMatches: 1,
      shown: 1,
      cap: 1,
      truncated: false,
      offset: 0,
    });
    expect(result.structuredContent).not.toHaveProperty('nextOffset');
    expect(
      result.content.some(
        (block) => block.type === 'text' && block.text.includes('**Next offset:**'),
      ),
    ).toBe(false);
  });

  it('keeps raw query data while escaping query and trailer presentation', async () => {
    const query = '*law*';
    const result = await runToolContract(lookupCipTool, { query });
    expect(result.structuredContent).toMatchObject({
      query,
      results: [],
      totalMatches: 0,
      queryContext: { query, offset: 0, limit: 20 },
      truncated: false,
    });
    const text = result.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n');
    expect(text).toContain('\\*law\\*');
    expect(text).toContain('No CIP codes matched.');
    expect(text).toContain('```json\n{"query":"*law*","limit":20,"offset":0}\n```');
    const formatted = lookupCipTool.format!({
      query: 'law',
      totalMatches: 1,
      offset: 0,
      results: [
        {
          code: '22.01',
          title: '*Law*',
          family: '22',
          familyTitle: '[Legal](https://example.com)',
        },
      ],
    });
    expect(formatted).toEqual([
      {
        type: 'text',
        text: 'CIP Code Lookup: "law"\n**Matches:** 1\n**Offset:** 0\n\n**22.01** — \\*Law\\*\nFamily: 22 \\[Legal\\](https://example.com)',
      },
    ]);
  });
  it('matches every retained four-digit group and family to NCES CIP 2020', () => {
    expect(CIP_CODES).toHaveLength(464);
    expect(CIP_CODES.map((entry) => entry.code).sort()).toEqual(
      Object.keys(official.groups).sort(),
    );
    expect(new Set(CIP_CODES.map((entry) => entry.code)).size).toBe(CIP_CODES.length);
    for (const entry of CIP_CODES) {
      expect(entry.code).toMatch(/^\d{2}\.\d{2}$/);
      expect(entry.family).toBe(entry.code.slice(0, 2));
      expect(official.groups[entry.code as keyof typeof official.groups]).toBe(entry.title);
      expect(official.families[entry.family as keyof typeof official.families]).toBe(
        entry.familyTitle,
      );
    }
    for (const [group, aliases] of Object.entries(CIP_ALIASES)) {
      expect(CIP_CODES.some((entry) => entry.code === group)).toBe(true);
      for (const alias of aliases) {
        expect(alias.code.slice(0, 5)).toBe(group);
        const trades: Record<string, string> = {
          '46.0302': 'Electrician.',
          '48.0508': 'Welding Technology/Welder.',
          '49.0205': 'Truck and Bus Driver/Commercial Vehicle Operator and Instructor.',
        };
        expect(
          { ...official.descendants, ...trades }[alias.code as keyof typeof official.descendants],
        ).toBe(alias.title);
      }
    }
  });
  it.each([
    ['forensic psychology', '42.28', 'Clinical, Counseling and Applied Psychology.'],
    ['sociology', '45.11', 'Sociology.'],
    ['1107', '11.07', 'Computer Science.'],
    ['journalism', '09.04', 'Journalism.'],
    ['economics and computer science', '30.39', 'Economics and Computer Science.'],
    ['law', '22.01', 'Law.'],
    ['welding', '48.05', 'Precision Metal Working.'],
    ['electrician', '46.03', 'Electrical and Power Transmission Installers.'],
    ['truck driving', '49.02', 'Ground Transportation.'],
  ])('resolves %s to its canonical group', async (query, code, title) => {
    const result = await runToolContract(lookupCipTool, { query });
    expect(result.isError).toBeFalsy();
    const first = (result.structuredContent as { results: Record<string, unknown>[] }).results[0];
    expect(first).toMatchObject({ code, title });
    const text = result.content.map((block) => (block as { text?: string }).text ?? '').join('\n');
    expect(text).toContain(code);
    expect(text).toContain(title);
  });
  it('returns CIP entries for a known keyword', async () => {
    const ctx = createMockContext({ errors: lookupCipTool.errors });
    const input = lookupCipTool.input.parse({ query: 'computer science' });
    const result = await lookupCipTool.handler(input, ctx);
    expect(result.query).toBe('computer science');
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.totalMatches).toBeGreaterThan(0);
    for (const r of result.results) {
      expect(r).toHaveProperty('code');
      expect(r).toHaveProperty('title');
      expect(r).toHaveProperty('family');
      expect(r).toHaveProperty('familyTitle');
    }
  });

  it('respects the limit parameter', async () => {
    const ctx = createMockContext({ errors: lookupCipTool.errors });
    const input = lookupCipTool.input.parse({ query: 'business', limit: 3 });
    const result = await lookupCipTool.handler(input, ctx);
    expect(result.results.length).toBeLessThanOrEqual(3);
  });

  it('returns successful empty matches for an unknown query', async () => {
    const ctx = createMockContext({ errors: lookupCipTool.errors });
    const input = lookupCipTool.input.parse({ query: 'xyzzy_nonexistent_program_9999' });
    expect(await lookupCipTool.handler(input, ctx)).toMatchObject({ results: [], totalMatches: 0 });
  });

  describe('enrichment on every return path', () => {
    it('emits truncation fields as false on a sub-cap result', async () => {
      const result = await runToolContract(lookupCipTool, { query: '14.23', limit: 50 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        totalMatches: 1,
        truncated: false,
        shown: 1,
        cap: 50,
      });
      const text = result.content.map((b) => (b as { text?: string }).text ?? '').join('\n');
      expect(text).toContain('**truncated:** false');
      expect(text).toContain('**shown:** 1');
      expect(text).toContain('**cap:** 50');
    });

    it('marks truncation when matches fill the limit exactly', async () => {
      const result = await runToolContract(lookupCipTool, { query: 'computer science', limit: 3 });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ truncated: true, shown: 3, cap: 3 });
    });
  });

  it('formats output with code, title, and family', () => {
    const output = {
      query: 'nursing',
      results: [
        {
          code: '51.38',
          title: 'Registered Nursing',
          family: '51',
          familyTitle: 'Health Professions',
        },
      ],
      totalMatches: 1,
      offset: 0,
    };
    const blocks = lookupCipTool.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('nursing');
    expect(text).toContain('51.38');
    expect(text).toContain('Registered Nursing');
    expect(text).toContain('Health Professions');
    expect(text).not.toContain('Matched specialization:');
  });

  it('formats optional matched_code and matched_title with markdown escaping', () => {
    const formatted = lookupCipTool.format!({
      query: 'paralegal',
      totalMatches: 1,
      offset: 0,
      results: [
        {
          code: '22.03',
          title: 'Legal Support Services.',
          family: '22',
          familyTitle: 'LEGAL PROFESSIONS AND STUDIES.',
          matched_code: '22.0302',
          matched_title: '*Legal* [Assistant]/Paralegal.',
        },
      ],
    });
    expect(formatted).toEqual([
      {
        type: 'text',
        text: 'CIP Code Lookup: "paralegal"\n**Matches:** 1\n**Offset:** 0\n\n**22.03** — Legal Support Services.\nMatched specialization: 22.0302 — \\*Legal\\* \\[Assistant\\]/Paralegal.\nFamily: 22 LEGAL PROFESSIONS AND STUDIES.',
      },
    ]);
  });

  it.each([
    ['paralegal', '22.03', '22.0302', 'Legal Assistant/Paralegal.'],
    ['paramedic', '51.09', '51.0904', 'Emergency Medical Technology/Technician (EMT Paramedic).'],
    ['EMT', '51.08', '51.0810', 'Emergency Care Attendant (EMT Ambulance).'],
    ['diesel', '47.06', '47.0605', 'Diesel Mechanics Technology/Technician.'],
    ['carpentry', '46.02', '46.0201', 'Carpentry/Carpenter.'],
    ['cybersecurity', '43.04', '43.0404', 'Cybersecurity Defense Strategy/Policy.'],
    ['phlebotomy', '51.10', '51.1009', 'Phlebotomy Technician/Phlebotomist.'],
    [
      'sonography',
      '51.09',
      '51.0910',
      'Diagnostic Medical Sonography/Sonographer and Ultrasound Technician.',
    ],
    ['massage therapy', '51.35', '51.3501', 'Massage Therapy/Therapeutic Massage.'],
    ['occupational therapy', '51.23', '51.2306', 'Occupational Therapy/Therapist.'],
    [
      'aviation',
      '49.01',
      '49.0101',
      'Aeronautics/Aviation/Aerospace Science and Technology, General.',
    ],
    ['pilot', '36.02', '36.0202', 'Aircraft Pilot (Private).'],
    [
      'animation',
      '10.03',
      '10.0304',
      'Animation, Interactive Technology, Video Graphics, and Special Effects.',
    ],
    ['barbering', '12.04', '12.0402', 'Barbering/Barber.'],
  ])(
    'resolves six-digit program name %s to %s with matched_code and matched_title on both surfaces',
    async (query, expectedCode, matchedCode, matchedTitle) => {
      const result = await runToolContract(lookupCipTool, { query });
      expect(result.isError).toBeFalsy();
      const first = (result.structuredContent as { results: Record<string, unknown>[] }).results[0];
      expect(first).toMatchObject({
        code: expectedCode,
        matched_code: matchedCode,
        matched_title: matchedTitle,
      });
      const text = result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
      expect(text).toContain(expectedCode);
      expect(text).toContain(matchedCode);
      expect(text).toContain(matchedTitle);
    },
  );

  it.each([
    ['physical therapy', '51.23', '51.2308', 'Physical Therapy/Therapist.'],
    ['supply chain', '52.02', '52.0203', 'Logistics, Materials, and Supply Chain Management.'],
    ['artificial intelligence', '11.01', '11.0102', 'Artificial Intelligence.'],
    ['software engineering', '14.09', '14.0903', 'Computer Software Engineering.'],
  ])(
    'ranks previously misranked query %s first under %s with matched specialization',
    async (query, expectedCode, matchedCode, matchedTitle) => {
      const result = await runToolContract(lookupCipTool, { query });
      expect(result.isError).toBeFalsy();
      const first = (result.structuredContent as { results: Record<string, unknown>[] }).results[0];
      expect(first).toMatchObject({
        code: expectedCode,
        matched_code: matchedCode,
        matched_title: matchedTitle,
      });
      const text = result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
      expect(text).toContain(`Matched specialization: ${matchedCode} — ${matchedTitle}`);
    },
  );

  it.each([
    ['nursing', '51.38'],
    ['computer science', '11.07'],
    ['engineering', '14.01'],
    ['biology', '26.01'],
    ['history', '54.01'],
    ['law', '22.01'],
    ['medicine', '51.12'],
    ['welding', '48.05'],
    ['truck driving', '49.02'],
  ])(
    'preserves canonical first result for %s (%s) without six-digit match fields',
    async (query, expectedCode) => {
      const result = await runToolContract(lookupCipTool, { query });
      expect(result.isError).toBeFalsy();
      const first = (result.structuredContent as { results: Record<string, unknown>[] }).results[0];
      expect(first?.code).toBe(expectedCode);
      expect(first).not.toHaveProperty('matched_code');
      expect(first).not.toHaveProperty('matched_title');
    },
  );

  it.each([
    ['MBA', '52.02'],
    ['mba', '52.02'],
    ['  MBA.  ', '52.02'],
    ['CS', '11.07'],
    ['cs', '11.07'],
    ['  cs.  ', '11.07'],
    ['AI', '11.01'],
    ['ai', '11.01'],
    ['  AI.  ', '11.01'],
    ['HR', '52.10'],
    ['hr', '52.10'],
    ['PR', '09.09'],
    ['pr', '09.09'],
  ])('resolves whole-query alias %j to %s without six-digit match fields', async (query, code) => {
    const result = await runToolContract(lookupCipTool, { query });
    expect(result.isError).toBeFalsy();
    const data = result.structuredContent as {
      results: Record<string, unknown>[];
      totalMatches: number;
    };
    expect(data.totalMatches).toBe(1);
    expect(data.results[0]?.code).toBe(code);
    expect(data.results[0]).not.toHaveProperty('matched_code');
    expect(data.results[0]).not.toHaveProperty('matched_title');
  });

  it('matches <=2-char query words whole-word only, promotes curated 2-char aliases, and supports 3-char prefixes', async () => {
    const itRes = await runToolContract(lookupCipTool, { query: 'it' });
    const itData = itRes.structuredContent as {
      results: Array<{
        code: string;
        title: string;
        matched_code?: string;
        matched_title?: string;
      }>;
      totalMatches: number;
    };
    expect(itData.totalMatches).toBe(2);
    expect(itData.results[0]).toMatchObject({
      code: '11.01',
      title: 'Computer and Information Sciences, General.',
    });
    expect(itData.results[0]).not.toHaveProperty('matched_code');
    expect(itData.results[1]).toMatchObject({
      code: '11.10',
      matched_code: '11.1003',
      matched_title: 'Computer and Information Systems Security/Auditing/Information Assurance.',
    });
    expect(itData.results.some((r) => r.title.toLowerCase().includes('italian'))).toBe(false);

    const rnRes = await runToolContract(lookupCipTool, { query: 'RN' });
    expect(
      (rnRes.structuredContent as { results: Record<string, unknown>[] }).results[0],
    ).toMatchObject({
      code: '51.38',
      matched_code: '51.3801',
      matched_title: 'Registered Nursing/Registered Nurse.',
    });

    const lpnRes = await runToolContract(lookupCipTool, { query: 'LPN' });
    expect(
      (lpnRes.structuredContent as { results: Record<string, unknown>[] }).results[0],
    ).toMatchObject({
      code: '51.39',
      matched_code: '51.3901',
      matched_title: 'Licensed Practical/Vocational Nurse Training.',
    });

    for (const emptyShort of ['ux', 'ui']) {
      expect(searchCipCodes(emptyShort)).toEqual([]);
    }
    expect(searchCipCodes('ai').some((r) => /\bair|\baid/i.test(r.title))).toBe(false);

    const tax = searchCipCodes('tax');
    expect(tax[0]).toMatchObject({ code: '52.16', title: 'Taxation.' });
    expect(tax.some((r) => r.code === '22.02' && r.matched_code === '22.0210')).toBe(true);

    const art = searchCipCodes('art', 50);
    expect(art.some((r) => r.code === '50.07')).toBe(true);
    expect(art.some((r) => r.code === '24.01')).toBe(true);
    expect(art.some((r) => r.code === '30.38' || r.code === '40.06')).toBe(false);

    const vet = searchCipCodes('vet', 50);
    expect(vet.slice(0, 5).map((r) => r.code)).toEqual([
      '01.13',
      '01.80',
      '01.81',
      '01.82',
      '01.83',
    ]);

    expect(searchCipCodes('med', 100).some((r) => r.code === '51.12')).toBe(true);
    expect(searchCipCodes('eng', 100).some((r) => r.code === '14.01')).toBe(true);
    expect(searchCipCodes('bio', 100).some((r) => r.code === '26.01')).toBe(true);

    const preMed = searchCipCodes('pre-med');
    expect(preMed[0]).toMatchObject({
      code: '51.11',
      title: 'Health/Medical Preparatory Programs.',
    });
    const preMedicine = searchCipCodes('pre-medicine');
    expect(preMedicine[0]).toMatchObject({
      code: '51.11',
      matched_code: '51.1102',
      matched_title: 'Pre-Medicine/Pre-Medical Studies.',
    });
  });

  it('ignores case, trailing period, and trailing ", General" on exact matches without matching empty normalizations', () => {
    expect(searchCipCodes('Engineering, General.')[0]?.code).toBe('14.01');
    expect(searchCipCodes('engineering, general')[0]?.code).toBe('14.01');
    expect(searchCipCodes('Law.')[0]?.code).toBe('22.01');
    expect(
      searchCipCodes('Aeronautics/Aviation/Aerospace Science and Technology')[0],
    ).toMatchObject({
      code: '49.01',
      matched_code: '49.0101',
    });
    const generalOnly = searchCipCodes(', General', Infinity);
    expect(generalOnly.length).toBeGreaterThan(0);
    expect(generalOnly.some((r) => r.code === '22.01')).toBe(false);
    expect(searchCipCodes('.')).toEqual([]);
    expect(searchCipCodes('...')).toEqual([]);
    expect(searchCipCodes('---')).toEqual([]);
    expect(searchCipCodes('///')).toEqual([]);
  });

  it('keeps code and specialization lookups free of matched_code/matched_title', async () => {
    for (const query of ['11.07', '1107', '11.0701', '110701', '14.23']) {
      const result = await runToolContract(lookupCipTool, { query });
      const first = (result.structuredContent as { results: Record<string, unknown>[] }).results[0];
      expect(first).not.toHaveProperty('matched_code');
      expect(first).not.toHaveProperty('matched_title');
    }
    expect(searchCipCodes('11.', 50).map((r) => r.code)).toHaveLength(11);
    expect(searchCipCodes('11.0', 50).map((r) => r.code)).toHaveLength(9);
  });

  it('includes matched_code/matched_title on tier-5 example hits and omits them on tier-6 fallbacks', () => {
    const cyber = searchCipCodes('cybersecurity');
    expect(cyber[0]).toMatchObject({ code: '43.04', matched_code: '43.0404' });
    expect(cyber[1]).toMatchObject({
      code: '22.02',
      matched_code: '22.0299',
      matched_title: 'Legal Research and Advanced Professional Studies, Other.',
    });

    const supply = searchCipCodes('supply chain');
    expect(supply[0]).toMatchObject({ code: '52.02', matched_code: '52.0203' });
    expect(supply[1]?.code).toBe('46.05');
    expect(supply[1]).not.toHaveProperty('matched_code');
    expect(supply[1]).not.toHaveProperty('matched_title');

    const truck = searchCipCodes('truck driving');
    expect(truck.map((r) => r.code)).toEqual(['49.02', '43.01', '47.06']);
    for (const row of truck) {
      expect(row).not.toHaveProperty('matched_code');
      expect(row).not.toHaveProperty('matched_title');
    }
  });

  it('bundles all 2,173 active six-digit specializations and 1,039 parsed NCES examples without Deleted or Moved from rows', () => {
    const groups = Object.keys(CIP_SPECIALIZATIONS);
    expect(groups).toHaveLength(464);
    const allSpecs = Object.values(CIP_SPECIALIZATIONS).flat();
    expect(allSpecs).toHaveLength(2173);
    expect(new Set(allSpecs.map((spec) => spec.code)).size).toBe(2173);

    const withExamples = allSpecs.filter((spec) => (spec.examples?.length ?? 0) > 0);
    expect(withExamples).toHaveLength(480);
    const allExamples = withExamples.flatMap((spec) => spec.examples ?? []);
    expect(allExamples).toHaveLength(1039);
    for (const example of allExamples) {
      expect(example.length).toBeGreaterThan(0);
      expect(example.startsWith('Examples:')).toBe(false);
    }

    const codeSet = new Set(allSpecs.map((spec) => spec.code));
    // Deleted and Moved from rows from NCES CIP 2020 must be excluded
    expect(codeSet.has('60.0406')).toBe(false);
    expect(codeSet.has('01.0309')).toBe(false);
    expect(codeSet.has('15.0503')).toBe(false);

    // Internal hyphens inside NCES Examples must stay intact
    expect(CIP_SPECIALIZATIONS['46.05']?.find((s) => s.code === '46.0503')?.examples).toEqual([
      'Pipefitter - Plumber Specialty',
    ]);
    expect(CIP_SPECIALIZATIONS['46.04']?.find((s) => s.code === '46.0408')?.examples).toContain(
      'Painter and Decorator - Commercial and Residential',
    );
    expect(CIP_SPECIALIZATIONS['51.20']?.find((s) => s.code === '51.2001')?.examples).toEqual([
      'Pharmacy (BS, BPharm - Canada)',
      'Pharmacy (PharmD - USA and Canada)',
    ]);
  });

  it('preserves example matches with internal hyphens', () => {
    expect(searchCipCodes('Pipefitter - Plumber Specialty')[0]).toMatchObject({
      code: '46.05',
      matched_code: '46.0503',
    });
    expect(searchCipCodes('PharmD - USA and Canada')[0]).toMatchObject({
      code: '51.20',
      matched_code: '51.2001',
    });
  });

  it('scans caller-sized worst-case inputs in linear CPU time from 5k to 320k chars', () => {
    const shapes: Array<{ name: string; build: (n: number) => string }> = [
      { name: 'repeated opener', build: (n) => '('.repeat(n) },
      { name: 'nested openers', build: (n) => '(['.repeat(n / 2) },
      { name: 'overlapping prefixes', build: (n) => `${'ab'.repeat(n / 2)}!` },
      { name: 'unclosed opener + runs', build: (n) => `(${'a '.repeat(n / 2)}` },
      { name: 'line-break section', build: (n) => `${'§1 x'.repeat(n / 4)}\ny` },
      { name: 'crlf whitespace', build: (n) => '  \r\n'.repeat(n / 4) },
    ];
    const sizes = [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000];

    const measureMinCpuUs = (input: string, runs = 5): number => {
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < runs; i++) {
        const start = process.threadCpuUsage();
        searchCipCodes(input, 20);
        const diff = process.threadCpuUsage(start);
        const total = diff.user + diff.system;
        if (total < best) best = total;
      }
      return best;
    };

    // Warm up JIT across all shapes
    for (const shape of shapes) {
      searchCipCodes(shape.build(5_000), 20);
    }

    for (const shape of shapes) {
      const baseInput = shape.build(5_000);
      let fullSpanRatio = 0;
      for (const size of sizes.slice(1)) {
        const largeInput = shape.build(size);
        const baseUs = Math.max(measureMinCpuUs(baseInput), 1);
        const largeUs = measureMinCpuUs(largeInput);
        if (size === 320_000) fullSpanRatio = largeUs / baseUs;
      }
      expect(fullSpanRatio, `${shape.name} 5k->320k CPU ratio`).toBeLessThan(256);
    }
  }, 0);
});
