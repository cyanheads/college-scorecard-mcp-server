---
name: college-scorecard-guide
description: Use scorecard_* tools for college shortlists, program comparisons, and affordability research. Resolve campus and CIP identities, follow program continuation, and check pooled outcomes, price periods, and earnings populations before drawing conclusions.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.2"
---

## Scope

Use College Scorecard for reported U.S. institution costs, admissions, completion, aid, and program outcomes. Self-hosted API-backed calls require SCORECARD_API_KEY; the public hosted server supplies its own key. Embedded CIP and field lookups make no API calls. Use reported cohort statistics as evidence for a shortlist, rather than treating them as an individual's aid offer or earnings forecast.

## Identifiers

Resolve school names with scorecard_search_schools and verify the returned campus name and location before retaining its UNITID. Name search normalizes punctuation (commas, quotes, asterisks, Hawaiian okina, curly apostrophes, and joined ampersands), retries once without standalone "the" or "and" on zero matches, and defaults to latest.student.size:desc when sort is omitted. Program searches also return school IDs for follow-up. An OPEID6 identifies an outcome reporting group across campuses; preserve its leading zeros and do not substitute it for a UNITID.

Resolve a discipline with scorecard_lookup_cip (which indexes all 464 four-digit groups, 2,173 active six-digit specializations, 1,039 NCES examples, verified aliases, and MBA/CS/IT/AI/HR/PR shorthands), then select the canonical four-digit group and the intended credential. When a six-digit specialization or example produces the match, the result includes optional matched_code and matched_title alongside the canonical four-digit group. Keep CIP and credential together when comparing programs; a school's predominant degree is not a program credential.

## Gates

1. **Establish coverage before claiming absence or a leader.** Follow returned continuation with the same selectors. Combining query and a caller-supplied sort in scorecard_search_schools orders rows only within provider name-match strength groups rather than globally; for a true global ranking, drop query and combine sort with degree_level, ownership, or state, or read every page and order rows locally. Program search orders rows within a fetched school page, not across every matching institution. School totals are not program totals, and an empty page after local filtering does not establish that no programs match elsewhere.
2. **Match outcome populations and vintages.** scorecard_get_earnings separates three sections: federally aided undergraduate entrants working and not enrolled regardless of completion (including 6/8/10-year gt_threshold shares compared strictly against the national high-school-graduate median wage, never the state figure), graduate completion medians at 1/4/5/7 years (completion_cohorts), and state/national ACS 5-year pooled high-school-graduate medians. Program completion earnings and legacy highest-credential earnings are separate populations. Read the returned provenance before comparing cohorts, measurement years, or dollar bases; if latest values differ from the embedded data-file reference, scorecard_get_earnings omits current_context for that data-file year with a notice rather than inferring a new vintage. Historical data-file years identify publication vintages and dollar values retain their published basis. Keep the discontinued three-year declining-balance rate separate from the two- and four-year borrower-status series, which use different cohorts and status definitions. Report a published bin as a range or bound and leave it out of numeric rankings.
3. **Check aggregation before comparing campuses.** Read metric_scope and ope6_id. Institution entrant earnings, graduate completion medians, gt_threshold shares, debt, and repayment pool at OPEID6, whereas state and national high-school-graduate medians are state-level and national ACS benchmarks (not OPEID6-pooled). School program earnings, debt, and debt borrower counts pool within OPEID6, CIP, and credential. National benchmarks cover CIP and credential across the country. Shared values do not establish independent campus performance. Keep campus award counts separate from enrollment and student counts.
4. **Check price periods before ordering costs.** Tuition and attendance each carry their own academic-year or program-year basis. Do not rank unlike periods together or infer one cost's basis from the other. For value analysis, retain net_price_basis and data_notes, including any fallback from the requested income bracket and the combination of campus prices with pooled outcomes.
5. **Preserve unknowns.** Unavailable values do not establish zero, free tuition, or privacy suppression. Use the availability field for the particular earnings or debt metric (including median_debt_availability, median_debt_count_availability, and graduate median_debt_at_institution_* fields); the legacy suppressed flag does not describe every completion series (check completion_1yr_reported_count and completion_4yr_reported_count). In scorecard_get_earnings, aggregate suppressed evaluates school-specific metrics only and excludes state/national ACS benchmarks. A missing projected field is not proof that the field path is invalid. A school reported as lacking current operating certification needs separate verification before you describe it as closed.
6. **Keep comparison scope explicit.** Ranks describe the returned comparison set and require at least two reporting schools per row. Admissions and aid participation rates are descriptive. A single found school or a single-reporter row supplies values without ranks or leaders. Completion cells carry completion_window (four_year or lt_four_year_150percent, omitted when ambiguous or unavailable), and min_completion_rate in school search likewise depends on institution level; respect unranked pooled, mixed-period price, and mixed-window completion rows, and process unprocessed_ids separately before presenting a shortlist as fully compared. Ranks from separate calls are not a single combined ranking.

