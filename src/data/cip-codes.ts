/**
 * @fileoverview Embedded CIP (Classification of Instructional Programs) code taxonomy.
 * Derived from NCES CIP 2020 taxonomy. Static data — no API call required.
 * @module data/cip-codes
 */

import taxonomy from './cip-2020.json' with { type: 'json' };

export interface CipEntry {
  /** 4-digit CIP code (e.g. "11.07") */
  code: string;
  /** 2-digit family code (e.g. "11") */
  family: string;
  /** Family name (e.g. "Computer And Information Sciences And Support Services") */
  familyTitle: string;
  /** Standard title for the program (e.g. "Computer Science") */
  title: string;
}

export interface CipSpecialization {
  /** 6-digit CIP specialization code (e.g. "22.0302") */
  code: string;
  /** Parsed NCES example labels when present */
  examples?: readonly string[];
  /** Official NCES 6-digit specialization title */
  title: string;
}

export interface CipSearchResult extends CipEntry {
  /** 6-digit CIP specialization code that produced the match (six-digit title or example tiers) */
  matched_code?: string;
  /** 6-digit CIP specialization title that produced the match (six-digit title or example tiers) */
  matched_title?: string;
}

/** Every official four-digit group and family from NCES CIP 2020. */
export const CIP_CODES: CipEntry[] = Object.entries(taxonomy.groups).map(([code, title]) => ({
  code,
  title,
  family: code.slice(0, 2),
  familyTitle: taxonomy.families[code.slice(0, 2) as keyof typeof taxonomy.families],
}));

/** Active six-digit NCES CIP 2020 specializations keyed by four-digit group code. */
export const CIP_SPECIALIZATIONS: Readonly<Record<string, readonly CipSpecialization[]>> =
  taxonomy.specializations;

/** Verified six-digit descendants used only as keyword aliases for their four-digit group. */
export const CIP_ALIASES: Record<string, Array<{ code: string; title: string }>> = {
  '03.01': [{ code: '03.0103', title: 'Environmental Studies.' }],
  '03.02': [
    { code: '03.0201', title: 'Environmental/Natural Resources Management and Policy, General.' },
  ],
  '11.08': [{ code: '11.0804', title: 'Modeling, Virtual Environments and Simulation.' }],
  '13.06': [{ code: '13.0604', title: 'Educational Assessment, Testing, and Measurement.' }],
  '14.10': [{ code: '14.1001', title: 'Electrical and Electronics Engineering.' }],
  '23.13': [
    { code: '23.1303', title: 'Professional, Technical, Business, and Scientific Writing.' },
  ],
  '23.14': [
    { code: '23.1402', title: 'American Literature (United States).' },
    { code: '23.1403', title: 'American Literature (Canadian).' },
  ],
  '42.27': [
    { code: '42.2701', title: 'Cognitive Psychology and Psycholinguistics.' },
    { code: '42.2702', title: 'Comparative Psychology.' },
    { code: '42.2703', title: 'Developmental and Child Psychology.' },
  ],
  '42.28': [
    { code: '42.2802', title: 'Community Psychology.' },
    { code: '42.2810', title: 'Health/Medical Psychology.' },
    { code: '42.2812', title: 'Forensic Psychology.' },
  ],
  '43.04': [{ code: '43.0406', title: 'Forensic Science and Technology.' }],
  '46.03': [{ code: '46.0302', title: 'Electrician.' }],
  '48.05': [{ code: '48.0508', title: 'Welding Technology/Welder.' }],
  '49.02': [
    { code: '49.0205', title: 'Truck and Bus Driver/Commercial Vehicle Operator and Instructor.' },
  ],
};

/** Whole-query shorthand aliases mapped to their canonical four-digit CIP group. */
const WHOLE_QUERY_ALIASES: ReadonlyMap<string, string> = new Map([
  ['mba', '52.02'],
  ['cs', '11.07'],
  ['it', '11.01'],
  ['ai', '11.01'],
  ['hr', '52.10'],
  ['pr', '09.09'],
]);

interface TokenBag {
  exact: ReadonlySet<string>;
  words: readonly string[];
}

interface IndexedSpecialization {
  code: string;
  exactSegments: ReadonlySet<string>;
  exactTitle: string;
  exampleBags: readonly TokenBag[];
  title: string;
  titleBag: TokenBag;
}

interface IndexedCipEntry {
  allTextBag: TokenBag;
  entry: CipEntry;
  fourDigitBags: readonly TokenBag[];
  fourDigitCombinedBag: TokenBag;
  fourDigitExacts: ReadonlySet<string>;
  specializations: readonly IndexedSpecialization[];
}

function isWhitespaceCode(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13);
}

function isSeparatorCode(code: number): boolean {
  return (
    isWhitespaceCode(code) ||
    code === 47 || // /
    code === 40 || // (
    code === 41 || // )
    code === 44 || // ,
    code === 59 || // ;
    code === 58 || // :
    code === 45 // -
  );
}

