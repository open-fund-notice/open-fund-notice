# Open Fund Notice 1.0

> Machine-readable data for fund notices and reports, on the same principle as ZUGFeRD / Factur-X for invoices.
> Version 1.0 covers capital calls, distributions, netted notices, capital account statements and fund reports. Files written as 0.1 or 0.2 remain valid and are read the same way (section 7).

## 1. Purpose

Funds send their investors capital calls, distributions and capital account statements. Today these arrive as PDFs in very different layouts, from one-page notices to 150-page reports where the investor finds their own line by investor code. Every investor then types the same numbers into their own systems by hand.

Open Fund Notice (OFN) defines a small, fixed set of data that travels **with** the PDF:

- **The PDF stays.** People keep reading the document they know.
- **The data is embedded** in the PDF as a file, or sent the same way over an API.
- **The data is the same for every fund**, so software on the investor side can book it without reading the PDF.

OFN does not replace reporting templates such as those from ILPA. It describes the same content in a form machines can read.

## 2. Scope of version 1.0

| `kind` | What it is | Required parts |
|---|---|---|
| `capital_call` | Investor pays into the fund | `commitment`, `cashflow` with `payment_instructions` |
| `distribution` | Fund pays to the investor | `commitment`, `cashflow` |
| `netted` | Call and distribution in one notice, only the net amount moves | `commitment`, `cashflow` |
| `capital_account_statement` | The investor's capital account for one period | `statement` |
| `fund_report` | Quarterly, semi-annual or annual report: fund figures, performance, fees and expenses, portfolio holdings; optionally this investor's capital account | `report` |

Not in 1.0: full financial statements, K-1 / tax statements, transfers of interests, side letters. Candidates for later versions.

## 3. Data model

The normative definition is the JSON Schema in [`schema/ofn-1.0.schema.json`](schema/ofn-1.0.schema.json). It also accepts files written as 0.1 or 0.2. Summary:

### 3.1 Header (all notices)

