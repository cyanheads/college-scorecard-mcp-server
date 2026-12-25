/**
 * @fileoverview College Scorecard API service. Wraps the api.data.gov/ed/collegescorecard/v1
 * endpoint with retry, field selection, and pagination support.
 * @module services/scorecard/scorecard-service
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import type { AppConfig } from '@cyanheads/mcp-ts-core/config';
import {
  JsonRpcErrorCode,
  McpError,
  requestCancelled,
  serviceUnavailable,
  validationError,
} from '@cyanheads/mcp-ts-core/errors';
import type { StorageService } from '@cyanheads/mcp-ts-core/storage';
import {
  defaultIsTransient,
  fetchWithTimeout,
  httpErrorFromResponse,
  withRetry,
} from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import { EARNINGS_FIELDS, EARNINGS_REFERENCE_FIELDS } from '@/data/earnings-context.js';
import { BORROWER_REPAYMENT_FIELDS } from '@/data/repayment-context.js';
import {
  meaningfulText,
  normalizeCip,
  normalizeSchoolId,
  normalizeSearchGeography,
  normalizeSearchOptions,
  normalizeState,
} from './input-normalization.js';
import { programDebtSeries } from './program-outcomes.js';
import {
  PROGRAM_LEAF_FIELDS,
  type RawSchoolRecord,
  SCHOOL_LOCALE_RANGES,
  type ScorecardApiResponse,
  type ScorecardSearchOptions,
} from './types.js';

const BASE_URL = 'https://api.data.gov/ed/collegescorecard/v1/schools';
const MAX_PROFILE_SPLIT_BATCH = 10;
const MAX_PROFILE_SPLIT_CONCURRENCY = 2;

interface ParsedScorecardError {
  error?: string;
  input?: string;
  message?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Parse Scorecard HTTP 400 error bodies across `{ error }`, `{ errors: {...} }`, and `{ errors: [...] }`. */
function parseScorecard400Body(rawBody: string): ParsedScorecardError | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  const entry = Array.isArray(parsed.errors)
    ? parsed.errors[0]
    : isRecord(parsed.errors)
      ? parsed.errors
      : isRecord(parsed.error)
        ? parsed.error
        : undefined;
  if (!isRecord(entry)) return undefined;
  const error =
    typeof entry.error === 'string'
      ? entry.error
      : typeof entry.code === 'string'
        ? entry.code
        : undefined;
  const input = typeof entry.input === 'string' ? entry.input : undefined;
  const message = typeof entry.message === 'string' ? entry.message : undefined;
  if (!error && !input && !message) return undefined;
  return {
    ...(error && { error }),
    ...(input && { input }),
    ...(message && { message }),
  };
}

/** Normalize a Scorecard sort parameter into the column spellings the provider reports in 400 bodies. */
function sortFieldCandidates(sortParam: string): Set<string> {
  const base = sortParam.replace(/:(?:asc|desc)$/i, '').toLowerCase();
  const stripped = base.replace(/^(?:latest|\d{4})\./, '');
  return new Set([base, base.replaceAll('.', '_'), stripped, stripped.replaceAll('.', '_')]);
}

function extractSingleQuoted(text: string): string | undefined {
  const start = text.indexOf("'");
  if (start === -1) return undefined;
  const end = text.indexOf("'", start + 1);
  return end > start + 1 ? text.slice(start + 1, end) : undefined;
}

/** True when a parsed Scorecard 400 error specifically rejected `params.sort`. */
function isRejectedSort(parsed: ParsedScorecardError, sortParam: string): boolean {
  const input = parsed.input?.trim();
  if (!input) return false;
  const lower = input.toLowerCase();
  const candidates = sortFieldCandidates(sortParam);
  if (parsed.error === 'improper_parameter_format') {
    return candidates.has(lower);
  }
  if (parsed.error === 'unknown_column') {
    if (lower.includes('order clause') || candidates.has(lower)) return true;
    const quoted = extractSingleQuoted(lower);
    return quoted != null && candidates.has(quoted);
  }
  return false;
}

