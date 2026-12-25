# College Scorecard MCP Server — Design

## MCP Surface

### Tools

| Name | Description | Key Inputs | Annotations |
|:-----|:------------|:-----------|:------------|
| `scorecard_search_schools` | Search institutions with provider-side filters and API sorting. Returns core identity, operating certification, and cost metrics. | `query`, `state`, `ownership`, `degree_level`, `size_range`, `acceptance_rate_range`, `zip`, `distance`, `cip_code`, `sort`, `men_only`, `women_only`, `operating`, `hbcu`, `locale`, `max_net_price`, `min_completion_rate`, `per_page`, `page` | `readOnlyHint` |
| `scorecard_get_school` | Institutional profiles with costs, outcomes, scope, and optional raw projections. Serves the first 100 distinct IDs; reports missing and unprocessed IDs separately. | `id` (string or array), `fields`, `program_limit`, `program_offset` | `readOnlyHint`, `idempotentHint` |
| `scorecard_compare_schools` | Compare the first five distinct IDs from up to 1,000 raw inputs. Rank eligible prices and outcomes when at least two schools report a value. | `ids`, `topic` | `readOnlyHint` |
| `scorecard_get_programs` | Paged one- and four-year school completion earnings and national benchmarks, legacy highest-credential outcomes, debt, and campus awards. School one-year completion earnings drive ordering and filters. | `id`, `cip_code`, `min_earnings`, `credential_level`, `limit`, `offset` | `readOnlyHint`, `idempotentHint` |
| `scorecard_search_programs` | Find programs by CIP × credential or local title filter. School totals come from the upstream query. Row continuation drains current matches before advancing the school page. | `cip_code`, `credential_level`, `program_name`, `state`, `ownership`, `zip`, `distance`, `max_net_price`, `min_earnings`, `max_debt`, `per_page`, `page`, `limit`, `offset` | `readOnlyHint` |
| `scorecard_get_earnings` | Institution earnings across three sections: entrant outcomes (6/8/10-year medians, 6/10-year percentiles, non-male/male 6-year medians, and shares above the national high-school-graduate benchmark), graduate completion medians (1/4/5/7-year), and state/national ACS high-school-graduate benchmarks, with per-metric availability and runtime provenance drift checks. `years` selects data-file vintages. | `id`, `years` | `readOnlyHint`, `idempotentHint` |
| `scorecard_value_analysis` | Combines cost, debt, repayment progress, and earnings for one school, with derived ratios and source figures. `family_income` selects the applicable net price bracket. | `id`, `family_income` | `readOnlyHint` |
| `scorecard_lookup_cip` | Search all 464 CIP 2020 four-digit groups, 2,173 active six-digit specializations, 1,039 NCES examples, verified aliases, and `MBA`/`CS`/`IT`/`AI`/`HR`/`PR` shorthands before filtering programs. | `query`, `limit`, `offset` | `readOnlyHint`, `idempotentHint`, `openWorldHint: false` |
| `scorecard_list_fields` | Search the Scorecard field catalog by keyword. Returns field paths, descriptions, types, and sort support. Use before passing custom `fields` to `scorecard_get_school`. | `query`, `limit` | `readOnlyHint`, `idempotentHint`, `openWorldHint: false` |

### Resources

| URI Template | Description | Pagination |
|:-------------|:------------|:-----------|
| `scorecard://school/{id}` | Institutional profile by unit ID — injectable context for school-specific conversations. | No |
| `scorecard://programs/{id}` | First program page in provider order. | Follow `nextUri` |
| `scorecard://programs/{id}/page/{offset}/{limit}` | Program continuation with full matching total and separate series provenance. | Zero-based offset, positive decimal integer limit clamped at 100 |

### Prompts

| Name | Description | Args |
|:-----|:------------|:-----|
| `scorecard_compare_prompt` | Structures a multi-school comparison analysis using Scorecard data. | `school_names`, `focus` (costs / outcomes / programs) |

---

## Overview

