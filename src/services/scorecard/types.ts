/**
 * @fileoverview Domain types for College Scorecard API responses.
 * @module services/scorecard/types
 */

type RawProgramMetric = number | 'PS' | 'PrivacySuppressed' | null;

interface RawProgramEarnings {
  overall_median_earnings?: RawProgramMetric;
  overall_median_earnings_national?: RawProgramMetric;
  overall_p25_earnings_national?: RawProgramMetric;
  overall_p75_earnings_national?: RawProgramMetric;
  working_not_enrolled?: {
    overall_count?: RawProgramMetric;
    overall_count_national?: RawProgramMetric;
  };
}

/** Nested program object returned under `latest.programs.cip_4_digit` */
export interface RawProgram {
  code?: string;
  counts?: {
    ipeds_awards1?: number | null;
    ipeds_awards2?: number | null;
  };
  credential?: { level?: number | null; title?: string | null };
  debt?: {
    staff_grad_plus?: {
      all?: {
        all_inst?: { count?: RawProgramMetric; median?: RawProgramMetric };
        eval_inst?: { count?: RawProgramMetric; median?: RawProgramMetric };
      };
    };
  };
  earnings?: {
    '1_yr'?: RawProgramEarnings;
    '4_yr'?: RawProgramEarnings;
    highest?: {
      '1_yr'?: {
        overall_median_earnings?: RawProgramMetric;
        working_not_enrolled?: { overall_count?: RawProgramMetric };
      };
    };
  };
  title?: string;
}

/** Exact nested `latest.programs.cip_4_digit.*` leaf paths matching every property of `RawProgram`. */
export const PROGRAM_LEAF_FIELDS = [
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
] as const;

/** Raw school record from the Scorecard API (fields vary by query). */
export interface RawSchoolRecord {
  id?: number;
  'latest.admissions.act_scores.25th_percentile.cumulative'?: number | null;
  'latest.admissions.act_scores.75th_percentile.cumulative'?: number | null;
  // Admissions
  'latest.admissions.admission_rate.overall'?: number | null;
  'latest.admissions.sat_scores.25th_percentile.critical_reading'?: number | null;
  'latest.admissions.sat_scores.25th_percentile.math'?: number | null;
  'latest.admissions.sat_scores.75th_percentile.critical_reading'?: number | null;
  'latest.admissions.sat_scores.75th_percentile.math'?: number | null;
  'latest.admissions.sat_scores.average.overall'?: number | null;
  'latest.aid.federal_loan_rate'?: number | null;
  // Aid
  'latest.aid.median_debt.completers.overall'?: number | null;
  'latest.aid.pell_grant_rate'?: number | null;
  // Completion
  'latest.completion.rate_suppressed.four_year'?: number | null;
  'latest.completion.rate_suppressed.lt_four_year_150percent'?: number | null;
  'latest.completion.rate_suppressed.overall'?: number | null;
  'latest.cost.attendance.academic_year'?: number | null;
  'latest.cost.attendance.program_year'?: number | null;
  'latest.cost.avg_net_price.overall'?: number | null;
  // Net price by family-income bracket — keyed by ownership (public vs private);
  // the API returns null for the inapplicable ownership when both sets are requested.
  'latest.cost.net_price.private.by_income_level.0-30000'?: number | null;
  'latest.cost.net_price.private.by_income_level.30001-48000'?: number | null;
  'latest.cost.net_price.private.by_income_level.48001-75000'?: number | null;
  'latest.cost.net_price.private.by_income_level.75001-110000'?: number | null;
  'latest.cost.net_price.private.by_income_level.110001-plus'?: number | null;
  'latest.cost.net_price.public.by_income_level.0-30000'?: number | null;
  'latest.cost.net_price.public.by_income_level.30001-48000'?: number | null;
  'latest.cost.net_price.public.by_income_level.48001-75000'?: number | null;
  'latest.cost.net_price.public.by_income_level.75001-110000'?: number | null;
  'latest.cost.net_price.public.by_income_level.110001-plus'?: number | null;
  // Cost
  'latest.cost.tuition.in_state'?: number | null;
  'latest.cost.tuition.out_of_state'?: number | null;
  'latest.cost.tuition.program_year'?: number | null;
  // Earnings
  'latest.earnings.1_yr_after_completion.median'?: number | null;
  'latest.earnings.4_yrs_after_completion.median'?: number | null;
  'latest.earnings.5_yrs_after_completion.median'?: number | null;
  'latest.earnings.6_yrs_after_entry.gt_threshold'?: number | null;
  'latest.earnings.6_yrs_after_entry.median'?: number | null;
  'latest.earnings.6_yrs_after_entry.median_earnings_male'?: number | null;
  'latest.earnings.6_yrs_after_entry.median_earnings_non_male'?: number | null;
  'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25'?: number | null;
  'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75'?: number | null;
  'latest.earnings.7_yrs_after_completion.median'?: number | null;
  'latest.earnings.8_yrs_after_entry.gt_threshold'?: number | null;
  'latest.earnings.8_yrs_after_entry.median_earnings'?: number | null;
  'latest.earnings.10_yrs_after_entry.gt_threshold'?: number | null;
  'latest.earnings.10_yrs_after_entry.median'?: number | null;
  'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.25'?: number | null;
  'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75'?: number | null;
  'latest.earnings.hsearn.threshold.national'?: number | null;
  'latest.earnings.hsearn.threshold.state'?: number | null;
  // Programs nested array
  'latest.programs.cip_4_digit'?: RawProgram[];
  // Share of the repayment cohort whose loan balance is declining (paying down
  // principal) 3 years after entering repayment — a 0–1 decimal, not a count.
  'latest.repayment.repayment_cohort.3_year_declining_balance'?: number | null;
  'latest.student.size'?: number | null;
  ope6_id?: string | null;
  'school.carnegie_basic'?: number | null;
  'school.city'?: string;
  'school.degrees_awarded.predominant'?: number | null;
  'school.institutional_characteristics.level'?: number | null;
  'school.locale'?: number | null;
  'school.men_only'?: number | null;
  'school.minority_serving.historically_black'?: number | null;
  'school.name'?: string;
  'school.operating'?: number | null;
  'school.ownership'?: number | null;
  'school.school_url'?: string;
  'school.state'?: string;
  'school.women_only'?: number | null;
  'school.zip'?: string;
  // Allow additional dynamic fields
  [key: string]: unknown;
}

