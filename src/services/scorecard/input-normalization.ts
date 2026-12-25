/**
 * @fileoverview Shared Scorecard input schemas and normalization at API boundaries.
 * @module services/scorecard/input-normalization
 */

import { z } from '@cyanheads/mcp-ts-core';
import { validationError } from '@cyanheads/mcp-ts-core/errors';
import type { ScorecardSearchOptions } from './types.js';

/** Base-10 ID strings resolving to positive safe integers. */
export const SchoolIdStringSchema = z
  .string()
  .regex(
    /^\s*\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/,
    'Use a base-10 positive integer school ID from scorecard_search_schools.',
  )
  .refine(
    (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0,
    'Use a positive safe integer school ID from scorecard_search_schools.',
  )
  .describe(
    'Base-10 school ID resolving to a positive safe integer; whitespace, leading zeros, plus, decimal, and exponent forms are accepted.',
  );

/** Identical ID semantics across lookup and comparison tools. */
export const SchoolIdSchema = z
  .union([
    SchoolIdStringSchema,
    z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER)
      .describe('Positive safe integer school ID.'),
  ])
  .describe('School ID from scorecard_search_schools.');

/** Optional text values sent by form clients are unset when blank. */
export const meaningfulText = (value: string | undefined): string | undefined =>
  value?.trim() || undefined;

/** Validate required IDs before an API request can lose its identifying filter. */
export function normalizeSchoolId(value: string | number): number {
  if (!SchoolIdSchema.safeParse(value).success) {
    throw validationError('Use a positive safe integer school ID from scorecard_search_schools.', {
      reason: 'api_validation',
      recovery: { hint: 'Discover a valid school ID using scorecard_search_schools and retry.' },
    });
  }
  return Number(value);
}

/** Four-digit CIP selector, normalized to the provider's undotted representation. */
export function normalizeCip(value: string | undefined): string | undefined {
  const text = meaningfulText(value);
  if (!text) return undefined;
  if (!/^\d{2}\.?\d{2}$/.test(text))
    throw validationError('Use a four-digit CIP code, such as 11.07 or 1107.', {
      reason: 'api_validation',
    });
  return text.replace('.', '');
}

/** Normalize supported state lists without restricting them to known records. */
export function normalizeState(value: string | undefined): string | undefined {
  const text = meaningfulText(value);
  if (!text) return undefined;
  const tokens = text.split(',').map((token) => token.trim().toUpperCase());
  if (tokens.some((token) => !/^[A-Z]{2}$/.test(token)))
    throw validationError('Use two-letter state codes separated by commas, such as WA,CA.', {
      reason: 'api_validation',
    });
  return [...new Set(tokens)].join(',');
}

/** Shared geographic input fields for school and program searches. */
export const searchGeographyInput = {
  zip: z
    .string()
    .optional()
    .describe(
      'Five-digit U.S. ZIP or ZIP+4. Alone uses the provider default radius; blank is unset.',
    ),
  distance: z
    .string()
    .optional()
    .describe(
      'Nonnegative radius: bare miles, mi, or km, including decimals. Requires meaningful zip.',
    ),
};

/** Normalize and validate ZIP and radius together before search or query echo. */
export function normalizeSearchGeography(
  options: Pick<ScorecardSearchOptions, 'zip' | 'distance'>,
) {
  const zip = meaningfulText(options.zip);
  const distance = meaningfulText(options.distance)?.toLowerCase();
  if (zip && !/^\d{5}(?:-\d{4})?$/.test(zip))
    throw validationError('Use a five-digit ZIP or ZIP+4 code.', { reason: 'api_validation' });
  if (distance && !zip)
    throw validationError(
      'A distance filter requires a ZIP code; provide zip or remove distance.',
      { reason: 'api_validation' },
    );
  if (distance && !/^(?:\d+(?:\.\d+)?|\.\d+)(?:mi|km)?$/.test(distance))
    throw validationError(
      'Use a nonnegative radius in miles or kilometers, such as 5, 5.5mi, or 5km.',
      { reason: 'api_validation' },
    );
  return { zip, distance };
}

/** Default upstream sort applied when a school name query omits sort for stable paging. */
export const DEFAULT_NAME_SEARCH_SORT = 'latest.student.size:desc';

/**
 * Normalize school-name queries before forwarding to the provider:
 * 1. Strip commas, quotes, and asterisks; fail as api_validation when a nonblank query becomes empty
 *    and contains an upstream-500 character (`,`, `*`, or ASCII `"`), while leaving curly-quotes-only
 *    queries intact so the provider returns an empty HTTP 200 result.
 * 2. Remove Hawaiian okina (`\u02BB`), straighten curly/modifier apostrophes to `'`, and space ASCII
 *    apostrophes between ASCII vowels.
 * 3. Space joined ampersands while keeping punctuation-only `&` filters intact.
 */
export function normalizeSchoolName(value: string | undefined): string | undefined {
  const raw = meaningfulText(value);
  if (!raw) return undefined;
  const stripped = raw.replace(/[,*"\u201C\u201D]/g, ' ').trim();
  if (!stripped) {
    if (/[,*"]/.test(raw)) {
      throw validationError(
        'School name query must include characters other than commas, quotes, or asterisks.',
        { reason: 'api_validation' },
      );
    }
    return raw;
  }
  const normalized = stripped
    .replace(/\u02BB/g, '')
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/(?<=[AEIOUaeiou])'(?=[AEIOUaeiou])/g, ' ')
    .replace(/(?<=[\p{L}\p{M}\p{N}])&(?=[\p{L}\p{N}])/gu, ' & ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized || stripped;
}

/**
 * Remove standalone case-insensitive `the` and `and` tokens for a single zero-match retry.
 * Returns undefined when unchanged or when no letter or digit remains.
 */
export function stripNameStopWords(name: string): string | undefined {
  const tokens = name.trim().split(/\s+/).filter(Boolean);
  const remaining = tokens.filter((token) => !/^(?:the|and)$/i.test(token));
  if (remaining.length === tokens.length) return undefined;
  const candidate = remaining.join(' ');
  return /[\p{L}\p{N}]/u.test(candidate) ? candidate : undefined;
}

/** Normalize school-side selectors before forwarding or echoing them. */
export function normalizeSearchOptions(options: ScorecardSearchOptions): ScorecardSearchOptions {
  const geography = normalizeSearchGeography(options);
  const name = normalizeSchoolName(options.name);
  let sort = meaningfulText(options.sort);
  if (sort) {
    const match = /^([\w.-]+)(?::(asc|desc))?$/i.exec(sort);
    if (!match)
      throw validationError(
        'Use one field with API sort support and optional :asc or :desc. Check scorecard_list_fields for supported sort paths.',
        { reason: 'api_validation' },
      );
    sort = `${match[1]}${match[2] ? `:${match[2].toLowerCase()}` : ''}`;
  } else if (name) {
    sort = DEFAULT_NAME_SEARCH_SORT;
  }
  const range = (value: [number, number] | undefined): [number, number] | undefined =>
    value && [Math.min(...value), Math.max(...value)];
  return {
    ...options,
    name,
    state: normalizeState(options.state),
    cipCode: normalizeCip(options.cipCode),
    ...geography,
    sort,
    sizeRange: range(options.sizeRange),
    acceptanceRateRange: range(options.acceptanceRateRange),
    ...(options.maxNetPrice != null && { maxNetPrice: Math.max(0, options.maxNetPrice) }),
    perPage: options.perPage ?? 20,
    page: options.page ?? 0,
  };
}