function collapseWhitespaceLower(value: string): string {
  const parts: string[] = [];
  let start = -1;
  for (let i = 0; i < value.length; i++) {
    if (isWhitespaceCode(value.charCodeAt(i))) {
      if (start !== -1) {
        parts.push(value.slice(start, i).toLowerCase());
        start = -1;
      }
    } else if (start === -1) {
      start = i;
    }
  }
  if (start !== -1) parts.push(value.slice(start).toLowerCase());
  return parts.join(' ');
}

function normalizeExact(value: string): string {
  let text = collapseWhitespaceLower(value);
  if (text.endsWith('.')) text = text.slice(0, -1).trimEnd();
  if (text.endsWith(', general')) text = text.slice(0, -', general'.length).trimEnd();
  return text;
}

function pushToken(tokens: string[], raw: string): void {
  let token = raw.toLowerCase();
  if (token.endsWith('.') && !/^\d{2}\.$/.test(token)) {
    let end = token.length;
    while (end > 0 && token.charCodeAt(end - 1) === 46) end--;
    token = token.slice(0, end);
  }
  if (token.length > 0) tokens.push(token);
}

function tokenize(value: string): string[] {
  const tokens: string[] = [];
  let start = -1;
  for (let i = 0; i < value.length; i++) {
    if (isSeparatorCode(value.charCodeAt(i))) {
      if (start !== -1) {
        pushToken(tokens, value.slice(start, i));
        start = -1;
      }
    } else if (start === -1) {
      start = i;
    }
  }
  if (start !== -1) pushToken(tokens, value.slice(start));
  return tokens;
}

function toTokenBag(words: readonly string[]): TokenBag {
  const exact = new Set(words);
  return { exact, words: [...exact] };
}

function matchesWord(queryWord: string, bag: TokenBag): boolean {
  if (queryWord.length <= 2) return bag.exact.has(queryWord);
  if (bag.exact.has(queryWord)) return true;
  for (const word of bag.words) {
    if (word.startsWith(queryWord)) return true;
  }
  return false;
}

function matchesAllWords(queryWords: readonly string[], bag: TokenBag): boolean {
  for (const queryWord of queryWords) {
    if (!matchesWord(queryWord, bag)) return false;
  }
  return true;
}

const VOCAB_EXACT = new Set<string>();
const VOCAB_PREFIX3 = new Set<string>();
const VOCAB_PREFIX4 = new Set<string>();

const INDEXED_CIP_CODES: readonly IndexedCipEntry[] = CIP_CODES.map((entry) => {
  const fourDigitTitles = [
    entry.title,
    ...(CIP_ALIASES[entry.code] ?? []).map((alias) => alias.title),
  ];
  const fourDigitExacts = new Set<string>();
  const fourDigitBags: TokenBag[] = [];
  const fourDigitWords: string[] = [];

  for (const title of fourDigitTitles) {
    const exact = normalizeExact(title);
    if (exact.length > 0) fourDigitExacts.add(exact);
    const words = tokenize(title);
    fourDigitBags.push(toTokenBag(words));
    fourDigitWords.push(...words);
  }

  const allWords: string[] = [entry.code, ...fourDigitWords, ...tokenize(entry.familyTitle)];
  const rawSpecs = CIP_SPECIALIZATIONS[entry.code] ?? [];
  const specializations: IndexedSpecialization[] = rawSpecs.map((spec) => {
    const exactTitle = normalizeExact(spec.title);
    const exactSegments = new Set<string>();
    for (const segment of spec.title.split('/')) {
      const normalizedSegment = normalizeExact(segment);
      if (normalizedSegment.length > 0) exactSegments.add(normalizedSegment);
    }
    const titleWords = tokenize(spec.title);
    allWords.push(...titleWords);
    const exampleBags = (spec.examples ?? []).map((example) => {
      const exampleWords = tokenize(example);
      allWords.push(...exampleWords);
      return toTokenBag(exampleWords);
    });
    return {
      code: spec.code,
      title: spec.title,
      exactTitle,
      exactSegments,
      titleBag: toTokenBag(titleWords),
      exampleBags,
    };
  });

  const allTextBag = toTokenBag(allWords);
  for (const word of allTextBag.words) {
    VOCAB_EXACT.add(word);
    if (word.length >= 3) VOCAB_PREFIX3.add(word.slice(0, 3));
    if (word.length >= 4) VOCAB_PREFIX4.add(word.slice(0, 4));
  }

  return {
    entry,
    fourDigitExacts,
    fourDigitBags,
    fourDigitCombinedBag: toTokenBag(fourDigitWords),
    specializations,
    allTextBag,
  };
});

/**
 * Search CIP codes by keyword or code across four-digit groups, verified aliases,
 * active six-digit specializations, and NCES examples.
 * Returns up to `limit` results (default 20), attaching `matched_code` and `matched_title`
 * when a six-digit specialization or example produced the match.
 */