/** Raw API response envelope */
export interface ScorecardApiResponse {
  metadata: {
    total: number;
    page: number;
    per_page: number;
  };
  results: RawSchoolRecord[];
}

/** Error shape returned by the Scorecard API */
export interface ScorecardApiError {
  error?: {
    code?: string;
    message?: string;
  };
  errors?: Array<{
    error?: string;
    input?: string;
    message?: string;
  }>;
}

/** Provider locale groups exposed as school-search selectors. */
export const SCHOOL_LOCALE_RANGES = {
  city: '11..13',
  suburb: '21..23',
  town: '31..33',
  rural: '41..43',
} as const;

/** Options for a search query */
export interface ScorecardSearchOptions {
  /** Acceptance rate range [min, max] 0-1 */
  acceptanceRateRange?: [number, number] | undefined;
  /** CIP code filter */
  cipCode?: string | undefined;
  /** Predominant degree level: 0-4 */
  degreeLevel?: number;
  /** Distance from zip (e.g. "50mi") */
  distance?: string | undefined;
  /** Additional query params */
  extraParams?: Record<string, string | number>;
  /** Custom field selection (comma-separated) */
  fields?: string;
  hbcu?: boolean;
  /** School unit ID(s) for batch lookup */
  id?: string | number | Array<string | number>;
  locale?: keyof typeof SCHOOL_LOCALE_RANGES;
  /** Inclusive average net price ceiling in dollars. */
  maxNetPrice?: number;
  /** Restrict to men-only institutions (true) or explicitly non-men-only (false). */
  menOnly?: boolean;
  /** Inclusive overall completion-rate floor as a proportion. */
  minCompletionRate?: number;
  /** School name full-text filter */
  name?: string | undefined;
  /** Restrict to institutions with the reported current operating certification flag. */
  operating?: boolean;
  /** Ownership type: 1=public, 2=private nonprofit, 3=for-profit */
  ownership?: number;
  page?: number;
  perPage?: number;
  /** Enrollment size range [min, max] */
  sizeRange?: [number, number] | undefined;
  /** Sort expression (e.g. "latest.cost.tuition.in_state:asc") */
  sort?: string | undefined;
  /** Two-letter state code */
  state?: string | undefined;
  /** Restrict to women-only institutions (true) or explicitly non-women-only (false). */
  womenOnly?: boolean;
  /** US zip code for geographic filter */
  zip?: string | undefined;
}