function isHttp500(error: unknown): error is McpError {
  return error instanceof McpError && error.data?.status === 500;
}

/** The provider rejects an integer zero upper endpoint but accepts decimal zero. */
function rangeThrough(max: number, min?: number): string {
  return `${min ?? ''}..${max === 0 ? '0.0' : max}`;
}

/** Default curated fields for school search results */
const SEARCH_DEFAULT_FIELDS = [
  'id',
  'ope6_id',
  'school.name',
  'school.city',
  'school.state',
  'school.ownership',
  'school.operating',
  'school.degrees_awarded.predominant',
  'latest.student.size',
  'latest.admissions.admission_rate.overall',
  'latest.cost.tuition.in_state',
  'latest.cost.tuition.out_of_state',
  'latest.cost.tuition.program_year',
  'latest.cost.attendance.academic_year',
  'latest.cost.attendance.program_year',
  'latest.cost.avg_net_price.overall',
  'latest.aid.median_debt.completers.overall',
  'latest.earnings.6_yrs_after_entry.median',
].join(',');

/** Default fields for full school profile */
const PROFILE_DEFAULT_FIELDS = [
  'id',
  'ope6_id',
  'school.name',
  'school.city',
  'school.state',
  'school.zip',
  'school.school_url',
  'school.ownership',
  'school.operating',
  'school.carnegie_basic',
  'school.locale',
  'school.degrees_awarded.predominant',
  'school.minority_serving.historically_black',
  'school.men_only',
  'school.women_only',
  'latest.student.size',
  'latest.admissions.admission_rate.overall',
  'latest.admissions.sat_scores.average.overall',
  'latest.admissions.sat_scores.25th_percentile.critical_reading',
  'latest.admissions.sat_scores.75th_percentile.critical_reading',
  'latest.admissions.sat_scores.25th_percentile.math',
  'latest.admissions.sat_scores.75th_percentile.math',
  'latest.admissions.act_scores.25th_percentile.cumulative',
  'latest.admissions.act_scores.75th_percentile.cumulative',
  'latest.cost.tuition.in_state',
  'latest.cost.tuition.out_of_state',
  'latest.cost.avg_net_price.overall',
  'latest.cost.net_price.public.by_income_level.0-30000',
  'latest.cost.net_price.public.by_income_level.30001-48000',
  'latest.cost.net_price.public.by_income_level.48001-75000',
  'latest.cost.net_price.public.by_income_level.75001-110000',
  'latest.cost.net_price.public.by_income_level.110001-plus',
  'latest.cost.net_price.private.by_income_level.0-30000',
  'latest.cost.net_price.private.by_income_level.30001-48000',
  'latest.cost.net_price.private.by_income_level.48001-75000',
  'latest.cost.net_price.private.by_income_level.75001-110000',
  'latest.cost.net_price.private.by_income_level.110001-plus',
  'latest.cost.attendance.academic_year',
  'latest.cost.attendance.program_year',
  'latest.cost.tuition.program_year',
  'latest.aid.median_debt.completers.overall',
  'latest.aid.pell_grant_rate',
  'latest.aid.federal_loan_rate',
  'latest.repayment.repayment_cohort.3_year_declining_balance',
  ...BORROWER_REPAYMENT_FIELDS,
  'latest.completion.rate_suppressed.overall',
  'latest.earnings.6_yrs_after_entry.median',
  'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
  'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
  'latest.earnings.8_yrs_after_entry.median_earnings',
  'latest.earnings.10_yrs_after_entry.median',
  'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
  'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
].join(',');

/** Default fields for earnings snapshot, graduate outcomes, HS benchmarks, and provenance drift checks */
const EARNINGS_DEFAULT_FIELD_LIST = [
  'id',
  'ope6_id',
  'school.name',
  ...Object.values(EARNINGS_FIELDS).map((suffix) => `latest.earnings.${suffix}`),
  ...EARNINGS_REFERENCE_FIELDS,
];