## Workflows

### Build a school shortlist

Discover campuses, verify their identities, and use scorecard_compare_schools for the question's relevant topic. When ranking broadly in scorecard_search_schools, do not combine query with a caller-supplied sort unless you intend within-match-group ordering or plan to read every page and sort locally. For affordability, run scorecard_value_analysis on shortlisted campuses using the family's income when known. Present its source prices, price basis, ratios, and notes together; a ratio alone does not establish payback time or an individual return.

### Compare a field of study

Resolve CIP and credential first, then use scorecard_search_programs with the relevant school constraints. For nearby programs, supply a U.S. ZIP or ZIP+4 and optionally a distance such as 25mi or 40km. ZIP alone uses the provider's default radius. A title substring filters only the fetched school page. The tool reports when a supplied CIP takes precedence over a nonblank program_name. Follow next until the scoped search is exhausted.

Use completion_1yr_median for the current one-year comparison that drives program ordering and earnings filtering. Check completion_1yr_reported_count and completion_4yr_reported_count for coverage before interpreting legacy suppressed_count or unavailable_count. Keep completion_4yr_median separate, and label earnings_1yr_median as the legacy highest-credential series. Check each series' availability and provenance instead of filling a missing completion value with the legacy value. Fetch shortlisted campuses with scorecard_get_school and their program detail with scorecard_get_programs.

For national context, use completion_1yr_national and completion_4yr_national for the same CIP and credential. Check availability independently for median, p25, p75, and count. The dictionary does not specify the dollar year of the one-year national percentiles.

For graduate credentials 5–8, max_debt uses median_debt_at_institution (with median_debt_at_institution_availability, median_debt_at_institution_count, and median_debt_at_institution_count_availability). For other credentials it uses median_debt (with median_debt_availability, median_debt_count, and median_debt_count_availability), which includes same-level borrowing across institutions. When credential is omitted, the debt filter runs per program after the school page is fetched. An empty program page can still carry a next school page.

### Retrieve a complete inventory or projection

For scorecard_get_programs, follow nextOffset until null. For scorecard_search_programs, follow next rather than advancing school pages yourself; shown counts returned program rows and schools_shown counts fetched schools. For scorecard_lookup_cip, continue from nextOffset when present or narrow the discipline before selecting a code.

The scorecard://programs/{id} resource returns the first program page in provider order. Follow its nextUri through scorecard://programs/{id}/page/{offset}/{limit} until null. Resource URI limits are positive decimal integers and cap at 100. Use the offset from that resource path, since the tools order rows by completion earnings.

For custom metrics, discover paths with scorecard_list_fields (118 curated entries: 30 sortable, 88 unsortable) before projecting with scorecard_get_school. Replace a leading latest. prefix with a data-file start year (1996–2025) to query historical files; coverage varies by field. Use only fields marked sortable for school sorting. Projected program arrays retain provider positions; follow each school's program_pages continuation with the same fields and school identity, preserving sparse positions rather than joining independent arrays by their nonempty elements.
