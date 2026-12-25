/**
 * @fileoverview Embedded College Scorecard field catalog. Derived from the
 * Scorecard data dictionary. Static data — no API call required.
 * @module data/field-catalog
 */

import {
  BORROWER_REPAYMENT_SERIES,
  BORROWER_REPAYMENT_STATUSES,
  borrowerRepaymentField,
  describeLegacyRepayment,
  LEGACY_REPAYMENT_CONTEXT,
} from './repayment-context.js';

export interface FieldEntry {
  /** Thematic category */
  category: string;
  /** Human-readable description */
  description: string;
  /** API field path (e.g. "latest.cost.tuition.in_state") */
  path: string;
  /** Whether this field supports API-side sorting */
  sortable: boolean;
  /** Data type */
  type: 'integer' | 'float' | 'string' | 'boolean';
}

/** Core field catalog — most decision-relevant fields from the data dictionary. */
export const FIELD_CATALOG: FieldEntry[] = [
  // Identity
  {
    path: 'ope6_id',
    description:
      'Six-digit OPEID6 aggregation identity for pooled earnings, debt, and repayment; preserves leading zeros',
    type: 'string',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'id',
    description: 'Unique unit ID (use for ID-based lookups)',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.name',
    description: 'Institution name',
    type: 'string',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.city',
    description: 'City',
    type: 'string',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.state',
    description: 'State (two-letter code)',
    type: 'string',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.zip',
    description: 'ZIP code',
    type: 'string',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.school_url',
    description: 'Institution website URL',
    type: 'string',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.ownership',
    description: 'Control: 1=public, 2=private nonprofit, 3=private for-profit',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.carnegie_basic',
    description: 'Carnegie Basic Classification',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.locale',
    description:
      'Urbanization: 11=city-large, 12=city-midsize, 13=city-small, 21=suburb-large, 22=suburb-midsize, 23=suburb-small, 31=town-fringe, 32=town-distant, 33=town-remote, 41=rural-fringe, 42=rural-distant, 43=rural-remote',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.degrees_awarded.predominant',
    description:
      'Predominant degree: 0=not classified, 1=certificate, 2=associate, 3=bachelor, 4=entirely graduate-degree granting',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.institutional_characteristics.level',
    description: 'Level: 1=4-year, 2=2-year, 3=less-than-2-year',
    type: 'integer',
    sortable: false,
    category: 'identity',
  },
  {
    path: 'school.religious_affiliation',
    description: 'Religious affiliation code (0=none)',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.minority_serving.historically_black',
    description: 'Historically Black College or University flag',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.men_only',
    description: 'Men-only institution flag',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },
  {
    path: 'school.women_only',
    description: 'Women-only institution flag',
    type: 'integer',
    sortable: true,
    category: 'identity',
  },

  // Cost
  {
    path: 'latest.cost.tuition.program_year',
    description:
      'Tuition and fees for program-year institutions; not academic-year in-state or out-of-state tuition',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.tuition.in_state',
    description: 'In-state tuition and fees (list price)',
    type: 'integer',
    sortable: true,
    category: 'cost',
  },
  {
    path: 'latest.cost.tuition.out_of_state',
    description: 'Out-of-state tuition and fees (list price)',
    type: 'integer',
    sortable: true,
    category: 'cost',
  },
  {
    path: 'latest.cost.avg_net_price.overall',
    description: 'Average net price (all students receiving Title IV aid)',
    type: 'integer',
    sortable: true,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.public.by_income_level.0-30000',
    description: 'Net price for family income $0–$30,000 (public institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.public.by_income_level.30001-48000',
    description: 'Net price for family income $30,001–$48,000 (public institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.public.by_income_level.48001-75000',
    description: 'Net price for family income $48,001–$75,000 (public institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.public.by_income_level.75001-110000',
    description: 'Net price for family income $75,001–$110,000 (public institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.public.by_income_level.110001-plus',
    description: 'Net price for family income $110,001+ (public institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.private.by_income_level.0-30000',
    description: 'Net price for family income $0–$30,000 (private institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.private.by_income_level.30001-48000',
    description: 'Net price for family income $30,001–$48,000 (private institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.private.by_income_level.48001-75000',
    description: 'Net price for family income $48,001–$75,000 (private institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.private.by_income_level.75001-110000',
    description: 'Net price for family income $75,001–$110,000 (private institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.net_price.private.by_income_level.110001-plus',
    description: 'Net price for family income $110,001+ (private institutions)',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.attendance.academic_year',
    description: 'Total cost of attendance per academic year',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.attendance.program_year',
    description: 'Total cost of attendance per program year',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.roomboard.oncampus',
    description: 'On-campus room and board cost',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },
  {
    path: 'latest.cost.booksupply',
    description: 'Books and supplies cost',
    type: 'integer',
    sortable: false,
    category: 'cost',
  },

  // Admissions
  {
    path: 'latest.admissions.admission_rate.overall',
    description: 'Overall admission rate (0–1)',
    type: 'float',
    sortable: true,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.sat_scores.average.overall',
    description: 'Average SAT score (all sections)',
    type: 'integer',
    sortable: true,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.sat_scores.25th_percentile.critical_reading',
    description: 'SAT Critical Reading 25th percentile',
    type: 'integer',
    sortable: true,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.sat_scores.75th_percentile.critical_reading',
    description: 'SAT Critical Reading 75th percentile',
    type: 'integer',
    sortable: true,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.sat_scores.25th_percentile.math',
    description: 'SAT Math 25th percentile',
    type: 'integer',
    sortable: true,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.sat_scores.75th_percentile.math',
    description: 'SAT Math 75th percentile',
    type: 'integer',
    sortable: true,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.act_scores.25th_percentile.cumulative',
    description: 'ACT composite 25th percentile',
    type: 'integer',
    sortable: false,
    category: 'admissions',
  },
  {
    path: 'latest.admissions.act_scores.75th_percentile.cumulative',
    description: 'ACT composite 75th percentile',
    type: 'integer',
    sortable: false,
    category: 'admissions',
  },
  {
    path: 'latest.student.size',
    description: 'Total undergraduate enrollment',
    type: 'integer',
    sortable: true,
    category: 'admissions',
  },

  // Financial Aid
  {
    path: 'latest.aid.loan_principal',
    description: 'Median loan principal (institutional level)',
    type: 'integer',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.aid.median_debt.completers.overall',
    description: 'Median debt at graduation (completers)',
    type: 'integer',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.aid.median_debt.noncompleters',
    description: 'Median debt for non-completers',
    type: 'integer',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.aid.pell_grant_rate',
    description: 'Share of undergrads receiving Pell grants',
    type: 'float',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.aid.federal_loan_rate',
    description: 'Share of undergrads receiving federal loans',
    type: 'float',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.repayment.repayment_cohort.3_year_declining_balance',
    description: `Share of borrowers paying down principal (declining loan balance) 3 years after entering repayment (0–1), ${describeLegacyRepayment(LEGACY_REPAYMENT_CONTEXT[3])}`,
    type: 'float',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.repayment.repayment_cohort.1_year_declining_balance',
    description: `Share of borrowers paying down principal (declining loan balance) 1 year after entering repayment (0–1), ${describeLegacyRepayment(LEGACY_REPAYMENT_CONTEXT[1])}`,
    type: 'float',
    sortable: false,
    category: 'aid',
  },
  {
    path: 'latest.repayment.repayment_cohort.5_year_declining_balance',
    description: `Share of borrowers paying down principal (declining loan balance) 5 years after entering repayment (0–1), ${describeLegacyRepayment(LEGACY_REPAYMENT_CONTEXT[5])}`,
    type: 'float',
    sortable: false,
    category: 'aid',
  },

  ...BORROWER_REPAYMENT_SERIES.flatMap((series): FieldEntry[] => {
    const { horizon_years, data_file, repayment_entry_cohorts, measurement_period } = series;
    const countPath = borrowerRepaymentField(horizon_years, 'count');
    const vintage = `OPEID6 pooled; ${data_file} file, repayment-entry cohorts ${repayment_entry_cohorts.join(', ')}, measured ${measurement_period.join(', ')}`;
    return [
      {
        path: countPath,
        description: `Cohort count of undergraduate federal Direct Loan borrowers for the ${horizon_years}-year statuses (${vintage})`,
        type: 'integer',
        sortable: false,
        category: 'aid',
      },
      ...Object.values(BORROWER_REPAYMENT_STATUSES).map(
        ({ label, suffix }): FieldEntry => ({
          path: borrowerRepaymentField(horizon_years, suffix),
          description: `Share of undergraduate federal Direct Loan borrowers assigned ${label} at ${horizon_years} years, published as a decimal or bin. Denominator is ${countPath} (${vintage})`,
          type: 'string',
          sortable: false,
          category: 'aid',
        }),
      ),
    ];
  }),

  // Completion / Outcomes
  {
    path: 'latest.completion.rate_suppressed.overall',
    description:
      'Completion rate at 150% normal time (overall; two-year pooled and suppressed for small cohorts)',
    type: 'float',
    sortable: true,
    category: 'completion',
  },
  {
    path: 'latest.completion.rate_suppressed.four_year',
    description:
      'Completion rate for four-year institutions at 150% normal time (two-year pooled and suppressed for small cohorts)',
    type: 'float',
    sortable: false,
    category: 'completion',
  },
  {
    path: 'latest.completion.rate_suppressed.lt_four_year_150percent',
    description:
      'Completion rate for <4-year programs at 150% normal time (two-year pooled and suppressed for small cohorts)',
    type: 'float',
    sortable: false,
    category: 'completion',
  },
  {
    path: 'latest.completion.completion_rate_4yr_150nt',
    description:
      'Single-cohort (unpooled, unsuppressed) completion rate at 150% normal time for first-time, full-time students at four-year institutions; available in historical year files and distinct from pooled rate_suppressed.overall',
    type: 'float',
    sortable: false,
    category: 'completion',
  },
  {
    path: 'latest.completion.completion_rate_less_than_4yr_150nt',
    description:
      'Single-cohort (unpooled, unsuppressed) completion rate at 150% normal time for first-time, full-time students at less-than-four-year institutions; available in historical year files and distinct from pooled rate_suppressed.lt_four_year_150percent',
    type: 'float',
    sortable: false,
    category: 'completion',
  },
  {
    path: 'latest.completion.consumer_rate',
    description:
      'Website completion rate used by the College Scorecard site; not defined in the data dictionary and distinct from latest.completion.rate_suppressed.overall',
    type: 'float',
    sortable: true,
    category: 'completion',
  },

  // Retention
  {
    path: 'latest.student.retention_rate_suppressed.four_year.full_time_pooled',
    description:
      'Pooled share of first-time, full-time bachelor’s or equivalent degree-seeking undergraduates who return the next fall at four-year institutions',
    type: 'float',
    sortable: false,
    category: 'retention',
  },
  {
    path: 'latest.student.retention_rate_suppressed.lt_four_year.full_time_pooled',
    description:
      'Pooled share of first-time, full-time degree- or certificate-seeking undergraduates who return the next fall at less-than-four-year institutions',
    type: 'float',
    sortable: false,
    category: 'retention',
  },

  // Earnings — Institution Level
  {
    path: 'latest.earnings.6_yrs_after_entry.median',
    description: 'Median earnings 6 years after entry',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.8_yrs_after_entry.median_earnings',
    description: 'Median earnings 8 years after entry',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.10_yrs_after_entry.median',
    description: 'Median earnings 10 years after entry',
    type: 'integer',
    sortable: true,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.6_yrs_after_entry.percent_greater_than_25000',
    description:
      'Discontinued (2013–14 file; Treasury AY2006-07, AY2007-08 pooled cohort measured in CY2013, CY2014, 2016 dollars): share earning >$25k at 6 years. Use latest.earnings.6_yrs_after_entry.gt_threshold for current threshold data',
    type: 'float',
    sortable: true,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.1_yr_after_completion.median',
    description:
      'Median earnings of graduates working and not enrolled 1 year after completion (OPEID6 pooled)',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.4_yrs_after_completion.median',
    description:
      'Median earnings of graduates working and not enrolled 4 years after completion (OPEID6 pooled)',
    type: 'integer',
    sortable: true,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.5_yrs_after_completion.median',
    description:
      'Median earnings of graduates working and not enrolled 5 years after completion (OPEID6 pooled)',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.7_yrs_after_completion.median',
    description:
      'Median earnings of graduates working and not enrolled 7 years after completion (OPEID6 pooled)',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.hsearn.threshold.state',
    description:
      'State benchmark: median earnings of high-school graduates aged 25 to 34 in the institution state (ACS 5-year pooled; state-level, not OPEID6 pooled)',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.hsearn.threshold.national',
    description:
      'National benchmark: median earnings of high-school graduates aged 25 to 34 nationwide (ACS 5-year pooled)',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.6_yrs_after_entry.gt_threshold',
    description:
      'Share of entrants earning above the national high-school-graduate benchmark 6 years after entry (0–1, OPEID6 pooled; compared against the national benchmark, not the state figure)',
    type: 'float',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.8_yrs_after_entry.gt_threshold',
    description:
      'Share of entrants earning above the national high-school-graduate benchmark 8 years after entry (0–1, OPEID6 pooled; compared against the national benchmark, not the state figure)',
    type: 'float',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.10_yrs_after_entry.gt_threshold',
    description:
      'Share of entrants earning above the national high-school-graduate benchmark 10 years after entry (0–1, OPEID6 pooled; compared against the national benchmark, not the state figure)',
    type: 'float',
    sortable: false,
    category: 'earnings',
  },

  // Earnings percentiles
  {
    path: 'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
    description: '25th percentile earnings at 6 years',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.6_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
    description: '75th percentile earnings at 6 years',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.25',
    description: '25th percentile earnings at 10 years',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.10_yrs_after_entry.working_not_enrolled.earnings_percentile.75',
    description: '75th percentile earnings at 10 years',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },

  // Earnings by gender
  {
    path: 'latest.earnings.6_yrs_after_entry.median_earnings_non_male',
    description: 'Median earnings for non-male students at 6 years',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },
  {
    path: 'latest.earnings.6_yrs_after_entry.median_earnings_male',
    description: 'Median earnings for male students at 6 years',
    type: 'integer',
    sortable: false,
    category: 'earnings',
  },

  // Demographics
  {
    path: 'latest.student.demographics.race_ethnicity.white',
    description: 'Share of students identifying as white',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.race_ethnicity.black',
    description: 'Share of students identifying as Black',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.race_ethnicity.hispanic',
    description: 'Share of students identifying as Hispanic',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.race_ethnicity.asian',
    description: 'Share of students identifying as Asian',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.first_generation',
    description:
      'Discontinued (2016–17 file; NSLDS AY2015-16, AY2016-17 pooled earnings cohort): share of first-generation college students',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.age_entry',
    description:
      'Discontinued (2016–17 file; NSLDS AY2015-16, AY2016-17 pooled earnings cohort): average age at entry',
    type: 'integer',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.female_share',
    description:
      'Discontinued (2016–17 file; NSLDS AY2015-16, AY2016-17 pooled earnings cohort): share of students who are female. Use latest.student.demographics.women for current undergraduate enrollment',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.demographics.women',
    description:
      'Current share of degree-seeking undergraduate enrollment who are women (IPEDS Fall enrollment; replaces discontinued female_share)',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },
  {
    path: 'latest.student.part_time_share',
    description: 'Share of undergrads enrolled part-time',
    type: 'float',
    sortable: false,
    category: 'demographics',
  },

  // Programs — Field of Study
  {
    path: 'latest.programs.cip_4_digit.earnings.1_yr.overall_median_earnings',
    description:
      'Median earnings of graduates working and not enrolled 1 year after completion, pooled by OPEID6, CIP, and credential',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.earnings.4_yr.overall_median_earnings',
    description:
      'Median earnings of graduates working and not enrolled 4 years after completion, pooled by OPEID6, CIP, and credential',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.earnings.1_yr.working_not_enrolled.overall_count',
    description:
      'Graduate count matching completion-based 1-year program earnings; working and not enrolled',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.earnings.4_yr.working_not_enrolled.overall_count',
    description:
      'Graduate count matching completion-based 4-year program earnings; working and not enrolled',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.code',
    description: 'CIP 4-digit program code (e.g. "11.07")',
    type: 'string',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.title',
    description: 'Program title',
    type: 'string',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.earnings.highest.1_yr.overall_median_earnings',
    description:
      'Median earnings of graduates working and not enrolled 1 year after their highest credential, by program',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.earnings.highest.1_yr.working_not_enrolled.overall_count',
    description:
      'Graduates working and not enrolled 1 year after their highest credential, matching the program earnings median population',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.median',
    description:
      'Median cumulative Stafford/Grad PLUS borrowing among completers across institutions at the same academic level',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.debt.staff_grad_plus.all.all_inst.count',
    description:
      'Count of completers with Stafford/Grad PLUS debt across institutions at the same academic level (pooled by OPEID6, CIP, and credential)',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.counts.ipeds_awards1',
    description:
      'IPEDS awards in year 1 of the pooled debt cohort; not enrollment or unique students',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.counts.ipeds_awards2',
    description:
      'IPEDS awards in year 2 of the pooled debt cohort; not enrollment or unique students',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.credential.level',
    description:
      'Credential level: 1=undergraduate certificate, 2=associate, 3=bachelor, 4=post-baccalaureate certificate, 5=master, 6=doctoral, 7=first professional, 8=graduate/professional certificate, 99=non-credential',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.debt.staff_grad_plus.all.eval_inst.median',
    description:
      'Median cumulative Stafford/Grad PLUS borrowing disbursed at the evaluated institution, at the same academic level',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  {
    path: 'latest.programs.cip_4_digit.debt.staff_grad_plus.all.eval_inst.count',
    description:
      'Count of completers with Stafford/Grad PLUS debt disbursed at the evaluated institution, at the same academic level (pooled by OPEID6, CIP, and credential)',
    type: 'integer',
    sortable: false,
    category: 'programs',
  },
  ...([1, 4] as const).flatMap((years): FieldEntry[] => [
    {
      path: `latest.programs.cip_4_digit.earnings.${years}_yr.overall_median_earnings_national`,
      description: `National CIP and credential median earnings ${years} years after completion among graduates working and not enrolled`,
      type: 'integer',
      sortable: false,
      category: 'programs',
    },
    {
      path: `latest.programs.cip_4_digit.earnings.${years}_yr.overall_p25_earnings_national`,
      description: `National CIP and credential 25th-percentile earnings ${years} years after completion among graduates working and not enrolled`,
      type: 'integer',
      sortable: false,
      category: 'programs',
    },
    {
      path: `latest.programs.cip_4_digit.earnings.${years}_yr.overall_p75_earnings_national`,
      description: `National CIP and credential 75th-percentile earnings ${years} years after completion among graduates working and not enrolled`,
      type: 'integer',
      sortable: false,
      category: 'programs',
    },
    {
      path: `latest.programs.cip_4_digit.earnings.${years}_yr.working_not_enrolled.overall_count_national`,
      description: `National CIP and credential count of graduates working and not enrolled ${years} years after completion`,
      type: 'integer',
      sortable: false,
      category: 'programs',
    },
  ]),
];

/**
 * Search the field catalog by keyword — matches path, description, or category.
 * Returns up to `limit` results (default 30).
 */
export function searchFieldCatalog(query: string, limit = 30): FieldEntry[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return FIELD_CATALOG.slice(0, limit);

  const scored: Array<{ entry: FieldEntry; score: number }> = [];
  for (const entry of FIELD_CATALOG) {
    const haystack = `${entry.path} ${entry.description} ${entry.category}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (haystack.includes(term)) {
        score++;
        if (entry.path.includes(term)) score++;
        if (entry.category === term) score += 2;
      }
    }
    if (score > 0) scored.push({ entry, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.entry);
}