export function searchCipCodes(query: string, limit = 20): CipSearchResult[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) return CIP_CODES.slice(0, limit);

  const normalized = /^\d{4}$/.test(trimmed)
    ? `${trimmed.slice(0, 2)}.${trimmed.slice(2)}`
    : trimmed;
  const codeQuery = normalized.toLowerCase();
  const exactQuery = normalizeExact(normalized);
  const uniqueTerms = Array.from(new Set(tokenize(normalized)));
  if (uniqueTerms.length === 0) return [];

  const codePrefixCandidate = /^\d{2}(?:\.\d{0,2})?$/.test(codeQuery);
  const wholeAliasCode = exactQuery.length > 0 ? WHOLE_QUERY_ALIASES.get(exactQuery) : undefined;

  const activeTerms: string[] = [];
  let allTermsInVocab = true;
  for (const term of uniqueTerms) {
    const inVocab =
      term.length <= 2
        ? VOCAB_EXACT.has(term)
        : term.length === 3
          ? VOCAB_PREFIX3.has(term)
          : VOCAB_PREFIX4.has(term.slice(0, 4));
    if (inVocab) activeTerms.push(term);
    else allTermsInVocab = false;
  }

  if (activeTerms.length === 0 && wholeAliasCode === undefined && !codePrefixCandidate) {
    return [];
  }

  const matches: Array<{
    codePrefix: boolean;
    entry: CipEntry;
    matchedCode?: string;
    matchedTerms: number;
    matchedTitle?: string;
    tier: 1 | 2 | 3 | 4 | 5 | 6 | 7;
    titleTerms: number;
  }> = [];

  for (const item of INDEXED_CIP_CODES) {
    const isExactCode = item.entry.code === codeQuery;
    const isWholeAlias = wholeAliasCode === item.entry.code;
    const codePrefix = codePrefixCandidate && item.entry.code.startsWith(codeQuery);

    let tier: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 = 0;
    let matchedSpec: IndexedSpecialization | undefined;

    if (
      isExactCode ||
      isWholeAlias ||
      (exactQuery.length > 0 && item.fourDigitExacts.has(exactQuery))
    ) {
      tier = 1;
    } else if (
      allTermsInVocab &&
      item.fourDigitBags.some((bag) =>
        uniqueTerms.length === 1
          ? matchesAllWords(uniqueTerms, bag)
          : uniqueTerms.every((term) => bag.exact.has(term)),
      )
    ) {
      tier = 2;
    } else if (exactQuery.length > 0) {
      const exactSpec = item.specializations.find(
        (spec) => spec.exactTitle === exactQuery || spec.exactSegments.has(exactQuery),
      );
      if (exactSpec) {
        tier = 3;
        matchedSpec = exactSpec;
      }
    }

    if (
      tier === 0 &&
      uniqueTerms.length > 1 &&
      allTermsInVocab &&
      item.fourDigitBags.some((bag) => matchesAllWords(uniqueTerms, bag))
    ) {
      tier = 4;
    }

    if (tier === 0 && allTermsInVocab) {
      const titleSpec = item.specializations.find((spec) =>
        matchesAllWords(uniqueTerms, spec.titleBag),
      );
      if (titleSpec) {
        tier = 5;
        matchedSpec = titleSpec;
      } else {
        const exampleSpec = item.specializations.find((spec) =>
          spec.exampleBags.some((exBag) => matchesAllWords(uniqueTerms, exBag)),
        );
        if (exampleSpec) {
          tier = 6;
          matchedSpec = exampleSpec;
        }
      }
    }

    let matchedTerms = 0;
    for (const term of activeTerms) {
      if (matchesWord(term, item.allTextBag)) matchedTerms++;
    }
    if (codePrefix && matchedTerms === 0) matchedTerms = 1;

    if (tier === 0) {
      if (matchedTerms === 0) continue;
      tier = 7;
    }

    let titleTerms = 0;
    for (const term of activeTerms) {
      if (matchesWord(term, item.fourDigitCombinedBag)) titleTerms++;
    }

    matches.push({
      entry: item.entry,
      tier,
      matchedTerms,
      codePrefix,
      titleTerms,
      ...(matchedSpec !== undefined && {
        matchedCode: matchedSpec.code,
        matchedTitle: matchedSpec.title,
      }),
    });
  }

  return matches
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        b.matchedTerms - a.matchedTerms ||
        Number(b.codePrefix) - Number(a.codePrefix) ||
        b.titleTerms - a.titleTerms,
    )
    .slice(0, limit)
    .map((match) =>
      match.matchedCode !== undefined && match.matchedTitle !== undefined
        ? {
            ...match.entry,
            matched_code: match.matchedCode,
            matched_title: match.matchedTitle,
          }
        : match.entry,
    );
}