/** Fields for program-level data */
const PROGRAMS_DEFAULT_FIELDS = ['id', 'ope6_id', 'school.name', ...PROGRAM_LEAF_FIELDS].join(',');

export class ScorecardService {
  private readonly apiKey: string;

  constructor(_config: AppConfig, _storage: StorageService) {
    this.apiKey = getServerConfig().apiKey;
  }

  /** Build URL with query parameters */
  private buildUrl(params: Record<string, string | number | undefined>): string {
    const url = new URL(BASE_URL);
    url.searchParams.set('api_key', this.apiKey);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  /**
   * Fetch from the API with retry and error classification. Every upstream
   * failure carries a stable reason for its wire code and the caller's declared recovery.
   */
  private fetchApi(
    params: Record<string, string | number | undefined>,
    ctx: Context,
    options?: { retryOn500?: boolean; signal?: AbortSignal },
  ): Promise<ScorecardApiResponse> {
    const url = this.buildUrl(params);
    const signal = options?.signal ?? ctx.signal;
    const retryOn500 = options?.retryOn500 ?? true;
    ctx.log.debug('Fetching Scorecard API', { endpoint: BASE_URL });
    const apiError = { reason: 'api_error', ...ctx.recoveryFor('api_error') };

    return withRetry(
      async () => {
        const response = await fetchWithTimeout(url, 30_000, ctx, { signal });
        const text = await response.text();

        // Detect HTML error pages
        if (/^\s*<(!DOCTYPE\s+html|html[\s>])/i.test(text)) {
          throw serviceUnavailable(
            'Scorecard API returned HTML instead of JSON — likely rate-limited or unavailable.',
            apiError,
          );
        }

        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          throw serviceUnavailable('Scorecard API returned non-JSON response.', apiError);
        }

        if (!isRecord(body))
          throw serviceUnavailable('Scorecard API returned unexpected response shape.', apiError);
        const data = body;

        // Check for API-level errors
        if (data.error || (Array.isArray(data.errors) && data.errors.length > 0)) {
          const apiErr = data as {
            error?: { code?: string; message?: string };
            errors?: Array<{ error?: string; input?: string; message?: string }>;
          };
          const msg =
            apiErr.error?.message ??
            apiErr.errors?.[0]?.message ??
            'Scorecard API returned an error.';
          const code = apiErr.error?.code ?? apiErr.errors?.[0]?.error;
          if (code === 'API_KEY_MISSING' || code === 'API_KEY_INVALID') {
            throw await httpErrorFromResponse(new Response(this.safeDetail(msg), { status: 401 }), {
              service: 'Scorecard API',
            });
          }
          throw serviceUnavailable(`Scorecard API error: ${this.safeDetail(msg)}`, {
            ...apiError,
            code,
          });
        }

        if (!data.results || !data.metadata) {
          throw serviceUnavailable('Scorecard API returned unexpected response shape.', {
            ...apiError,
            keys: Object.keys(data),
          });
        }

        return data as unknown as ScorecardApiResponse;
      },
      {
        operation: 'ScorecardService.fetchApi',
        baseDelayMs: 1000,
        signal,
        ...(!retryOn500 && {
          isTransient: (error: unknown) => !isHttp500(error) && defaultIsTransient(error),
        }),
      },
    ).catch((error: unknown) => {
      if (!(error instanceof McpError) || error.code === JsonRpcErrorCode.RequestCancelled)
        throw error;
      const reasons: Partial<Record<JsonRpcErrorCode, string>> = {
        [JsonRpcErrorCode.InvalidParams]: 'api_invalid_params',
        [JsonRpcErrorCode.ValidationError]: 'api_validation',
        [JsonRpcErrorCode.Unauthorized]: 'api_unauthorized',
        [JsonRpcErrorCode.Forbidden]: 'api_forbidden',
        [JsonRpcErrorCode.Conflict]: 'api_conflict',
        [JsonRpcErrorCode.RateLimited]: 'api_rate_limited',
        [JsonRpcErrorCode.Timeout]: 'api_timeout',
        [JsonRpcErrorCode.ServiceUnavailable]: 'api_error',
        [JsonRpcErrorCode.NotFound]: 'api_not_found',
        [JsonRpcErrorCode.InvalidRequest]: 'api_invalid_request',
        [JsonRpcErrorCode.InternalError]: 'api_internal',
      };
      const reason = reasons[error.code];
      const rawBody = typeof error.data?.body === 'string' ? error.data.body : undefined;
      const data: Record<string, unknown> = {
        ...error.data,
        ...(reason && { reason, ...ctx.recoveryFor(reason) }),
      };
      if (
        [
          JsonRpcErrorCode.InvalidParams,
          JsonRpcErrorCode.ValidationError,
          JsonRpcErrorCode.Unauthorized,
          JsonRpcErrorCode.Forbidden,
        ].includes(error.code)
      )
        data.retryable = false;
      for (const key of ['body', 'responseBody', 'code', 'statusText'])
        if (typeof data[key] === 'string') data[key] = this.safeDetail(data[key]);

      let message = data.status
        ? `Scorecard API returned HTTP ${data.status}.`
        : this.safeDetail(error.message);

      if (data.status === 400 && rawBody) {
        const parsed = parseScorecard400Body(rawBody);
        if (parsed) {
          const sortParam = params.sort != null ? String(params.sort) : undefined;
          if (parsed.error === 'zip_not_found') {
            const zipParam = params.zip != null ? this.safeDetail(String(params.zip)) : undefined;
            message = zipParam
              ? `Scorecard API rejected ZIP code ${zipParam}: not included in the provider dataset.`
              : 'Scorecard API rejected the ZIP code: not included in the provider dataset.';
            data.recovery = { hint: 'Try a nearby ZIP code or filter by state instead.' };
          } else if (sortParam && isRejectedSort(parsed, sortParam)) {
            message = `Scorecard API does not support sorting by "${this.safeDetail(sortParam)}".`;
            data.recovery = {
              hint: 'Use scorecard_list_fields to find fields with API sort support, or omit sort.',
            };
          } else if (parsed.message) {
            const detail = this.safeDetail(parsed.message).trim();
            if (detail) message = `Scorecard API returned HTTP 400: ${detail}`;
          }
        }
      }

      throw new McpError(error.code, message, data);
    });
  }