`college-scorecard-mcp-server` wraps the U.S. Department of Education's College Scorecard API (`api.data.gov/ed/collegescorecard/v1`), which covers ~6,500 Title IV institutions and ~2,800 data fields spanning costs, outcomes, demographics, financial aid, and field-of-study earnings. The server surfaces the most decision-relevant slice of that data — program graduate earnings and institution entrant earnings, net price by income bracket, debt loads, and completion rates — via a tool surface designed for the questions people actually ask about colleges: "Is this school worth it?", "Which CS programs pay off?", "How do these schools compare?", "Find schools matching my criteria."

Program-level outcomes separate completion-based one-/four-year earnings from legacy highest-credential one-year earnings, with provenance for each population. Current one-year completion earnings drive filters and ordering within each fetched school page; callers follow row and school continuation to inspect the full scoped set.

Target users: agents helping with college research, financial planning, career exploration, and higher education policy analysis.

---

## Requirements

- API key from api.data.gov (free registration, `SCORECARD_API_KEY` env var)
- Rate limit: 1,000 requests/hour per key — field selection is critical to staying within budget
- Data is read-only; no write operations exist
- ~6,500 institutions; data updated periodically (last updated March 2026)
- Field-of-study (program) data trails institution data by ~2 years due to earnings cohort lag
- Earnings data uses the `latest.*` shorthand for most recent cohort; individual year fields available for trend queries
- Null/absent metrics are unavailable with unknown cause. Only explicit `PS` / `PrivacySuppressed` markers establish privacy suppression, without establishing its particular cause.
- School sorting forwards the sort expression to the API. Program search orders the fetched page locally by earnings.
- Batch ID lookup normalizes and deduplicates up to 1,000 raw elements, fetches the first 100 distinct IDs (splitting batches over 10 IDs in halves on HTTP 500 with concurrency ≤ 2 while preserving order and `missing_ids`), and reports missing processed IDs separately from unchecked excess
- Both search tools accept ZIP or ZIP+4 and nonnegative decimal radii in miles or kilometers. Bare radii mean miles, ZIP alone uses the provider default, and a meaningful radius requires ZIP.
- Programs returned as nested array under school record; filtering by CIP code returns only matching programs unless `all_programs_nested=true` is passed
- `scorecard_lookup_cip` is served from an embedded CIP code taxonomy (static data, no API call required)
- `scorecard_list_fields` is served from an embedded field catalog derived from the data dictionary (static data, no API call required)

---

## Services

| Service | Wraps | Used By |
|:--------|:------|:--------|
| `ScorecardService` | College Scorecard API (`api.data.gov/ed/collegescorecard/v1`) | All tools except `scorecard_lookup_cip` and `scorecard_list_fields` |

---

## Config

