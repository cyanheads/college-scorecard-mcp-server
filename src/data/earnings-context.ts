/**
 * @fileoverview Institution earnings provenance from the Scorecard data dictionary.
 * @module data/earnings-context
 */

/** Verified file vintage, cohorts or survey source, calendar measurements, and dollar basis. */
export interface EarningsContext {
  completion_cohorts?: string[];
  data_file_year: number;
  dollar_year?: number;
  entry_cohorts?: string[];
  measurement_years?: number[];
  source?: string;
}

/** Entrant institution metrics (OPEID6-pooled, entry cohorts) and their official API suffixes. */
export const ENTRANT_EARNINGS_FIELDS = {
  earnings_6yr_median: '6_yrs_after_entry.median',
  earnings_6yr_p25: '6_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
  earnings_6yr_p75: '6_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
  earnings_8yr_median: '8_yrs_after_entry.median_earnings',
  earnings_10yr_median: '10_yrs_after_entry.median',
  earnings_10yr_p25: '10_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
  earnings_10yr_p75: '10_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
  earnings_6yr_non_male_median: '6_yrs_after_entry.median_earnings_non_male',
  earnings_6yr_male_median: '6_yrs_after_entry.median_earnings_male',
  earnings_6yr_gt_hs_threshold: '6_yrs_after_entry.gt_threshold',
  earnings_8yr_gt_hs_threshold: '8_yrs_after_entry.gt_threshold',
  earnings_10yr_gt_hs_threshold: '10_yrs_after_entry.gt_threshold',
} as const;

/** Graduate completion metrics (OPEID6-pooled, completion cohorts) and their official API suffixes. */
export const GRADUATE_EARNINGS_FIELDS = {
  graduates_1yr_median: '1_yr_after_completion.median',
  graduates_4yr_median: '4_yrs_after_completion.median',
  graduates_5yr_median: '5_yrs_after_completion.median',
  graduates_7yr_median: '7_yrs_after_completion.median',
} as const;

/** School-specific current earnings metrics (OPEID6-pooled; evaluated for suppression and drift). */
export const SCHOOL_EARNINGS_FIELDS = {
  ...ENTRANT_EARNINGS_FIELDS,
  ...GRADUATE_EARNINGS_FIELDS,
} as const;

/** High-school-graduate ACS wage benchmarks (state-level and national; not OPEID6-pooled). */
export const HIGH_SCHOOL_BENCHMARK_FIELDS = {
  hs_graduate_state_median: 'hsearn.threshold.state',
  hs_graduate_national_median: 'hsearn.threshold.national',
} as const;

/** All supported current institution earnings and benchmark metrics and their official API suffixes. */
export const EARNINGS_FIELDS = {
  ...SCHOOL_EARNINGS_FIELDS,
  ...HIGH_SCHOOL_BENCHMARK_FIELDS,
} as const;

/** Keys for school-specific (non-ACS) current earnings metrics. */
export type SchoolEarningsMetric = keyof typeof SCHOOL_EARNINGS_FIELDS;

/** All numeric keys exposed by scorecard_get_earnings. */
export type EarningsMetric = keyof typeof EARNINGS_FIELDS;

/**
 * Source: CollegeScorecardDataDictionary.xlsx, Institution_Cohort_Map and
 * Most_Recent_Inst_Cohort_Map (October 15, 2026 release).
 * https://collegescorecard.ed.gov/files/CollegeScorecardDataDictionary.xlsx
 * Every cell below is transcribed from the named metric's map; no year arithmetic
 * determines cohorts or inflation. NA cells retain the requested file year only.
 */
const SIX_YEAR_CONTEXTS: Record<number, EarningsContext> & { 2022: EarningsContext } = {
  2003: {
    data_file_year: 2003,
    entry_cohorts: ['1996-97', '1997-98'],
    measurement_years: [2003, 2004],
    dollar_year: 2014,
  },
  2005: {
    data_file_year: 2005,
    entry_cohorts: ['1998-99', '1999-00'],
    measurement_years: [2005, 2006],
    dollar_year: 2014,
  },
  2007: {
    data_file_year: 2007,
    entry_cohorts: ['2000-01', '2001-02'],
    measurement_years: [2007, 2008],
    dollar_year: 2014,
  },
  2009: {
    data_file_year: 2009,
    entry_cohorts: ['2002-03', '2003-04'],
    measurement_years: [2009, 2010],
    dollar_year: 2014,
  },
  2011: {
    data_file_year: 2011,
    entry_cohorts: ['2004-05', '2005-06'],
    measurement_years: [2011, 2012],
    dollar_year: 2014,
  },
  2012: {
    data_file_year: 2012,
    entry_cohorts: ['2005-06', '2006-07'],
    measurement_years: [2012, 2013],
    dollar_year: 2015,
  },
  2013: {
    data_file_year: 2013,
    entry_cohorts: ['2006-07', '2007-08'],
    measurement_years: [2013, 2014],
    dollar_year: 2016,
  },
  2014: {
    data_file_year: 2014,
    entry_cohorts: ['2007-08', '2008-09'],
    measurement_years: [2014, 2015],
    dollar_year: 2017,
  },
  2020: {
    data_file_year: 2020,
    entry_cohorts: ['2013-14', '2014-15'],
    measurement_years: [2020, 2021],
    dollar_year: 2022,
  },
  2022: {
    data_file_year: 2022,
    entry_cohorts: ['2015-16', '2016-17'],
    measurement_years: [2022, 2023],
    dollar_year: 2024,
  },
};