| Field | Required | Notes |
|---|---|---|
| `ofn_version` | yes | `"1.0"`. Readers also accept `"0.1"` (notices) and `"0.2"` (fund reports) from earlier files. |
| `notice_id` | yes | Unique per issuer. |
| `ilpa_template` | no | `"2.0"` if the notice follows the ILPA Capital Call & Distribution Template v2.0 (see 3.6). |
| `replaces_notice_id` | no | Set on a corrected notice; the investor side replaces the old one. |
| `kind` | yes | See section 2. |
| `issue_date` | yes | `YYYY-MM-DD` |
| `issuer` | yes | Who sends it: manager, GP, administrator or portal. `name` required, `lei` recommended. |
| `fund` | yes | `name` and `currency` required. `size` (total commitments), `vehicle` for feeder or parallel vehicles. `lei`/`isin` recommended. |
| `investor` | yes (not for a fund-level `fund_report`) | `investor_code` (the fund's own id for the investor) and `name`. **The investor code is the main matching key.** |

### 3.1.1 Currencies

**No amount without its currency.** In JSON every block that holds amounts states its `currency` (`commitment`, `cashflow`, `statement`); the lines inside a block share it. In XML every amount element carries a required `currency` attribute (ISO 4217), like `currencyID` in UBL and ZUGFeRD: `<NetAmount currency="EUR">20000.00</NetAmount>`. `fund.currency` is the fund's base currency and is never assumed for an amount. If the investor pays or receives in another currency, `fx` gives the rate and the converted amount.

### 3.2 Commitment (calls, distributions, netted)

Investor-level totals **after** this notice: `currency` and `commitment` (required), `called_to_date`, `uncalled`, `distributed_to_date`, `recallable`. Optional: `uncalled_before`, `recallable_distributed_to_date`, `ownership` and `lp_share_of_fund_unfunded` (both as fractions).

Fund-level totals after this notice are optional on `fund`: `size`, `called_to_date`, `distributed_to_date`, `recallable_distributed_to_date`.

As in the ILPA template, `uncalled` is gross of recallable distributions: `called_to_date` + `uncalled` = `commitment` + `recallable`.

These let the investor side check its own records: if the totals don't match, something was missed.

### 3.3 Cashflow (calls, distributions, netted)

| Field | Notes |
|---|---|
| `direction` | `investor_pays` or `fund_pays`. |
| `currency`, `net_amount` | The amount that actually moves. Always positive; `direction` says who pays. |
| `due_date` | Due date for calls, value date for distributions. |
| `call_number`, `distribution_number` | Running numbers, if the fund uses them. |
| `components` | Transaction lines, see 3.3.1. |
| `fx` | If the investor pays or receives in another currency. |
| `payment_instructions` | Required for calls: `account_holder` (exactly as the bank account is held, for the payee-name check), `iban` without spaces with a valid check digit (ISO 13616) and `bic`, or `account_number` and `routing_number` outside IBAN countries, plus the payment `reference`. The amount to pay is `net_amount` in the cashflow's `currency`. |
| `paid_to_account_masked`, `paid_to_bank_name` | For distributions: the investor account paid to, masked, and its bank. |
| `consents` | LPAC or investor consents or waivers sought or granted under the LPA for this notice. |
| `fund_total` | Optional: the whole call or distribution at fund level. |
| `methodology` | `granular` (itemised calls) or `gross_up` (`call.total_amount`), as in ILPA. |

#### 3.3.1 Transaction lines (ILPA-aligned)

Each line has:

| Field | Notes |
|---|---|
| `type` | One of the types below. The prefix says the side. |
| `amount` | Positive; a realised loss and tax withheld are negative. |
| `fund_scope` | `inside` or `outside` the fund (ILPA "Inside / Outside Fund"). `outside` when the GP only passes money between LPs or third parties, e.g. subsequent close interest. |
| `unfunded_impact` | Change to the LP's unfunded commitment (ILPA "Impact on Unfunded Commitment"): negative for a call inside commitment, `0.00` for a call outside commitment, positive for a recallable distribution. |
| `description` | Company or investment, expense covered, subscription facility repayment, recallable note. |
| `securities` | For in-specie distributions (`*_stock` types): `instrument`, `isin` or `ticker`, `quantity`, `cost`, `value`, `valuation_basis`, `settlement`, `restrictions`. |

The types follow the transaction types of the **ILPA Capital Call & Distribution Template v2.0 (2025)**, so a GP that already reports ILPA can fill them without new mapping. OFN uses its own short codes; the right column names the ILPA transaction type.

| OFN `type` | ILPA transaction type |
|---|---|
| `call.investments` | Capital Call: Investments |
| `call.management_fees` | Capital Call: Management Fees |
| `call.partnership_expenses` | Capital Call: Partnership Expenses |
| `call.placement_agent_fees` | Capital Call: Placement Agent Fees |
| `call.working_capital` | Capital Call: Working Capital |
| `call.subscription_facility_costs` | Capital Call: Fund-level Subscription Facility Fees/Interest |
| `call.deemed_gp_contribution` | Capital Call: Deemed GP Contribution from LPs |
| `call.subsequent_close_interest` | Capital Call: Subsequent Close Interest |
| `call.total_amount` | Capital Call: Total Amount (with `fund_scope` for inside/outside) |
| `call.other` | Capital Call: Other |
| `distribution.return_of_capital_cash` | Distribution: Return of Capital - Cash |
| `distribution.return_of_capital_stock` | Distribution: Return of Capital - Stock |
| `distribution.realised_gain_cash` | Distribution: Realized Gain / (Loss) - Cash |
| `distribution.realised_gain_stock` | Distribution: Realized Gain / (Loss) - Stock |
| `distribution.income` | Distribution: Income |
| `distribution.dividends` | Distribution: Dividends |
| `distribution.carry` | Distribution: Carry |
| `distribution.clawback` | Distribution: Clawback |
| `distribution.nav_facility` | Distribution: From NAV-Based Facility |
| `distribution.subsequent_close_interest` | Distribution: Subsequent Close Interest |
| `distribution.tax_withheld` | Distribution: Tax Withheld (negative) |
| `distribution.tax_refund` | Distribution: Refund of Tax Withheld |
| `distribution.other` | Distribution: Other |
| `negative_contribution.excess_capital` | Negative Contribution: Return of Excess Capital Called |
| `negative_contribution.excess_capital_investments` | Negative Contribution: Return of Excess Capital Called - Investments |
| `negative_contribution.excess_capital_fees` | Negative Contribution: Return of Excess Capital Called - Management Fees/Partnership Expenses |

As in ILPA, there is no separate "recallable distribution" type and no "inside / outside commitment" type: both follow from `unfunded_impact`, with a note in `description`. A GP that itemises calls uses the granular `call.*` types and `call.working_capital` for anything not yet allocated; a GP that can't itemise uses `call.total_amount`.

Rules:
- The `call.*` lines minus all other lines equal `net_amount`, with the sign given by `direction`.
- `uncalled_before` + the sum of `unfunded_impact` = `uncalled`.

ILPA type names are referenced for mapping only; the ILPA template and its workbook remain ILPA's. ILPA: [Capital Call & Distribution Template Guidance (2025)](https://ilpa.org/wp-content/uploads/2025/09/ILPA-Suggested-Guidance-2025-Final.pdf).

### 3.4 Statement (capital account statements)

One period of the investor's capital account in fund currency: `opening_balance`, the movements, `closing_balance` (investor NAV at `period_end`) and `valuation_status` (`final`, `preliminary`, `estimate`).

**Movements are signed by their effect on the balance**: contributions and gains are positive, distributions, fees, expenses and carried interest are negative. Then `opening_balance` + all movements = `closing_balance`.

Optional `metrics` at investor level, net of fees and carry: `tvpi`, `dpi`, `rvpi`, `irr` (as a fraction, `0.112` = 11.2 %).

### 3.5 Conventions

- Amounts are **decimal strings** (`"125000.00"`), never floating point numbers.
- Currencies ISO 4217, countries ISO 3166-1 alpha-2, dates ISO 8601 (`YYYY-MM-DD`).
- Free text is in the language given in `language`.
- Unknown fields are not allowed. Extensions go through the next version, so every reader can rely on the same fields.

### 3.6 Alignment with the ILPA template

A notice with `ilpa_template: "2.0"` carries everything the ILPA Capital Call & Distribution Template (v2.0, 2025) asks for. In addition it carries what ILPA leaves in the cover letter: due date, payment instructions and reference. Section by section:

| ILPA section | ILPA field | OFN field |
|---|---|---|
| 1. Fund-level information | Fund / vehicle name | `fund.name`, `fund.vehicle` |
| | Fund size | `fund.size` |
| | Currency | `fund.currency`, `cashflow.currency` |
| | Total amount called / distributed with this notice | `cashflow.fund_total` |
| 2. LP-level information | Investor name | `investor.name` (+ `investor.investor_code`) |
| | Commitment | `commitment.commitment` |
| | Ownership % | `commitment.ownership` |
| | LP % of total fund unfunded (optional) | `commitment.lp_share_of_fund_unfunded` |
| | Unfunded commitment reconciliation | `commitment.uncalled_before` + sum of `unfunded_impact` = `commitment.uncalled` |
| | Subtotals inside / outside fund | Computed: sum of `amount` per `fund_scope` |
| | LP total net amount called / (distributed) | `cashflow.net_amount` with `direction` |
| | Inception-to-date figures | `commitment.called_to_date`, `commitment.distributed_to_date`, `commitment.recallable` |
| 3. Transactions table | Transaction type | `component.type` (see 3.3.1) |
| | Description | `component.description` |
| | Inside / outside fund | `component.fund_scope` |
| | Total fund amount | `component.fund_amount` |
| | LP amount | `component.amount` |
| | Impact on unfunded commitment | `component.unfunded_impact` |
| | Granular or gross-up | `cashflow.methodology` |
| 4. Supplemental calculations | Management fee, waterfall / carry, clawback, reconciliation to prior notice | `supplemental.*` (free note plus label/amount rows) |
| Footnotes | Deviations, excluded outside-fund transactions | `supplemental.footnotes` |
| Not in ILPA (cover letter) | Due date, bank details, reference | `cashflow.due_date`, `cashflow.payment_instructions` |

Rules on top of 3.3.1:
- `fund_amount` covers inside-fund lines only. Their sum equals `fund_total` (ILPA: total fund amounts never include outside-fund transactions).
- Outside-fund lines are only included in the notice of the investor concerned.

An Excel template with the same layout, for funds that fill notices by hand, is in [`templates/`](templates/).

### 3.7 Alignment with the Invest Europe Investor Reporting Guidelines

The [Invest Europe Investor Reporting Guidelines](https://www.investeurope.eu/investor-reporting-guidelines/) (2024 revision, section "Capital Calls and Distributions") list what European funds should put in a notice. Unlike ILPA, they include the payment instructions. They define content, not a file format. Every item has a field:

**Capital call notice**

| Invest Europe item | OFN field |
|---|---|
| Due date | `cashflow.due_date` |
| Amount drawn down, investor and fund level | `cashflow.net_amount`, `cashflow.fund_total` |
| Investor's total commitment | `commitment.commitment` |
| Total commitment of the fund | `fund.size` |
| Percentage of commitment called to date | Computed: `commitment.called_to_date` / `commitment.commitment` |
| Cumulative capital called since inception | `commitment.called_to_date` (investor), `fund.called_to_date` (fund) |
| Remaining unfunded commitment | `commitment.uncalled` |
| Payment instructions | `cashflow.payment_instructions` |
| Reason for the call, with its components | `components` with `type` and `description` |
| LPAC or investor consents and waivers | `cashflow.consents` |

**Distribution notice**

| Invest Europe item | OFN field |
|---|---|
| Payment date | `cashflow.due_date` |
| Amount distributed, investor and fund level, recallable part disclosed | `cashflow.net_amount`, `cashflow.fund_total`; recallable lines have a positive `unfunded_impact` |
| Investor's total commitment / fund's total commitment | `commitment.commitment` / `fund.size` |
| Remaining unfunded commitment | `commitment.uncalled` |
| Cumulative distributions, investor and fund level, recallable and non-recallable | `commitment.distributed_to_date`, `commitment.recallable_distributed_to_date`, `fund.distributed_to_date`, `fund.recallable_distributed_to_date` |
| Bank account the distribution is paid to | `cashflow.paid_to_account_masked`, `cashflow.paid_to_bank_name` |
| Analysis: return of cost, capital gain, interest, dividend | `distribution.return_of_capital_*`, `distribution.realised_gain_*`, `distribution.income`, `distribution.dividends` |
| Amounts withheld for fees, carried interest and expenses | `call.management_fees`, `call.partnership_expenses` (netted notice) and `distribution.carry` lines |
| Withholding tax deducted | `distribution.tax_withheld` |
| In-specie: instrument, ticker, shares, cost, value and basis, settlement, restrictions | `component.securities` |

Also from the guidelines:
- A call and a distribution in one notice show the gross amounts, not only the net. OFN always does: the lines are gross, `net_amount` is what moves.
- The cover note on use of funds (company acquired, investment thesis, total financing) or on an exit (route, escrows, gross multiple and IRR) goes in `component.description` and `notes`. It stays free text, because GPs may restrict it for commercial reasons.

A notice that fills the fields above meets the Invest Europe list; with `ilpa_template: "2.0"` and the fields in 3.6 it meets both.

### 3.8 Fund report

A periodic report: what the fund is worth, how it performs and what it cost, for one period. The report PDF stays as it is (often 30 to 80 pages); the data covers the figures an investor books or monitors and the schedule of investments, not the narrative.

A `fund_report` can go out two ways:
- **Fund level, the same file for every investor:** no `investor`, only `report`. Each investor's own capital account then follows as a `capital_account_statement`.
- **Per investor:** `investor`, `report`, plus that investor's `statement` (3.4) and optionally `commitment` (3.2) in the same file. `statement.period_end` equals `report.period_end`.

**`report`**

| Field | Notes |
|---|---|
| `report_type` | `quarterly`, `semi_annual` or `annual`. |
| `period_start`, `period_end` | The period covered. Annual: the fiscal year. |
| `currency` | Reporting currency; every amount in the report is in it (in XML on each amount, as everywhere). |
| `audit_status` | `audited`, `reviewed` or `unaudited`. An annual report states it. |
| `valuation_status`, `valuation_basis` | As in 3.4; basis as text, e.g. "IPEV Valuation Guidelines (2022)". |
| `fund_figures` | Fund level at `period_end`: `size`, `called_to_date`, `distributed_to_date`, `recallable_distributed_to_date`, `unfunded`, `nav`, `carried_interest_accrued`, `nav_previous`, `investments_at_cost`, `investments_at_fair_value`. **`nav` is after accrued carried interest**; `carried_interest_accrued` is that accrual as a balance, so `nav` + `carried_interest_accrued` is the NAV before carry. |
| `performance` | Since inception, at `as_of`: `net` and `gross` returns, each with `irr`, `tvpi`, `dpi`, `rvpi`; the same `net_without_facility` and `gross_without_facility`; `methodology` as text. Rates as fractions (`0.112` = 11.2 %), multiples as is. Gross TVPI is the MOIC. |
| `fees_expenses` | The fees, expenses and carried interest schedule, one line per type (below). |
| `subscription_facility` | `facility_limit`, `outstanding` at `period_end`, `average_days_outstanding`. |
| `holdings` | The schedule of investments at `period_end`, one entry per portfolio company (below). |
| `documents` | Names of the full documents the data comes with (report PDF, audited financial statements). |

**Fee lines.** Each line has `type`, `amount` (fund level, this period) and optionally `inception_to_date`, `lp_amount` and `lp_inception_to_date` (this investor's share), `description`. Charges are positive; offsets, waivers and rebates are their own negative lines, so the net management fee is the sum of the `management_fees.*` lines. Carried interest is the change in the accrual (may be negative) or what was paid; the balance itself is `fund_figures.carried_interest_accrued`.

**Holdings.** One entry per portfolio company, as in the Invest Europe portfolio reporting. Realised and written-off companies stay in the list, so cost and proceeds since inception add up.

| Field | Notes |
|---|---|
| `name` | Required. Name the company is known by; `legal_name` optional. |
| `status` | Required: `unrealised`, `partially_realised`, `realised`, `written_off`. |
| `country`, `sector`, `stage`, `website` | ISO 3166-1 alpha-2; the others free text. |
| `first_investment_date` | Date of the first investment. |
| `ownership` | Fully diluted stake the fund holds, as a fraction. |
| `cost` | Invested since inception, follow-ons included, also the part since sold. |
| `realised_cost` | The part of `cost` sold or written off; `cost` − `realised_cost` is the cost still held. Splits realised from unrealised gain. |
| `fair_value` | At `period_end`; `0.00` once realised or written off. |
| `realised_proceeds` | Received since inception. |
| `exit_date`, `exit_type` | For a company sold, partly sold or written off: date of the (latest) exit and `trade_sale`, `ipo`, `secondary`, `buyback`, `write_off` or `other`. |
| `valuation_method` | `last_round`, `safe_cap`, `convertible`, `cost`, `secondary`, `public_price`, `multiples`, `dcf`, `nav` (of an underlying fund) or `other`; details in `valuation_note`. |
| `profile` | What the company does, one or two sentences. |
| `period_note` | What happened in the period: rounds, exits, write-downs. |

| OFN `type` | Meaning |
|---|---|
| `management_fees.gross` | Management fee charged, before offsets and waivers |
| `management_fees.offsets` | Fee offsets, e.g. portfolio company fees credited against the fee (negative) |
| `management_fees.waivers` | Fees waived, e.g. in exchange for a GP commitment (negative) |
| `management_fees.rebates` | Fees rebated to investors (negative) |
| `partnership_expenses.accounting_audit_admin` | Accounting, audit, fund administration |
| `partnership_expenses.legal` | Legal |
| `partnership_expenses.organisation` | Organisational / formation costs |
| `partnership_expenses.subscription_facility` | Interest and fees of the subscription facility |
| `partnership_expenses.broken_deal` | Costs of investments not completed |
| `partnership_expenses.insurance` | Insurance |
| `partnership_expenses.travel` | Travel |
| `partnership_expenses.regulatory_tax` | Regulatory, tax compliance, filings |
| `partnership_expenses.other` | Anything else, named in `description` |
| `carried_interest.accrued_change` | Change in accrued carried interest in the period |
| `carried_interest.paid` | Carried interest paid out to the GP |
| `portfolio_company_fees.transaction` | Transaction fees paid by portfolio companies to the GP or its affiliates |
| `portfolio_company_fees.monitoring` | Monitoring / advisory fees, same |
| `portfolio_company_fees.directors` | Director fees, same |
| `portfolio_company_fees.other` | Other fees from portfolio companies, same |

Rules:
- `period_start` is not after `period_end`; a `statement` in the same file ends on `report.period_end` and is in `report.currency`.
- One line per `type`. Offsets, waivers and rebates are not positive; other charges (except carry) are not negative.
- `lp_amount` is not more than `amount`; `inception_to_date` is not less than `amount`.
- `fund_figures.size` equals `fund.size` if both are given. `called_to_date` + `unfunded` = `size` + `recallable_distributed_to_date` (as for the investor in 3.2); a report that keeps recallable amounts out of `unfunded` gets a warning, not an error.
- `tvpi` = `dpi` + `rvpi` within 0.01 (a warning, because of rounding).
- `carried_interest_accrued` is not negative.
- Holdings: one entry per `name`; amounts not negative; `ownership` between 0 and 1; a realised or written-off company has `fair_value` 0; `realised_cost` is not more than `cost`; `exit_type` `write_off` goes with status `written_off` and only with it. Warnings: a company no longer held has no `exit_date`, or has not realised all its cost. The cost still held (`cost` − `realised_cost`) and the `fair_value` of the companies still held (`unrealised`, `partially_realised`) add up to `investments_at_cost` and `investments_at_fair_value` (a warning, since some funds hold other assets there).

**Alignment.** The fields follow the two ILPA templates in use since Q1 2026, and the Invest Europe guidelines:

| Source | Section | OFN |
|---|---|---|
| ILPA Reporting Template (2025) | Capital account: opening, contributions, distributions, fees, expenses, gains, carry, closing | `statement` (3.4) |
| | Management fees: gross, offsets, waivers, rebates | `management_fees.*` lines |
| | Partnership expenses by category | `partnership_expenses.*` lines |
| | Carried interest: accrued and paid | `carried_interest.*` lines, balance in `fund_figures.carried_interest_accrued` |
| | Fees and reimbursements paid by portfolio companies to the GP and related parties | `portfolio_company_fees.*` lines |
| | Period, inception-to-date, LP share and total fund | `amount`, `inception_to_date`, `lp_amount`, `lp_inception_to_date` |
| ILPA Performance Template (2025) | Gross and net IRR and multiples since inception | `performance.gross`, `performance.net` |
| | With and without the subscription facility | `performance.net_without_facility`, `gross_without_facility`, `subscription_facility` |
| Invest Europe Investor Reporting Guidelines | Fund overview: commitments, called, distributed, unfunded, NAV | `fund_figures` |
| | Performance: IRR, TVPI, DPI, RVPI | `performance` |
| | Fees, expenses and carried interest | `fees_expenses` |
| | Valuation policy and status | `valuation_basis`, `valuation_status` |
| | Portfolio: company, country, sector, stage, date of first investment, stake, cost, fair value, proceeds, valuation method, exits | `holdings` |

The categories are OFN's own, grouped like the ILPA Reporting Template. A line-by-line mapping to the ILPA workbook, with a mapping column as in 3.3.1, can follow in a 1.x version. ILPA's templates and workbooks remain ILPA's.

An Excel sheet for reports is in [`templates/`](templates/), next to the notice sheet.

## 4. Two serialisations, one model

- **JSON**: exactly the schema. Used for the API.
- **XML**: the same model with element names in PascalCase, namespace `urn:ofn:notice:1`. Used inside the PDF. See [`examples/capital-call.xml`](examples/capital-call.xml) and [`examples/quarterly-report.xml`](examples/quarterly-report.xml). The namespace names the major version and stays the same for all 1.x; the exact version is the `ofnVersion` attribute. Readers also accept the namespace `urn:ofn:notice:0.1` of files written as 0.1 or 0.2. A fund report uses the same root element and file name (`ofn-notice.xml`) as a notice.

An XSD for the XML form follows once the field list is agreed.

## 5. Delivery

OFN does not prescribe a channel. The data sits in the PDF or in the API response, so it works on whatever channel the fund already uses. **Funds that do not send PDFs by e-mail keep their portal.** In order of how much control the fund keeps:

| Route | What the fund does | Control |
|---|---|---|
| **Portal download** | Nothing new; the PDF in the portal has the data embedded. The investor downloads it as today. | Unchanged |
| **Portal API, pulled by the investor** | The portal issues a read-only, revocable token per investor. The investor's software fetches new notices itself. | High: per investor, revocable, logged |
| **Notification + pull** | The portal sends its usual "new document available" mail without attachment; the investor's software then fetches via the API. | High |
| **Push to the investor** | Fund or portal sends the notice to an endpoint the investor names. | High |
| **E-mail attachment** | Only if the fund already sends notices this way. | As today |

### 5.1 Embedded in the PDF

Following the ZUGFeRD / Factur-X principle:

1. The notice is a **PDF/A-3** file.
2. The data is attached as an embedded file named **`ofn-notice.xml`** (or `ofn-notice.json`), with `AFRelationship` = `Alternative`, because the data represents the same content as the visible page.
3. The XMP metadata names the OFN version, so software can see it without opening the attachment. Namespace `urn:ofn:pdfa:notice#` (prefix `ofn`), properties `DocumentFileName`, `DocumentType` (the `kind`) and `Version`, declared in the PDF/A extension schema like Factur-X's `fx:` properties.

The PDF then goes out the way it does today, as a portal download or by e-mail. Nothing changes for the person reading it. (A printed letter loses the data, so it doesn't count as delivery.)

### 5.2 API (optional)

For funds and portals that prefer direct delivery, the same JSON is sent:

- **Push**: the fund or portal sends `POST` with the notice JSON to an endpoint the investor gives them, authenticated with a token or mTLS. The PDF goes along as a link or as a separate file.
- **Pull**: the investor's software fetches new notices from the portal with `GET …/notices?since=<timestamp>`.

1.0 fixes the payload, not the transport: paths, authentication and acknowledgement are up to the portal. A common API profile may follow in a 1.x version.

## 6. Authenticity

Capital calls contain bank details. Fake calls with changed bank details are a known fraud pattern. OFN treats a notice like an incoming invoice:

1. **Known bank account (required on the investor side).** Software compares `payment_instructions` with the fund's confirmed account. A new or changed account stops the payment until it is confirmed through a known channel. Payments are always released by a person.
2. **Known sender.** Notices are accepted from the fund's portal or API, or by e-mail only from verified sender addresses of the fund.
3. **Exact account holder.** `account_holder` is the exact legal name, so the bank's payee-name check for SEPA transfers matches.
4. **Optional signature.** An issuer may sign the PDF/A-3 (PAdES). Not required in 1.0.

Over the API, authenticity comes from the authenticated connection.

## 7. Versioning

- `ofn_version` in every notice. Minor versions (1.1, 1.2, …) add optional fields only; investor software reading 1.x must accept later 1.y notices and ignore fields it doesn't know.
- Note: section 3.5 forbids unknown fields **within one version**; the rule above applies across versions.
- Breaking changes only with a new major version, which also gets a new XML namespace.
- Earlier files: 1.0 contains everything in 0.1 and 0.2 unchanged. A reader of 1.0 reads files written as 0.1 (notices) and 0.2 (fund reports) with the same rules.

## 8. Candidates for later versions

Not in 1.0; proposals are welcome as issues on GitHub.

1. **Holdings detail:** per-instrument detail (share classes, loans) and per-period movements (new investments, exits) next to the flat list per company in 3.8.
2. **Tax data:** the German "Steuerliche Ergebnismitteilung" and K-1 as their own `kind`.
3. **API profile:** common paths, authentication and acknowledgement for push and pull (5.2).
4. **Identifiers:** `fund.lei` as required for regulated funds.
5. **ILPA mapping:** a line-by-line mapping of the fund report categories to the ILPA Reporting Template workbook (3.8).
6. **Governance:** Zahlenwerk maintains the standard for now; once several fund managers and readers use it, it moves to a neutral body.

## 9. License

Specification and schema under **CC BY 4.0**, reference code under **Apache 2.0**. Anyone may implement OFN, with or without Zahlenwerk.

## Appendix A. Identifiers and openfunds (informative)

[openfunds](https://openfunds.org/) is a field dictionary for fund master data, maintained by the openfunds association. It describes the fund itself (identifiers, fees, terms, classifications), mostly for UCITS and open-ended AIFs. OFN describes what one investor pays or receives. The two do not overlap: openfunds has no per-investor or per-transaction fields such as investor code, called or uncalled amounts, capital account or payment instructions.

Where an OFN field holds the same fact as an openfunds field, it takes the same value in the same code list, so a reader can join OFN notices to openfunds master data without a mapping:

| OFN field | openfunds ID | openfunds field name | Note |
|---|---|---|---|
| `fund.lei` | OFST010030 | LEI Of Fund | ISO 17442. |
| `fund.isin` | OFST020000 | ISIN | openfunds holds the ISIN per share class; OFN has one ISIN per fund or vehicle. Closed-end PE/VC funds often have none. |
| `fund.domicile` | OFST010010 | Fund Domicile Alpha-2 | ISO 3166-1 alpha-2 in both. |
| `fund.legal_name` | OFST010020 | Legal Fund Name Including Umbrella | `fund.name` is the name the fund is known by and has no openfunds equivalent. |
| `fund.currency` | OFST010410 | Fund Currency | Base currency, ISO 4217 in both. |
| `issuer.lei` (`issuer.role` = `manager`) | OFST001030 | LEI Of ManCo | Only when the issuer is the management company. A general partner, administrator or portal has no direct openfunds equivalent. |

openfunds also has static fund-level fields for private-markets funds that OFN does not carry, because they describe the fund rather than a notice: OFST010264 Has Capital Commitment, OFST010265 Has Capital Calls, OFST010266 Capital Calls Frequency, OFST010290 Primary Investment Strategy of Private Markets Fund, OFST010295 Sub-Investment Strategy of Private Markets Fund, OFST160042 Is ELTIF. If a later OFN version adds a fund strategy, it should use the code list of OFST010290 / OFST010295 rather than define its own.

This appendix adds no fields: every OFN field above already exists in the schema, and OFN does not allow unknown fields (3.5). The mapping is checked against openfunds field version 2.14.0 (24 September 2026).

openfunds field IDs and names are published by the openfunds association under [CC BY-ND 4.0](https://openfunds.org/about/licence/), source www.openfunds.org. OFN only refers to them and does not copy or change their definitions; the full definitions are in the [openfunds field list](https://openfunds.org/fieldmenu/fields/).