  /** Provider diagnostics are useful; credentials and credential-bearing URLs are not. */
  private safeDetail(text: string): string {
    return text
      .replaceAll(this.apiKey, '[redacted]')
      .replaceAll(encodeURIComponent(this.apiKey), '[redacted]')
      .replace(/https?:\/\/[^\s"<>]+/gi, '[provider URL]')
      .replace(/(api[_-]?key|token|authorization)\s*[=:]\s*[^\s,;]+/gi, '$1=[redacted]')
      .slice(0, 500);
  }

  /** Search schools with filter params */
  searchSchools(options: ScorecardSearchOptions, ctx: Context): Promise<ScorecardApiResponse> {
    options = normalizeSearchOptions(options);
    const params: Record<string, string | number | undefined> = {
      fields: options.fields ?? SEARCH_DEFAULT_FIELDS,
      per_page: options.perPage ?? 20,
      page: options.page ?? 0,
    };

    if (options.name) params['school.name'] = options.name;
    if (options.state) params['school.state'] = options.state;
    if (options.ownership != null) params['school.ownership'] = options.ownership;
    if (options.degreeLevel != null)
      params['school.degrees_awarded.predominant'] = options.degreeLevel;
    if (options.sizeRange) {
      const [min, max] = options.sizeRange;
      params['latest.student.size__range'] = rangeThrough(max, min);
    }
    if (options.acceptanceRateRange) {
      const [min, max] = options.acceptanceRateRange;
      params['latest.admissions.admission_rate.overall__range'] = rangeThrough(max, min);
    }
    if (options.zip) params.zip = options.zip;
    if (options.distance) params.distance = options.distance;
    if (options.cipCode)
      params['latest.programs.cip_4_digit.code'] = options.cipCode.replace('.', '');
    if (options.sort) params.sort = options.sort;
    if (options.menOnly != null) params['school.men_only'] = options.menOnly ? 1 : 0;
    if (options.womenOnly != null) params['school.women_only'] = options.womenOnly ? 1 : 0;
    if (options.operating != null) params['school.operating'] = options.operating ? 1 : 0;
    if (options.hbcu != null)
      params['school.minority_serving.historically_black'] = options.hbcu ? 1 : 0;
    if (options.locale != null)
      params['school.locale__range'] = SCHOOL_LOCALE_RANGES[options.locale];
    if (options.maxNetPrice != null)
      params['latest.cost.avg_net_price.overall__range'] = rangeThrough(options.maxNetPrice);
    if (options.minCompletionRate != null)
      params['latest.completion.rate_suppressed.overall__range'] = `${options.minCompletionRate}..`;
    if (options.extraParams) {
      for (const [k, v] of Object.entries(options.extraParams)) {
        params[k] = v;
      }
    }

    return this.fetchApi(params, ctx);
  }

  /** Fetch one or more school profiles by ID, splitting oversized batches on HTTP 500. */
  getSchoolProfiles(
    ids: Array<string | number>,
    fields: string | undefined,
    ctx: Context,
  ): Promise<ScorecardApiResponse> {
    if (ids.length === 0)
      throw validationError('No school IDs provided.', {
        reason: 'api_validation',
        ...ctx.recoveryFor('api_validation'),
      });
    if (ids.length > 1000)
      throw validationError('Provide at most 1,000 school IDs per request.', {
        reason: 'api_validation',
      });
    const processed = [...new Set(ids.map(normalizeSchoolId))].slice(0, 100);
    const selected = meaningfulText(fields)
      ?.split(',')
      .map((field) => field.trim())
      .filter(Boolean);
    const resolvedFields = selected?.length
      ? [...new Set(['id', 'school.name', 'ope6_id', ...selected])].join(',')
      : PROFILE_DEFAULT_FIELDS;

    if (processed.length <= MAX_PROFILE_SPLIT_BATCH) {
      return this.fetchApi(
        {
          id: processed.join(','),
          fields: resolvedFields,
          per_page: processed.length,
        },
        ctx,
      );
    }

    return this.fetchSchoolProfileBatches(processed, resolvedFields, ctx);
  }

  /** Fetch > 10 school profiles, halving on HTTP 500 with bounded concurrency. */
  private async fetchSchoolProfileBatches(
    processed: number[],
    resolvedFields: string,
    ctx: Context,
  ): Promise<ScorecardApiResponse> {
    try {
      return await this.fetchApi(
        {
          id: processed.join(','),
          fields: resolvedFields,
          per_page: processed.length,
        },
        ctx,
        { retryOn500: false },
      );
    } catch (error) {
      if (ctx.signal.aborted || !isHttp500(error)) throw error;
    }

    const splitAbort = new AbortController();
    const splitSignal = AbortSignal.any([ctx.signal, splitAbort.signal]);
    let primaryError: unknown;
    let active = 0;
    const waiters: Array<() => void> = [];

    const acquire = (): Promise<void> => {
      if (active < MAX_PROFILE_SPLIT_CONCURRENCY) {
        active++;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    };
    const release = (): void => {
      const next = waiters.pop();
      if (next) next();
      else active--;
    };

    const splitHalves = (batch: number[]) => {
      const mid = Math.ceil(batch.length / 2);
      return Promise.allSettled([fetchBatch(batch.slice(0, mid)), fetchBatch(batch.slice(mid))]);
    };

    const fetchBatch = async (batch: number[]): Promise<RawSchoolRecord[]> => {
      if (splitSignal.aborted) return [];
      await acquire();
      try {
        if (splitSignal.aborted) return [];
        const response = await this.fetchApi(
          {
            id: batch.join(','),
            fields: resolvedFields,
            per_page: batch.length,
          },
          ctx,
          { retryOn500: batch.length <= MAX_PROFILE_SPLIT_BATCH, signal: splitSignal },
        );
        return response.results;
      } catch (error) {
        if (!(batch.length > MAX_PROFILE_SPLIT_BATCH && !splitSignal.aborted && isHttp500(error))) {
          if (!ctx.signal.aborted && primaryError === undefined) {
            primaryError = error;
            splitAbort.abort();
          }
          throw error;
        }
      } finally {
        release();
      }

      const settled = await splitHalves(batch);
      if (ctx.signal.aborted || primaryError !== undefined) {
        const rejected = settled.find(
          (entry): entry is PromiseRejectedResult => entry.status === 'rejected',
        );
        throw rejected?.reason ?? primaryError;
      }
      return settled.flatMap((entry) => (entry.status === 'fulfilled' ? entry.value : []));
    };

    const settled = await splitHalves(processed);

    if (ctx.signal.aborted) {
      const cancelled = settled.find(
        (entry): entry is PromiseRejectedResult =>
          entry.status === 'rejected' &&
          entry.reason instanceof McpError &&
          entry.reason.code === JsonRpcErrorCode.RequestCancelled,
      );
      throw cancelled?.reason ?? requestCancelled('School profile batch request was cancelled.');
    }
    if (primaryError !== undefined) throw primaryError;
    const unexpectedRejection = settled.find(
      (entry): entry is PromiseRejectedResult => entry.status === 'rejected',
    );
    if (unexpectedRejection) throw unexpectedRejection.reason;

    const byId = new Map<number, RawSchoolRecord>();
    for (const entry of settled) {
      if (entry.status !== 'fulfilled') continue;
      for (const record of entry.value) {
        if (record.id != null) byId.set(record.id, record);
      }
    }
    const ordered = processed.flatMap((id) => {
      const record = byId.get(id);
      return record ? [record] : [];
    });

    return {
      metadata: {
        total: ordered.length,
        page: 0,
        per_page: processed.length,
      },
      results: ordered,
    };
  }

  /**
   * Fetch a school's full program list. Program filters are applied by the caller —
   * an upstream CIP filter drops the school record when no program matches, which
   * would read as a missing school.
   */
  getSchoolPrograms(
    id: string | number,
    _cipCode: string | undefined,
    _minEarnings: number | undefined,
    _credentialLevel: number | undefined,
    ctx: Context,
  ): Promise<ScorecardApiResponse> {
    id = normalizeSchoolId(id);
    normalizeCip(_cipCode);
    const params: Record<string, string | number | undefined> = {
      id: String(id),
      fields: PROGRAMS_DEFAULT_FIELDS,
      per_page: 1,
    };

    return this.fetchApi(params, ctx);
  }

  /** Fetch earnings time series for a school */
  getSchoolEarnings(
    id: string | number,
    years: number[],
    ctx: Context,
  ): Promise<ScorecardApiResponse> {
    id = normalizeSchoolId(id);
    if (years.some((year) => !Number.isInteger(year) || year < 1996 || year > 2025))
      throw validationError(
        'Earnings years must be published data-file start years from 1996 through 2025.',
        { reason: 'api_validation', ...ctx.recoveryFor('api_validation') },
      );
    const fields = new Set<string>(EARNINGS_DEFAULT_FIELD_LIST);
    for (const y of years) {
      fields.add(`${y}.earnings.6_yrs_after_entry.median`);
      fields.add(`${y}.earnings.10_yrs_after_entry.median`);
    }

    const params: Record<string, string | number | undefined> = {
      id: String(id),
      fields: [...fields].join(','),
      per_page: 1,
    };

    return this.fetchApi(params, ctx);
  }

  /** Search programs across schools */
  searchPrograms(
    options: Pick<ScorecardSearchOptions, 'zip' | 'distance'> & {
      cipCode?: string | undefined;
      programName?: string;
      credentialLevel?: number;
      state?: string | undefined;
      ownership?: number;
      maxNetPrice?: number;
      maxDebt?: number;
      perPage?: number;
      page?: number;
    },
    ctx: Context,
  ): Promise<ScorecardApiResponse> {
    options = {
      ...options,
      ...normalizeSearchGeography(options),
      state: normalizeState(options.state),
      cipCode: normalizeCip(options.cipCode),
    };
    const params: Record<string, string | number | undefined> = {
      fields: [
        'id',
        'ope6_id',
        'school.name',
        'school.state',
        'school.ownership',
        'latest.cost.avg_net_price.overall',
        ...PROGRAM_LEAF_FIELDS,
      ].join(','),
      per_page: options.perPage ?? 20,
      page: options.page ?? 0,
    };

    if (options.cipCode)
      params['latest.programs.cip_4_digit.code'] = options.cipCode.replace('.', '');
    if (options.credentialLevel != null)
      params['latest.programs.cip_4_digit.credential.level'] = options.credentialLevel;
    if (options.state) params['school.state'] = options.state;
    if (options.zip) params.zip = options.zip;
    if (options.distance) params.distance = options.distance;
    if (options.ownership != null) params['school.ownership'] = options.ownership;
    if (options.maxNetPrice != null)
      params['latest.cost.avg_net_price.overall__range'] = rangeThrough(options.maxNetPrice);
    if (options.maxDebt != null && options.credentialLevel != null) {
      const series = programDebtSeries(options.credentialLevel);
      params[`latest.programs.cip_4_digit.debt.staff_grad_plus.all.${series}.median__range`] =
        rangeThrough(options.maxDebt);
    }

    return this.fetchApi(params, ctx);
  }

  /** Fetch fields for value analysis (cost + earnings in parallel) */
  getValueAnalysisData(
    id: string | number,
    ctx: Context,
  ): Promise<[ScorecardApiResponse, ScorecardApiResponse]> {
    id = normalizeSchoolId(id);
    const costFields = [
      'id',
      'ope6_id',
      'school.name',
      'school.carnegie_basic',
      'school.ownership',
      'school.operating',
      'latest.cost.tuition.in_state',
      'latest.cost.tuition.out_of_state',
      'latest.cost.tuition.program_year',
      'latest.cost.attendance.academic_year',
      'latest.cost.attendance.program_year',
      'latest.cost.avg_net_price.overall',
      'latest.cost.net_price.public.by_income_level.0-30000',
      'latest.cost.net_price.public.by_income_level.30001-48000',
      'latest.cost.net_price.public.by_income_level.48001-75000',
      'latest.cost.net_price.public.by_income_level.75001-110000',
      'latest.cost.net_price.public.by_income_level.110001-plus',
      'latest.cost.net_price.private.by_income_level.0-30000',
      'latest.cost.net_price.private.by_income_level.30001-48000',
      'latest.cost.net_price.private.by_income_level.48001-75000',
      'latest.cost.net_price.private.by_income_level.75001-110000',
      'latest.cost.net_price.private.by_income_level.110001-plus',
      'latest.aid.median_debt.completers.overall',
      'latest.repayment.repayment_cohort.3_year_declining_balance',
      ...BORROWER_REPAYMENT_FIELDS,
      'latest.completion.rate_suppressed.overall',
    ].join(',');

    const earningsFields = [
      'id',
      'ope6_id',
      'latest.earnings.6_yrs_after_entry.median',
      'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
      'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
      'latest.earnings.8_yrs_after_entry.median_earnings',
      'latest.earnings.10_yrs_after_entry.median',
    ].join(',');

    return Promise.all([
      this.fetchApi({ id: String(id), fields: costFields, per_page: 1 }, ctx),
      this.fetchApi({ id: String(id), fields: earningsFields, per_page: 1 }, ctx),
    ]);
  }

  /** Fetch comparison data for multiple schools on a specific topic */
  getComparisonData(
    ids: Array<string | number>,
    topic: 'costs' | 'admissions' | 'outcomes' | 'aid',
    ctx: Context,
  ): Promise<ScorecardApiResponse> {
    if (ids.length === 0)
      throw validationError('No school IDs provided.', {
        reason: 'api_validation',
        ...ctx.recoveryFor('api_validation'),
      });
    ids = [...new Set(ids.map(normalizeSchoolId))];
    const topicFields: Record<string, string> = {
      costs: [
        'id',
        'ope6_id',
        'school.name',
        'latest.cost.tuition.in_state',
        'latest.cost.tuition.out_of_state',
        'latest.cost.tuition.program_year',
        'latest.cost.attendance.academic_year',
        'latest.cost.attendance.program_year',
        'latest.cost.avg_net_price.overall',
        'latest.cost.net_price.public.by_income_level.0-30000',
        'latest.cost.net_price.public.by_income_level.30001-48000',
        'latest.cost.net_price.public.by_income_level.48001-75000',
        'latest.cost.net_price.public.by_income_level.75001-110000',
        'latest.cost.net_price.public.by_income_level.110001-plus',
        'latest.cost.net_price.private.by_income_level.0-30000',
        'latest.cost.net_price.private.by_income_level.30001-48000',
        'latest.cost.net_price.private.by_income_level.48001-75000',
        'latest.cost.net_price.private.by_income_level.75001-110000',
        'latest.cost.net_price.private.by_income_level.110001-plus',
        'latest.aid.median_debt.completers.overall',
      ].join(','),
      admissions: [
        'id',
        'ope6_id',
        'school.name',
        'latest.admissions.admission_rate.overall',
        'latest.admissions.sat_scores.average.overall',
        'latest.admissions.sat_scores.25th_percentile.math',
        'latest.admissions.sat_scores.75th_percentile.math',
        'latest.admissions.act_scores.25th_percentile.cumulative',
        'latest.admissions.act_scores.75th_percentile.cumulative',
        'latest.student.size',
      ].join(','),
      outcomes: [
        'id',
        'ope6_id',
        'school.name',
        'latest.completion.rate_suppressed.overall',
        'latest.completion.rate_suppressed.four_year',
        'latest.completion.rate_suppressed.lt_four_year_150percent',
        'latest.earnings.6_yrs_after_entry.median',
        'latest.earnings.10_yrs_after_entry.median',
        'latest.repayment.repayment_cohort.3_year_declining_balance',
        'latest.aid.median_debt.completers.overall',
      ].join(','),
      aid: [
        'id',
        'ope6_id',
        'school.name',
        'latest.aid.pell_grant_rate',
        'latest.aid.federal_loan_rate',
        'latest.aid.median_debt.completers.overall',
        'latest.repayment.repayment_cohort.3_year_declining_balance',
        'latest.cost.avg_net_price.overall',
      ].join(','),
    };

    const params: Record<string, string | number | undefined> = {
      id: ids.join(','),
      fields: `${topicFields[topic]},school.operating`,
      per_page: ids.length,
    };

    return this.fetchApi(params, ctx);
  }
}

// --- Init/accessor pattern ---

let _service: ScorecardService | undefined;

export function initScorecardService(config: AppConfig, storage: StorageService): void {
  _service = new ScorecardService(config, storage);
}

export function getScorecardService(): ScorecardService {
  if (!_service) {
    throw new Error('ScorecardService not initialized — call initScorecardService() in setup()');
  }
  return _service;
}