| Env Var | Required | Description |
|:--------|:---------|:------------|
| `SCORECARD_API_KEY` | Yes | API key from api.data.gov (free registration at https://api.data.gov/signup) |

---

## Implementation Order

1. Config and server setup (`SCORECARD_API_KEY`)
2. Embedded data: CIP code taxonomy + field catalog (static JSON, bundled)
3. `ScorecardService` — fetch wrapper with retry, field selection, and pagination
4. `scorecard_lookup_cip` — static data tool, no service dependency
5. `scorecard_list_fields` — static data tool, no service dependency
6. `scorecard_search_schools` — primary discovery tool
7. `scorecard_get_school` — profile fetcher (single + batch IDs)
8. `scorecard_get_programs` — program outcomes for one school
9. `scorecard_get_earnings` — earnings time series
10. `scorecard_search_programs` — cross-institution program search
11. `scorecard_compare_schools` — normalized comparison table
12. `scorecard_value_analysis` — workflow tool
13. Resources and prompt

Each step is independently testable.

---

## Domain Mapping

| Noun | API fields prefix | Operations |
|:-----|:-----------------|:-----------|
| School (institution) | `school.*`, `latest.*` | search by name/filters, get by ID, batch get, geographic search, program-filtered search |
| Program (field of study) | `latest.programs.cip_4_digit.*` | list by school, filter by CIP code, search across schools, filter by earnings/debt |
| Earnings (institution-level) | `latest.earnings.*`, `{year}.earnings.*` | get snapshot with percentiles, get time series |
| Cost | `latest.cost.*`, `latest.aid.*` | included in school profile and value analysis |
| Admissions | `latest.admissions.*` | included in school profile and search filters |
| CIP codes | embedded taxonomy | keyword-to-code lookup (static) |
| Field catalog | embedded dictionary | keyword-to-field-path lookup (static) |

---

## Workflow Analysis

### `scorecard_value_analysis`

Answers "is this school worth it?" by combining data that otherwise requires two API round-trips and post-processing arithmetic the caller should not have to do.

| # | Call | Purpose |
|:--|:-----|:--------|
| 1 | `GET /schools?id={id}&fields=...cost,aid,completion,repayment...` | Fetch costs, debt, completion, operating certification, and repayment |
| 2 | `GET /schools?id={id}&fields=...earnings...` | Fetch median + P25/P75 earnings at 6, 8, 10 years |
| — | Synthesize | Compute debt-to-earnings and net-price ratios using 6-year earnings; select applicable net price bracket if `family_income` provided; flag missing data |

Calls 1 and 2 run in parallel via `Promise.all`, each restricted to the requested school ID.

**Output fields:**
- `school_name`, `school_id` — for chaining
- `list_price` — available academic-year tuition, otherwise program-year tuition, with `tuition_basis`; attendance selects its basis independently
- `net_price_overall`, `net_price_for_income`, `family_income`, `applicable_income_bracket` — source estimates, effective income, and applicable bracket, retained even when the bracket estimate is unavailable
- `effective_net_price`, `net_price_basis` — price used in the annual-earnings ratio and its basis (`income_bracket`, `overall`, or `unavailable`); notes disclose missing-bracket fallback
- `median_debt` — median debt at graduation
- `graduation_rate` — completion rate at 150% normal time
- `operating` — current operating certification when reported
- `repayment_progress_3yr` and `repayment_progress_3yr_context` — historical share of borrowers paying down principal three years after repayment entry, with publication status and vintage
- `borrower_repayment` — two- and four-year undergraduate federal Direct Loan status series with separate denominators and provenance
- `earnings_6yr_median`, `earnings_10yr_median` — institution-level, across all programs
- `debt_to_earnings_ratio` — `median_debt / earnings_6yr_median`
- `net_price_to_annual_earnings` — income-specific net price when available, otherwise overall net price, divided by median annual earnings measured 6 years after entry
- `data_notes` — flags any suppressed or null fields and what they mean

### `scorecard_compare_schools`

Returns comparison rows with reported values and availability. Eligible rows can include ranks and a leader summary for the result set.

| # | Call | Purpose |
|:--|:-----|:--------|
| 1 | `GET /schools?id={ids,comma-separated}&fields=...topic-specific...` | Fetch topic-specific fields for all schools in one request |
| — | Normalize | Compute ordinal competition ranks from strictly better available values (1, 1, 3); summaries name co-leaders |

Topics and their field sets:
- `costs` — effective tuition and attendance, academic-year and program-year prices, overall and income-bracket net prices, median debt
- `admissions` — acceptance rate, SAT/ACT range, enrollment size
- `outcomes` — graduation rate, earnings at 6/10yr, historical three-year repayment progress, median debt
- `aid` — Pell grant rate, federal loan rate, median debt, historical three-year repayment progress, overall net price

---

## Design Decisions

### Comparison ranks

`get_school` with an array returns profiles. `compare_schools` normalizes and deduplicates up to 1,000 raw IDs before selecting the first five. Missing processed IDs and untouched excess are separate. Eligible price, debt, completion, earnings, and repayment rows require at least two reporting schools to rank and use competition ranks with tied-leader summaries. Admissions metrics, aid participation rates, and single-reporter rows remain unranked. A single found school returns values without ranks or a leader summary. Missing values receive no rank. `summary` covers every ranked row grouped by leader in first-appearance order (no row cap), followed by unranked-row notices.

Institution earnings, debt, and repayment pool at OPEID6. A repeated known OPEID6 leaves the entire pooled comparison row unranked, preventing repeated observations from appearing to be independent campus results. Campus completion inspects `latest.completion.rate_suppressed.four_year` and `lt_four_year_150percent` alongside `overall`: each cell emits `completion_window` (`four_year` or `lt_four_year_150percent`) when `overall` is reported and exactly one component field is reported, omitting `completion_window` when ambiguous or unavailable. A completion row mixing `four_year` and `lt_four_year_150percent` windows stays unranked with a row note and enrichment notice; same-window completion retains ordinary ranks. Effective tuition and attendance each prefer available academic-year values, including zero, then program-year values; rows mixing periods remain unranked. Raw academic tuition and program prices stay separately named. Net-price income fallback is unchanged and never substitutes tuition.

### Repayment populations and vintage

`src/data/repayment-context.ts` records vintages from the Scorecard data dictionary. The discontinued declining-balance metric measures borrowers paying down principal. The three-year value comes from the 2016–17 file and covers FY2013–FY2014 repayment-entry cohorts measured in FY2016–FY2017. School profiles and value analysis attach context when that value is available. Outcomes and aid comparison rows include the same provenance.

Default school profiles and value analysis also return making progress, default, and paid in full, three of eight mutually exclusive statuses for OPEID6-pooled undergraduate federal Direct Loan borrowers. The two-year series comes from the 2019–20 file and covers AY2016–17 and AY2017–18 cohorts measured in 2018–19 and 2019–20. The four-year series comes from the 2020–21 file and covers AY2015–16 and AY2016–17 cohorts measured in 2019–20 and 2020–21. Each series uses its own cohort count when reported.

Decimal shares carry a numeric value and the reported text. Bins such as `0.15-0.19` and `<=0.05` carry the reported text only. Null, absence, and `NA` are unavailable. Explicit privacy markers retain their own availability state. Unsupported rates are unavailable with a notice and leave the rest of the profile usable. Comparison ranks use the historical declining-balance rate only.

### `latest.*` shorthand vs. explicit year fields

Tools default to `latest.*`, whose provenance is per metric. In custom `scorecard_get_school` `fields`, replacing a leading `latest.` prefix with a data-file start year (`1996–2025`, e.g. `2015.student.size`) queries historical files (coverage varies by field). Earnings `years` selects published data-file start years 1996–2025, including unavailable years; invalid years fail before fetching. `trend[].year` is a file vintage, not an entry year.

`scorecard_get_earnings` separates three sections: (1) `current` federally aided undergraduate entrants working and not enrolled regardless of completion (OPEID6-pooled: 6/8/10-year medians, 6/10-year percentiles, non-male/male 6-year medians, and 6/8/10-year `gt_threshold` shares compared strictly against the **national** high-school-graduate median wage, not the state figure), (2) `graduates` completion medians at 1/4/5/7 years after completion (OPEID6-pooled, carrying `completion_cohorts`), and (3) `high_school_benchmark` state and national ACS 5-year pooled high-school-graduate medians (aged 25–34; state-level and national, not OPEID6-pooled, and excluded from aggregate `suppressed`).

`src/data/earnings-context.ts` transcribes the official Institution_Cohort_Map and Most_Recent_Inst_Cohort_Map. `current_context` and each trend `context` map metrics to verified `data_file_year`, academic `entry_cohorts` or `completion_cohorts` (or `source` for ACS benchmarks), calendar `measurement_years`, and `dollar_year`. Unknown metadata is omitted. Current institution earnings use the 2022 file, measured in 2022/2023 and expressed in 2024 dollars. Latest provenance is established from the official map, never calendar arithmetic or a per-request dictionary fetch. At runtime, `scorecard_get_earnings` requests `{data_file_year}.earnings.*` (`EARNINGS_REFERENCE_FIELDS`) beside `latest.earnings.*` in the same call (zero extra requests, deduplicated with `years`), compares finite numbers only, and on any mismatch retains values and `current_availability` while omitting `current_context` for that data-file year with one notice rather than inferring a new vintage. Dollar bases differ by file vintage; values are not re-inflated. `bun run check:earnings-provenance` checks all supported latest cells and their historical 2022 counterparts during maintenance.

### Field pre-selection strategy

Each tool selects fields for its purpose, including institution earnings percentiles where available. Program queries (`getSchoolPrograms` and `searchPrograms`) request `PROGRAM_LEAF_FIELDS` — 24 explicit nested `latest.programs.cip_4_digit.*` leaf paths matching `RawProgram` — instead of bare `latest.programs.cip_4_digit`, avoiding extraneous provider subtrees. `scorecard_get_school` exposes a `fields` override; the search tools use their fixed field sets. `scorecard_list_fields` supplies the field paths and descriptions for that override and tips callers on year-keyed `latest.` replacement (`1996–2025`).

Custom school projections always fetch `id`, `school.name`, and `ope6_id`, then return requested values in `selected_fields` and response omissions in `absent_fields`. Nested program leaves retain their provider parent subtree. `program_limit`/`program_offset` slice contiguous provider positions without sorting or compacting sparse values; each school's `program_pages` identifies the parent, full total, and continuation. Arbitrary JSON and explicit null remain distinct from absence. Default profiles retain the curated mapper, including `school.minority_serving.historically_black` as a true/false/unknown flag.

For batch `scorecard_get_school` requests exceeding 10 distinct IDs, `getSchoolProfiles` attempts one request without HTTP 500 retry; on HTTP 500 it splits recursively in halves down to chunks of at most 10 IDs with bounded concurrency (`<= 2`), reassembling results in requested ID order and preserving `missing_ids`. Non-500 errors and batches of 10 or fewer IDs keep normal transient retry.

### Input normalization and classified failures

Required IDs are positive safe integers. Base-10 strings accept whitespace, leading zeros, plus, decimal, and exponent forms only when they resolve to a positive safe integer; hexadecimal, nonfinite, fractional, zero, negative, and unsafe values are rejected. An empty profile batch retains semantic ValidationError with zero requests. State lists/case, four-digit CIP dots, sort direction case, and reversed range endpoints normalize without dropping meaningful filters. Optional blanks are unset; required catalog queries are nonblank. Each search echoes effective selectors in a replayable shape, including defaults and excluding selectors ignored by precedence.

Negative school and program `max_net_price`, program `max_debt`, and value-analysis `family_income` normalize to zero with a notice. Historical earnings years are deduplicated in caller order. CIP lookup maps six-digit codes to their four-digit group with a notice. Program selectors continue to accept four-digit codes.

Provider range serialization uses `0.0` for a zero upper endpoint because the API rejects ranges ending in `..0`. The effective query retains numeric zero. School name search strips `,`, `"`, and `*` (failing `api_validation` when a nonblank query contains only those characters, with or without curly quotes), strips curly double quotes (`“`, `”`) when other text remains while preserving curly-quote-only queries, removes Hawaiian okina (`ʻ`), straightens curly/modifier apostrophes to `'` with ASCII vowel-apostrophe-vowel spaced, and spaces joined ampersands while keeping standalone `&`. On `total === 0`, school search retries once dropping standalone case-insensitive `the` and `and` tokens when at least one letter or digit remains, echoing the final searched name; a name-only search that still misses emits spelling/shorter-fragment guidance. Program search forwards the location selectors before school pagination and echoes their normalized values. Invalid ZIP or radius, including a radius without ZIP, fails as `api_validation` before the upstream request. A valid CIP and nonblank program name together produce a notice and the effective query omits the ignored name.

`fetchWithTimeout` bounds the complete exchange, including the body, and composes caller cancellation; `withRetry` retains classified transient failures. HTTP 400/422 validation and 401/403 authentication fail once, while throttling, deadlines, and availability use distinct reasons and retry policy. HTTP 400 body parsing inspects all three provider JSON shapes (`{ error }`, `{ errors: {...} }`, `{ errors: [...] }`) to classify `zip_not_found`, rejected sort fields (`improper_parameter_format` or `unknown_column` matching the requested sort), and redacted provider `message` detail; credentials and credential-bearing URLs are stripped and raw `body`/`responseBody` stay server-side only. Each API consumer declares its own inline reason/recovery contracts; resource factories attach recovery and request correlation without changing successful sparse JSON. Published decimal rates render via `formatReportedRate` as `<pct>% | Reported value: <raw>` so text matches structured precision.

### Empty collections and caps

Catalog totals are counted before slicing at serving caps (fields 100, CIP 50), with a 1,000 requested-limit ceiling. CIP offset paging exposes every match. Program tools default to 20 rows and cap at 100 with a 1,000 requested-limit ceiling. Selectors and stable ordering precede slicing. Exact-final pages are untruncated. Empty collections succeed, while missing institutions remain lookup errors. Search keeps school `page`/`per_page`/`total` separate from program `offset`/`limit`/`shown`. Follow `next` to drain the current school page and advance even when local filters leave it empty. The default programs resource links subsequent pages through `scorecard://programs/{id}/page/{offset}/{limit}` in provider order. The URI accepts positive decimal integer limits, including those with leading zeros, and clamps any limit over 100 to 100.

### `scorecard_search_programs` vs. `scorecard_get_programs`

Two distinct tools with different primary questions. `get_programs` is school-centric: "what programs does MIT offer, and what do their graduates earn?" `search_programs` is program-centric: "which schools in Washington have computer science programs with median earnings over $80k?" They have different primary keys, different filter sets (school-side filters only on `search_programs`), and different output shapes. Both include school IDs in output for chaining.

### Metric availability as structured output

`readMetric` preserves finite numbers, including zero, classifies null/absence as `unavailable`, and recognizes only explicit `PS` / `PrivacySuppressed` markers as `privacy_suppressed`. Unknown strings or shapes are provider contract failures (`ServiceUnavailable`, `api_error`) with provider retry/report recovery. No runtime CSV fetching supplies a cause.

Program rows expose `earnings_availability`, debt availability (`median_debt_availability`, `median_debt_count_availability`, and for credentials 5–8 `median_debt_at_institution_availability`, `median_debt_at_institution_count_availability`), comparison cells expose `availability`, and earnings snapshots/trends expose per-metric availability maps. `suppressed` flags/counts require confirmed markers; `unavailable_count` covers legacy program earnings of unknown cause, while `completion_1yr_reported_count` and `completion_4yr_reported_count` lead program tool summaries and notices. Earnings aggregate suppression requires every school-specific current metric (excluding state/national ACS benchmarks) to be explicitly suppressed. Both wire surfaces carry these states. Missing earnings sort after available numbers and never pass numeric filters.

### Sortable vs. non-sortable fields

School search forwards `sort` to the API without a local fallback. When `query` is nonblank and `sort` is omitted or blank, search defaults to `latest.student.size:desc` (echoed in `query`) for stable paging; searches without `query` keep provider order and omit `sort`. Combining `query` with a caller-supplied `sort` orders rows only within provider name-match strength groups rather than globally and emits a notice with both true-ranking remedies (drop `query` and combine `sort` with `degree_level`, `ownership`, or `state`, or read every page and sort locally); the default sort on `query` does not fire that notice. The catalog records observed sort support (30 sortable, 88 unsortable across 118 entries), which can differ from the dictionary's INDEX column. Overall average net price and `latest.earnings.4_yrs_after_completion.median` support sorting; income-bracket prices, six-year earnings, the other eight new earnings fields, and pooled full-time retention are available for projection without sort support. Four-year retention covers first-time, full-time bachelor's or equivalent degree seekers. Less-than-four-year retention covers first-time, full-time degree or certificate seekers. Both measure return the next fall.

Program search sorts by school one-year completion earnings within the fetched school page and applies `min_earnings` locally. For `max_debt` with a credential selector, the service adds the corresponding debt series to the upstream filters and checks returned rows against that same series. Without a credential selector, it checks the threshold per row before ordering and paging, using the row's credential to choose the series. Unknown or suppressed debt cannot satisfy the inclusive threshold. School totals reflect only the upstream filters. Program totals and row offsets describe the current school page.

### Program populations

Program `median_debt` uses `debt.staff_grad_plus.all.all_inst.median` (with borrower count `all_inst.count`) for same-level borrowing across institutions, carrying `median_debt_availability`, `median_debt_count`, and `median_debt_count_availability`. Credentials 5–8 also expose `median_debt_at_institution` from `debt.staff_grad_plus.all.eval_inst.median` (with borrower count `eval_inst.count`), carrying `median_debt_at_institution_availability`, `median_debt_at_institution_count`, and `median_debt_at_institution_count_availability` with separate provenance for borrowing at the institution of completion. The graduate threshold uses the latter. Other credentials use the all-institutions series.

Legacy `earnings_1yr_median` and `earnings_count` retain the highest-credential series. School completion earnings at one and four years each use their own working-and-not-enrolled count and availability. The corresponding `completion_1yr_national` and `completion_4yr_national` fields come directly from the provider's national CIP × credential series. Each national median, 25th and 75th percentile, and count has independent availability. Read the dictionary provenance from `src/data/program-provenance.ts`. The one-year national 25th and 75th percentile cells omit a dollar year, represented as null. A missing value never borrows data from another series, horizon, or school row.

`metric_scope` distinguishes national earnings from school earnings and debt pooled at OPEID6 within CIP and credential, and from campus IPEDS awards. Both program tools and both `scorecard://programs` resource routes carry these populations, debt borrower counts and availability, and provenance. Legacy unreported scalars remain omitted in tools and null in resources. Every path preserves zero.

Program tool text leads with `completion_1yr_reported_count` / `completion_4yr_reported_count` and the two completion series, then presents legacy earnings separately. It carries the same scope, provenance, availability, and continuation as the structured result.

### School discovery and certification

`operating`, `hbcu`, `men_only`, and `women_only` forward true as 1 and false as 0. Omission leaves unknown records eligible. The API applies these flags and the inclusive price and completion bounds (`min_completion_rate` filters `latest.completion.rate_suppressed.overall`, whose underlying window depends on institution level: `four_year` vs. `lt_four_year_150percent`) before pagination. Locale groups use provider ranges 11–13 (city), 21–23 (suburb), 31–33 (town), and 41–43 (rural), with all 12 `school.locale` codes documented in the field catalog. Threshold and locale filters require reported values.

Default search rows, profiles, comparisons, value analysis, and the school resource expose operating certification as a boolean when reported. False indicates a lack of current certification. Actual closure requires separate verification. Custom projections preserve the raw provider value.

### CIP and field catalog as embedded static data

Both lookups use embedded government reference data: all 464 current NCES CIP 2020 four-digit groups (with 2,173 active six-digit specializations, 1,039 parsed NCES examples, verified `CIP_ALIASES`, and whole-query `MBA`/`CS`/`IT`/`AI`/`HR`/`PR` shorthands) and 118 curated field entries (30 sortable, 88 unsortable). CIP titles and two-digit families match the official CSV exactly. Query words of two characters or fewer match whole words only, while words of three characters or more also match word prefixes; matches resolved via a six-digit specialization or example attach optional `matched_code` and `matched_title` while returning the canonical four-digit group. Deleted and moved-from rows are excluded. Dotted/undotted code queries normalize equivalently. Offline tests fixture the official groups, families, and selected descendants.

The field catalog documents single-cohort `completion_rate_4yr_150nt` and `completion_rate_less_than_4yr_150nt` alongside pooled `rate_suppressed.*` (`overall`, `four_year`, `lt_four_year_150percent`) and website `consumer_rate` (undefined in dictionary), all 12 `school.locale` codes, the four discontinued series (`female_share`, `first_generation`, `age_entry` [integer], `percent_greater_than_25000`), current `women`, the nine added earnings fields (only `4_yrs_after_completion.median` sortable), and program debt borrower count paths (`all_inst.count`, `eval_inst.count`).

---

## Known Limitations

- Earnings may be unavailable for many reasons; null and absence do not identify a privacy cause
- Program earnings distinguish one-/four-year completion populations from legacy highest-credential one-year outcomes; 10-year figures are institution-level only
- Field-of-study data trails institution data by ~2 academic years
- 1,000 requests/hour rate limit — `scorecard_search_programs` across all states can exhaust budget; callers should scope searches
- Geographic filtering requires U.S. zip codes
- Unsupported school sort expressions return an API error
- No historical cost or admissions trends — the API has annual snapshots but trend queries would require multiple API calls; not in scope for v1

---

## API Reference

### Endpoint

```
GET https://api.data.gov/ed/collegescorecard/v1/schools
```

All external operations use this single endpoint. Program data is nested under school records (no separate field-of-study endpoint).

### Key Query Parameters

| Parameter | Type | Description |
|:----------|:-----|:------------|
| `api_key` | string | Required. From api.data.gov. |
| `id` | int or comma-list | Filter by unit ID(s). Comma-separated for batch. |
| `school.name` | string | Full-text word match (autocomplete field). Server normalizes `,`, `"`, `*`, `“`, `”`, Hawaiian okina, curly apostrophes, and joined `&`, and retries once without standalone `the`/`and` on zero matches. |
| `school.state` | string | Two-letter state code. |
| `school.ownership` | 1, 2, 3 | 1=public, 2=private nonprofit, 3=private for-profit. |
| `school.degrees_awarded.predominant` | 0–4 | 0=not classified, 1=certificate, 2=associate's, 3=bachelor's, 4=entirely graduate-degree granting. |
| `{field}__range` | `low..high` | Numeric range filter. Open-ended: `1000..` or `..500`. |
| `{field}__not` | value | Inverted match (exclude records matching value). |
| `fields` | comma-list | Field selection — strongly recommended; full records can be 50KB+. |
| `per_page` | 1–100 | Records per page (default 20). |
| `page` | int | Zero-indexed page number. |
| `sort` | `field:asc\|desc` | Sort on a field with API sort support. |
| `zip` | US zip | Geographic center for distance filter. |
| `distance` | `{n}mi` or `{n}km` | Radius around zip code center. |
| `all_programs_nested` | bool | Return all program objects, not just those matching a program filter. |
| `latest.*` | wildcard | Shorthand for most recent year's data for a given field path. |

### Field Naming Convention

```
{year}.{category}.{subcategory}.{metric}
latest.{category}.{subcategory}.{metric}   ← most recent cohort
```

Examples:
- `latest.cost.tuition.in_state` — most recent in-state tuition
- `latest.earnings.10_yrs_after_entry.median` — institution-level 10-year earnings
- `latest.programs.cip_4_digit.earnings.highest.1_yr.overall_median_earnings` — program-level 1-year earnings

### Nested Program Data

Programs are returned as an array under `{year}.programs.cip_4_digit`. Each array element has:

```json
{
  "code": "1107",
  "title": "Computer Science.",
  "credential": { "level": 3, "title": "Bachelor's Degree" },
  "earnings": { "highest": { "1_yr": { "overall_median_earnings": 85000, "working_not_enrolled": { "overall_count": 200 } } } },
  "debt": { "staff_grad_plus": { "all": { "all_inst": { "median": 22000 } } } },
  "counts": { "ipeds_awards1": 450, "ipeds_awards2": 460 }
}
```

When filtering with `latest.programs.cip_4_digit.code=1107`, only matching programs are returned. The tools accept dotted `11.07` and undotted `1107`. Per-school program fetches use only the school ID upstream and filter locally, preserving the distinction between a missing school and a school with no matching program.

### CIP Code Structure

4-digit codes group related programs (first 2 digits = 2-digit family):
- `11.07` — Computer Science
- `51.*` — Health Professions (51.38 = Nursing, 51.12 = Medicine)
- `52.*` — Business (52.02 = Business Administration)
- `14.*` — Engineering
- `13.*` — Education

### Response Shape

```json
{
  "metadata": { "total": 6322, "page": 0, "per_page": 20 },
  "results": [
    { "id": 166683, "school.name": "...", "latest.cost.tuition.in_state": 60156 }
  ]
}
```

Error responses appear in three JSON shapes: `{ "error": { "code": "...", "message": "..." } }`, `{ "errors": { "error": "...", "input": "...", "message": "..." } }`, and `{ "errors": [{ "error": "field_not_found", "input": "...", "message": "..." }] }`. `ScorecardService` parses all three on HTTP 400 to classify `zip_not_found`, rejected sort fields, and redacted provider detail while keeping raw bodies server-side.

Provider HTTP 409 uses `api_conflict` on tools and resources. Tools retain Conflict (-32002); resource contracts declare InvalidParams (-32602), because the installed SDK wire codec remaps top-level -32002 errors. The reason, provider status, recovery, and request ID remain available.

### Rate Limits

1,000 requests/hour per API key. Use field selection to stay within budget — a full record is large. `scorecard_lookup_cip` and `scorecard_list_fields` make zero API calls (static embedded data).