const TEN_YEAR_CONTEXTS: Record<number, EarningsContext> & { 2022: EarningsContext } = {
  2007: {
    data_file_year: 2007,
    entry_cohorts: ['1996-97', '1997-98'],
    measurement_years: [2007, 2008],
    dollar_year: 2014,
  },
  2009: {
    data_file_year: 2009,
    entry_cohorts: ['1998-99', '1999-00'],
    measurement_years: [2009, 2010],
    dollar_year: 2014,
  },
  2011: {
    data_file_year: 2011,
    entry_cohorts: ['2000-01', '2001-02'],
    measurement_years: [2011, 2012],
    dollar_year: 2014,
  },
  2012: {
    data_file_year: 2012,
    entry_cohorts: ['2001-02', '2002-03'],
    measurement_years: [2012, 2013],
    dollar_year: 2015,
  },
  2013: {
    data_file_year: 2013,
    entry_cohorts: ['2002-03', '2003-04'],
    measurement_years: [2013, 2014],
    dollar_year: 2016,
  },
  2014: {
    data_file_year: 2014,
    entry_cohorts: ['2003-04', '2004-05'],
    measurement_years: [2014, 2015],
    dollar_year: 2017,
  },
  2020: {
    data_file_year: 2020,
    entry_cohorts: ['2009-10', '2010-11'],
    measurement_years: [2020, 2021],
    dollar_year: 2022,
  },
  2022: {
    data_file_year: 2022,
    entry_cohorts: ['2011-12', '2012-13'],
    measurement_years: [2022, 2023],
    dollar_year: 2024,
  },
};

const EIGHT_YEAR_2022_CONTEXT: EarningsContext = {
  data_file_year: 2022,
  entry_cohorts: ['2013-14', '2014-15'],
  measurement_years: [2022, 2023],
  dollar_year: 2024,
};

const ACS_HIGH_SCHOOL_CONTEXT: EarningsContext = {
  data_file_year: 2022,
  dollar_year: 2024,
  source: 'ACS 5-year pooled (2024 ACS in Merged2022_23; 2023 ACS in Most_Recent_Inst_Cohort_Map)',
};

/** Official per-metric latest file provenance from the verified Scorecard data dictionary. */
export const LATEST_EARNINGS_CONTEXT: Record<EarningsMetric, EarningsContext> = {
  earnings_6yr_median: SIX_YEAR_CONTEXTS[2022],
  earnings_6yr_p25: SIX_YEAR_CONTEXTS[2022],
  earnings_6yr_p75: SIX_YEAR_CONTEXTS[2022],
  earnings_6yr_non_male_median: SIX_YEAR_CONTEXTS[2022],
  earnings_6yr_male_median: SIX_YEAR_CONTEXTS[2022],
  earnings_8yr_median: EIGHT_YEAR_2022_CONTEXT,
  earnings_10yr_median: TEN_YEAR_CONTEXTS[2022],
  earnings_10yr_p25: TEN_YEAR_CONTEXTS[2022],
  earnings_10yr_p75: TEN_YEAR_CONTEXTS[2022],
  earnings_6yr_gt_hs_threshold: SIX_YEAR_CONTEXTS[2022],
  earnings_8yr_gt_hs_threshold: EIGHT_YEAR_2022_CONTEXT,
  earnings_10yr_gt_hs_threshold: TEN_YEAR_CONTEXTS[2022],
  graduates_1yr_median: {
    data_file_year: 2022,
    completion_cohorts: ['2020-21', '2021-22'],
    measurement_years: [2022, 2023],
    dollar_year: 2024,
  },
  graduates_4yr_median: {
    data_file_year: 2022,
    completion_cohorts: ['2017-18', '2018-19'],
    measurement_years: [2022, 2023],
    dollar_year: 2024,
  },
  graduates_5yr_median: {
    data_file_year: 2022,
    completion_cohorts: ['2016-17', '2017-18'],
    measurement_years: [2022, 2023],
    dollar_year: 2024,
  },
  graduates_7yr_median: {
    data_file_year: 2022,
    completion_cohorts: ['2014-15', '2015-16'],
    measurement_years: [2022, 2023],
    dollar_year: 2024,
  },
  hs_graduate_state_median: ACS_HIGH_SCHOOL_CONTEXT,
  hs_graduate_national_median: ACS_HIGH_SCHOOL_CONTEXT,
};

/** Year-qualified API field paths used at runtime to detect provenance drift for non-ACS metrics. */
export const EARNINGS_REFERENCE_FIELDS: readonly string[] = (
  Object.entries(SCHOOL_EARNINGS_FIELDS) as [SchoolEarningsMetric, string][]
).map(([key, suffix]) => `${LATEST_EARNINGS_CONTEXT[key].data_file_year}.earnings.${suffix}`);

/** Read verified historical metadata; unavailable metadata is never inferred. */
export function historicalEarningsContext(year: number) {
  return {
    earnings_6yr_median: SIX_YEAR_CONTEXTS[year] ?? { data_file_year: year },
    earnings_10yr_median: TEN_YEAR_CONTEXTS[year] ?? { data_file_year: year },
  };
}
