"""Build templates/ofn-notice-template.xlsx: an ILPA-aligned notice workbook (own layout, not ILPA's file)."""
import sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment

OUT = sys.argv[1]
F = "Arial"
INK = "111111"
font = lambda **k: Font(name=F, size=k.pop("size", 10), color=k.pop("color", INK), **k)
INPUT_FONT = font(color="0000FF")
INPUT_FILL = PatternFill("solid", fgColor="FFF6CC")
HEAD_FILL = PatternFill("solid", fgColor="ECEBE6")
SEC_FILL = PatternFill("solid", fgColor="111111")
thin = Side(style="thin", color="D9D9D6")
BOX = Border(top=thin, bottom=thin, left=thin, right=thin)
AMT = '#,##0.00;(#,##0.00);"-"'
PCT = '0.0000%'
DATE = 'yyyy-mm-dd'

TYPES = [
    ("Capital Call: Investments", "call.investments", "call"),
    ("Capital Call: Management Fees", "call.management_fees", "call"),
    ("Capital Call: Partnership Expenses", "call.partnership_expenses", "call"),
    ("Capital Call: Placement Agent Fees", "call.placement_agent_fees", "call"),
    ("Capital Call: Working Capital", "call.working_capital", "call"),
    ("Capital Call: Fund-level Subscription Facility Fees/Interest", "call.subscription_facility_costs", "call"),
    ("Capital Call: Deemed GP Contribution from LPs", "call.deemed_gp_contribution", "call"),
    ("Capital Call: Subsequent Close Interest", "call.subsequent_close_interest", "call"),
    ("Capital Call: Total Amount", "call.total_amount", "call"),
    ("Capital Call: Other", "call.other", "call"),
    ("Distribution: Return of Capital - Cash", "distribution.return_of_capital_cash", "distribution"),
    ("Distribution: Return of Capital - Stock", "distribution.return_of_capital_stock", "distribution"),
    ("Distribution: Realized Gain / (Loss) - Cash", "distribution.realised_gain_cash", "distribution"),
    ("Distribution: Realized Gain / (Loss) - Stock", "distribution.realised_gain_stock", "distribution"),
    ("Distribution: Income", "distribution.income", "distribution"),
    ("Distribution: Dividends", "distribution.dividends", "distribution"),
    ("Distribution: Carry", "distribution.carry", "distribution"),
    ("Distribution: Clawback", "distribution.clawback", "distribution"),
    ("Distribution: From NAV-Based Facility", "distribution.nav_facility", "distribution"),
    ("Distribution: Subsequent Close Interest", "distribution.subsequent_close_interest", "distribution"),
    ("Distribution: Tax Withheld", "distribution.tax_withheld", "distribution"),
    ("Distribution: Refund of Tax Withheld", "distribution.tax_refund", "distribution"),
    ("Distribution: Other", "distribution.other", "distribution"),
    ("Negative Contribution: Return of Excess Capital Called", "negative_contribution.excess_capital", "negative_contribution"),
    ("Negative Contribution: Return of Excess Capital Called - Investments", "negative_contribution.excess_capital_investments", "negative_contribution"),
    ("Negative Contribution: Return of Excess Capital Called - Management Fees/Partnership Expenses", "negative_contribution.excess_capital_fees", "negative_contribution"),
]
NT = len(TYPES)
TRANGE = f"'Transaction types'!$A$2:$A${NT + 1}"

wb = Workbook()

# ---------------- Read me ----------------
rm = wb.active
rm.title = "Read me"
rm.column_dimensions["A"].width = 3
rm.column_dimensions["B"].width = 110
lines = [
    ("Open Fund Notice: notice template (ILPA-aligned), draft 0.1", font(size=14, bold=True)),
    ("", None),
    ("What this is", font(bold=True)),
    ("One sheet per capital call, distribution or netted notice, laid out in the four sections of the ILPA Capital Call & Distribution Template v2.0 (2025),", None),
    ("plus the payment details that ILPA leaves in the cover letter. Every field maps 1:1 to the Open Fund Notice data model (SPEC.md, section 3.6),", None),
    ("so a converter can turn a filled sheet into the data file embedded in the notice PDF.", None),
    ("", None),
    ("This is not the official ILPA template. It is an independent layout by Zahlenwerk. ILPA transaction type names are referenced only to map", None),
    ("between the two; the ILPA template and its workbook remain ILPA's (ilpa.org). Licence of this workbook: CC BY 4.0.", None),
    ("", None),
    ("How to fill it", font(bold=True)),
    ("1. Copy the sheet 'Notice' once per investor and notice.", None),
    ("2. Fill only the yellow cells with blue text. Black cells are formulas.", None),
    ("3. Pick transaction types from the drop-down (ILPA names). The OFN code fills in by itself.", None),
    ("4. Enter amounts as positive numbers, except realised losses and tax withheld (negative), as in ILPA.", None),
    ("5. Impact on unfunded: negative for a call inside commitment, 0 for a call outside commitment, positive for a recallable distribution.", None),
    ("6. The 'Checks' block at the bottom must show OK everywhere before the notice goes out.", None),
    ("", None),
    ("See the sheet 'Example' for a filled capital call (fictional data).", None),
    ("Fund reports (proposed 0.2): fill the sheet 'Report' once per report; 'Report example' shows a filled quarterly report.", None),
    ("", None),
    ("Legend", font(bold=True)),
]
r = 1
for text, f in lines:
    c = rm.cell(row=r, column=2, value=text)
    c.font = f or font()
    r += 1
c = rm.cell(row=r, column=2, value="Input cell: fill in")
c.font, c.fill = INPUT_FONT, INPUT_FILL
r += 1
rm.cell(row=r, column=2, value="Formula cell: do not edit").font = font()
rm.sheet_view.showGridLines = False

# ---------------- Transaction types ----------------
tt = wb.create_sheet("Transaction types")
for col, (h, w) in enumerate([("ILPA transaction type (v2.0)", 70), ("OFN type", 46), ("Side", 22)], 1):
    c = tt.cell(row=1, column=col, value=h)
    c.font, c.fill = font(bold=True), HEAD_FILL
    tt.column_dimensions[chr(64 + col)].width = w
for i, row in enumerate(TYPES, 2):
    for col, v in enumerate(row, 1):
        tt.cell(row=i, column=col, value=v).font = font()
tt.cell(row=NT + 3, column=1, value="Source: ILPA, CCD Transaction Type Mapping to Performance Template (Sept 2025), names referenced for mapping only.").font = font(size=8, color="6B6B6B")
tt.freeze_panes = "A2"


def build(ws, ex=None):
    ws.sheet_view.showGridLines = False
    for col, w in zip("ABCDEFGHIJ", [4, 46, 24, 42, 15, 19, 17, 19, 12, 15]):
        ws.column_dimensions[col].width = w
    v = (ex or {})
    row = [1]

    def title(text):
        r = row[0]
        ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=8)
        c = ws.cell(row=r, column=2, value=text)
        c.font, c.fill = font(bold=True, color="FFFFFF"), SEC_FILL
        row[0] += 1

    def field(label, key=None, fmt=None, formula=None, note=None, dv=None):
        r = row[0]
        ws.cell(row=r, column=2, value=label).font = font()
        c = ws.cell(row=r, column=3)
        if formula:
            c.value = formula
            c.font = font()
        else:
            c.value = v.get(key)
            c.font, c.fill = INPUT_FONT, INPUT_FILL
            if dv:
                dv.add(c)
        c.border = BOX
        if fmt:
            c.number_format = fmt
        if note:
            ws.cell(row=r, column=4, value=note).font = font(size=8, color="6B6B6B")
        row[0] += 1
        return f"$C${r}"

    dv_kind = DataValidation(type="list", formula1='"capital_call,distribution,netted"', allow_blank=True)
    dv_meth = DataValidation(type="list", formula1='"granular,gross_up"', allow_blank=True)
    dv_scope = DataValidation(type="list", formula1='"Inside,Outside"', allow_blank=True)
    dv_type = DataValidation(type="list", formula1=f"={TRANGE}", allow_blank=True)
    for d in (dv_kind, dv_meth, dv_scope, dv_type):
        ws.add_data_validation(d)

    c = ws.cell(row=1, column=2, value="Open Fund Notice · ILPA-aligned notice" + (" · EXAMPLE (fictional)" if ex else ""))
    c.font = font(size=14, bold=True)
    row[0] = 3

    title("Notice")
    field("Notice ID", "notice_id", note="Unique per notice and investor")
    kind = field("Kind", "kind", dv=dv_kind)
    field("Issue date", "issue_date", DATE)
    field("Due date (call) / value date (distribution)", "due_date", DATE)
    field("Call or distribution number", "number")
    field("Methodology", "methodology", dv=dv_meth, note="granular = itemised calls; gross_up = Capital Call: Total Amount")
    field("ILPA template version", formula='="2.0"')
    cur = field("Currency of this notice (ISO 4217)", "currency", note="All amounts on this sheet are in this currency")
    row[0] += 1

    title("1 · Fund-level information")
    field("Fund name", "fund_name")
    field("Vehicle (feeder / parallel), if any", "vehicle")
    field("Fund currency", "fund_currency")
    size = field("Fund size (total commitments)", "fund_size", AMT)
    fund_total_row = row[0]
    row[0] += 1  # filled after the table exists
    row[0] += 1

    title("2 · LP-level information")
    field("Investor name", "investor_name")
    field("Investor code", "investor_code", note="The fund's own ID for the investor; main matching key")
    commit = field("Commitment", "commitment", AMT)
    field("Ownership %", "ownership", PCT, note="LP share of the fund")
    field("LP % of total fund unfunded (optional)", "lp_unfunded_share", PCT)
    sub_in_row = row[0]
    row[0] += 3  # inside / outside / net, filled later
    row[0] += 1
    ws.cell(row=row[0], column=2, value="Unfunded commitment reconciliation").font = font(bold=True)
    row[0] += 1
    unf_before = field("Unfunded commitment before this notice", "unfunded_before", AMT)
    impact_row = row[0]
    row[0] += 2  # impact + after, filled later
    called = field("Called to date (after this notice)", "called_to_date", AMT)
    field("Distributed to date (after this notice)", "distributed_to_date", AMT)
    recall = field("Recallable distributions included in unfunded", "recallable", AMT)
    row[0] += 1

    title("3 · Transactions")
    hdr = row[0]
    heads = ["#", "Transaction type (ILPA)", "OFN type", "Description", "Inside / Outside fund",
             "Total fund amount", "LP amount", "Impact on unfunded", "Side", "Signed LP amount"]
    for col, h in enumerate(heads, 1):
        c = ws.cell(row=hdr, column=col, value=h)
        c.font, c.fill, c.border = font(bold=True), HEAD_FILL, BOX
        c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.row_dimensions[hdr].height = 28
    first = hdr + 1
    lines_ex = v.get("lines", [])
    N = 15
    for i in range(N):
        r = first + i
        ws.cell(row=r, column=1, value=i + 1).font = font(size=8, color="6B6B6B")
        data = lines_ex[i] if i < len(lines_ex) else {}
        for col, key, fmt, dv in ((2, "type", None, dv_type), (4, "desc", None, None), (5, "scope", None, dv_scope),
                                  (6, "fund", AMT, None), (7, "lp", AMT, None), (8, "impact", AMT, None)):
            c = ws.cell(row=r, column=col, value=data.get(key))
            c.font, c.fill, c.border = INPUT_FONT, INPUT_FILL, BOX
            if fmt:
                c.number_format = fmt
            if dv:
                dv.add(c)
        c = ws.cell(row=r, column=3, value=f'=IF(B{r}="","",INDEX(\'Transaction types\'!$B$2:$B${NT+1},MATCH(B{r},{TRANGE},0)))')
        c.font, c.border = font(size=9), BOX
        c = ws.cell(row=r, column=9, value=f'=IF(B{r}="","",INDEX(\'Transaction types\'!$C$2:$C${NT+1},MATCH(B{r},{TRANGE},0)))')
        c.font, c.border = font(size=9), BOX
        c = ws.cell(row=r, column=10, value=f'=IF(B{r}="","",IF(I{r}="call",G{r},-G{r}))')
        c.font, c.border, c.number_format = font(), BOX, AMT
    last = first + N - 1
    tot = last + 1
    ws.cell(row=tot, column=2, value="Total").font = font(bold=True)
    for col in (6, 7, 8, 10):
        L = chr(64 + col)
        c = ws.cell(row=tot, column=col, value=f"=SUM({L}{first}:{L}{last})")
        c.font, c.number_format, c.border = font(bold=True), AMT, BOX
    row[0] = tot + 2

    # back-fill formulas that need the table
    def put(r, label, formula, fmt=AMT, note=None):
        ws.cell(row=r, column=2, value=label).font = font()
        c = ws.cell(row=r, column=3, value=formula)
        c.font, c.border, c.number_format = font(), BOX, fmt
        if note:
            ws.cell(row=r, column=4, value=note).font = font(size=8, color="6B6B6B")

    put(fund_total_row, "Total fund amount with this notice (inside fund)",
        f'=SUMIFS(F{first}:F{last},E{first}:E{last},"Inside")', note="ILPA: total fund amounts exclude outside-fund transactions")
    put(sub_in_row, "Subtotal inside fund (LP)", f'=SUMIFS(J{first}:J{last},E{first}:E{last},"Inside")', note="Calls positive, distributions negative")
    put(sub_in_row + 1, "Subtotal outside fund (LP)", f'=SUMIFS(J{first}:J{last},E{first}:E{last},"Outside")')
    put(sub_in_row + 2, "LP total net amount called / (distributed)", f"=J{tot}", note="Positive: investor pays. Negative: fund pays")
    put(impact_row, "Impact of this notice", f"=H{tot}")
    put(impact_row + 1, "Unfunded commitment after this notice", f"={unf_before}+C{impact_row}")
    unf_after = f"$C${impact_row + 1}"

    title("Payment instructions (not part of the ILPA template; from the cover letter)")
    field("Account holder (exactly as held by the bank)", "holder")
    iban = field("IBAN (no spaces)", "iban")
    field("BIC", "bic")
    field("Account and routing number (non-IBAN countries)", "acct")
    field("Payment reference", "reference")
    row[0] += 1

    title("4 · Supplemental calculations (optional, free form)")
    field("Management fee calculation", "mgmt_note")
    field("Waterfall / carry calculation", "waterfall")
    field("Clawback", "clawback")
    field("Reconciliation to prior notice", "prior")
    field("Footnotes (deviations, excluded outside-fund transactions)", "footnotes")
    row[0] += 1

    title("Checks")
    def check(label, formula):
        r = row[0]
        ws.cell(row=r, column=2, value=label).font = font()
        c = ws.cell(row=r, column=3, value=formula)
        c.font, c.border = font(bold=True), BOX
        row[0] += 1
    check("Fund amounts add up to the fund total", f'=IF(ABS(SUMIFS(F{first}:F{last},E{first}:E{last},"Inside")-$C${fund_total_row})<0.005,"OK","Check")')
    check("Called + unfunded = commitment + recallable", f'=IF({called}="","n/a",IF(ABS({called}+{unf_after}-{commit}-N({recall}))<0.005,"OK","Check"))')
    check("Kind matches the net amount", f'=IF({kind}="","n/a",IF(OR(AND({kind}="capital_call",J{tot}>0),AND({kind}="distribution",J{tot}<0),{kind}="netted"),"OK","Check"))')
    check("Every line has a type and inside/outside", f'=IF(SUMPRODUCT((G{first}:G{last}<>"")*((B{first}:B{last}="")+(E{first}:E{last}="")))=0,"OK","Check")')
    check("IBAN given for a capital call", f'=IF({kind}<>"capital_call","n/a",IF(LEN({iban})>=15,"OK","Check"))')
    check("Ownership not above 100%", f'=IF(OR({size}="",{size}=0),"n/a",IF({commit}/{size}<=1,"OK","Check"))')
    ws.freeze_panes = "A3"
    ws.sheet_view.zoomScale = 110



FEE_TYPES = [
    ("Management fees: gross", "management_fees.gross"),
    ("Management fees: offsets (negative)", "management_fees.offsets"),
    ("Management fees: waivers (negative)", "management_fees.waivers"),
    ("Management fees: rebates (negative)", "management_fees.rebates"),
    ("Partnership expenses: accounting, audit, administration", "partnership_expenses.accounting_audit_admin"),
    ("Partnership expenses: legal", "partnership_expenses.legal"),
    ("Partnership expenses: organisation", "partnership_expenses.organisation"),
    ("Partnership expenses: subscription facility", "partnership_expenses.subscription_facility"),
    ("Partnership expenses: broken deal", "partnership_expenses.broken_deal"),
    ("Partnership expenses: insurance", "partnership_expenses.insurance"),
    ("Partnership expenses: travel", "partnership_expenses.travel"),
    ("Partnership expenses: regulatory and tax", "partnership_expenses.regulatory_tax"),
    ("Partnership expenses: other", "partnership_expenses.other"),
    ("Carried interest: change in accrual", "carried_interest.accrued_change"),
    ("Carried interest: paid", "carried_interest.paid"),
    ("Portfolio company fees: transaction", "portfolio_company_fees.transaction"),
    ("Portfolio company fees: monitoring", "portfolio_company_fees.monitoring"),
    ("Portfolio company fees: directors", "portfolio_company_fees.directors"),
    ("Portfolio company fees: other", "portfolio_company_fees.other"),
]


def build_report(ws, ex=None):
    """Fund report (OFN 0.2, proposed): label in B, value in C; the fee table has fixed rows."""
    ws.sheet_view.showGridLines = False
    for col, w in zip("ABCDEFGHIJKLMNOPQR", [4, 50, 20, 20, 20, 20, 46, 40, 16, 16, 12, 22, 14, 16, 16, 28, 40, 40]):
        ws.column_dimensions[col].width = w
    v = ex or {}
    row = [1]

    def title(text):
        r = row[0]
        ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=7)
        c = ws.cell(row=r, column=2, value=text)
        c.font, c.fill = font(bold=True, color="FFFFFF"), SEC_FILL
        row[0] += 1

    def field(label, key=None, fmt=None, note=None, dv=None, formula=None):
        r = row[0]
        ws.cell(row=r, column=2, value=label).font = font()
        c = ws.cell(row=r, column=3)
        if formula:
            c.value, c.font = formula, font()
        else:
            c.value = v.get(key)
            c.font, c.fill = INPUT_FONT, INPUT_FILL
            if dv:
                dv.add(c)
        c.border = BOX
        if fmt:
            c.number_format = fmt
        if note:
            ws.cell(row=r, column=4, value=note).font = font(size=8, color="6B6B6B")
        row[0] += 1
        return f"$C${r}"

    def gap():
        row[0] += 1

    def dv_list(items):
        d = DataValidation(type="list", formula1='"' + ",".join(items) + '"', allow_blank=True)
        ws.add_data_validation(d)
        return d

    c = ws.cell(row=row[0], column=2, value="Open Fund Notice: fund report (quarterly, semi-annual, annual), proposed 0.2")
    c.font = font(size=14, bold=True)
    row[0] += 2

    title("1. Report")
    field("Report ID", "report_id", note="Unique per sender, e.g. NLV2-QR-2026Q3")
    field("Report type", "report_type", dv=dv_list(["quarterly", "semi_annual", "annual"]))
    field("Issue date", "issue_date", DATE)
    p_start = field("Period start", "period_start", DATE)
    p_end = field("Period end", "period_end", DATE)
    field("Reporting currency", "currency", note="ISO 4217, e.g. EUR")
    field("Audit status", "audit_status", dv=dv_list(["audited", "reviewed", "unaudited"]))
    field("Valuation status", "valuation_status", dv=dv_list(["final", "preliminary", "estimate"]))
    field("Valuation basis", "valuation_basis", note="e.g. IPEV Valuation Guidelines (2022)")
    field("Sender (issuer) name", "issuer_name")
    field("Sender role", "issuer_role", dv=dv_list(["manager", "gp", "administrator", "portal"]))
    field("Language", "language", note="de, en, ...")
    gap()

    title("2. Fund")
    field("Fund name", "fund_name")
    size = field("Fund size (total commitments)", "size", AMT)
    called = field("Called to date", "called_to_date", AMT)
    field("Distributed to date", "distributed_to_date", AMT)
    recall = field("Of which recallable", "recallable_distributed_to_date", AMT)
    unf = field("Unfunded", "unfunded", AMT, note="Commitments not yet called, gross of recallable distributions")
    field("NAV at period end", "nav", AMT, note="After accrued carried interest")
    field("Accrued carried interest (balance)", "carried_interest_accrued", AMT, note="Already deducted from NAV")
    field("NAV at previous period end", "nav_previous", AMT)
    field("Investments at cost", "investments_at_cost", AMT)
    fv_cell = field("Investments at fair value", "investments_at_fair_value", AMT)
    gap()

    title("3. Investor (leave empty for a fund-level report that goes to all investors)")
    field("Investor name", "investor_name")
    field("Investor code", "investor_code", note="The fund's own id for the investor")
    gap()

    title("4. Performance since inception (rates as %, multiples as x)")
    field("Performance as of", "as_of", DATE)
    perf = {}
    for grp, label in [("net", "Net"), ("gross", "Gross"), ("net_without_facility", "Net without subscription facility")]:
        for m, fmt in [("irr", "0.0%"), ("tvpi", '0.00"x"'), ("dpi", '0.00"x"'), ("rvpi", '0.00"x"')]:
            perf[(grp, m)] = field(f"{label} {m.upper()}", f"{grp}_{m}", fmt)
    field("Methodology", "methodology")
    gap()

    title("5. Fees, expenses and carried interest (fund level and this investor)")
    r = row[0]
    for col, h in enumerate(["Line", "Fund, this period", "Fund, since inception", "Investor, this period", "Investor, since inception", "Description", "OFN type"], 2):
        cc = ws.cell(row=r, column=col, value=h)
        cc.font, cc.fill = font(bold=True), HEAD_FILL
    row[0] += 1
    first = row[0]
    lines = v.get("fees", {})
    for label, code in FEE_TYPES:
        r = row[0]
        ws.cell(row=r, column=2, value=label).font = font()
        vals = lines.get(code, {})
        for col, k in zip(range(3, 8), ["amount", "itd", "lp", "lp_itd", "desc"]):
            cc = ws.cell(row=r, column=col, value=vals.get(k))
            cc.font, cc.fill, cc.border = INPUT_FONT, INPUT_FILL, BOX
            if col < 7:
                cc.number_format = AMT
        ws.cell(row=r, column=8, value=code).font = font(size=8, color="6B6B6B")
        row[0] += 1
    last = row[0] - 1
    r = row[0]
    ws.cell(row=r, column=2, value="Net management fee").font = font(bold=True)
    for col in "CDEF":
        cc = ws.cell(row=r, column=" BCDEF".index(col) + 1, value=f"=SUM({col}{first}:{col}{first + 3})")
        cc.font, cc.number_format = font(bold=True), AMT
    row[0] += 2

    title("6. Holdings (one row per portfolio company; keep realised and written-off ones)")
    r = row[0]
    for col, h in enumerate(["Company", "Status", "Ownership", "Cost (since inception)", "Realised cost", "Fair value", "Realised proceeds", "Exit date", "Exit type", "Country", "Sector", "Stage", "First investment", "Valuation method", "Valuation note", "Profile", "Note on the period"], 2):
        cc = ws.cell(row=r, column=col, value=h)
        cc.font, cc.fill = font(bold=True), HEAD_FILL
    row[0] += 1
    hfirst = row[0]
    status_dv = dv_list(["unrealised", "partially_realised", "realised", "written_off"])
    hold = v.get("holdings", [])
    keys = ["name", "status", "ownership", "cost", "realised_cost", "fair_value", "realised_proceeds", "exit_date", "exit_type", "country", "sector", "stage", "first_investment_date", "valuation_method", "valuation_note", "profile", "period_note"]
    fmts = [None, None, "0.0%", AMT, AMT, AMT, AMT, DATE, None, None, None, None, DATE, None, None, None, None]
    exit_dv = dv_list(["trade_sale", "ipo", "secondary", "buyback", "write_off", "other"])
    vm_dv = dv_list(["last_round", "safe_cap", "convertible", "cost", "secondary", "public_price", "multiples", "dcf", "nav", "other"])
    for i in range(20):
        r = row[0]
        hv = hold[i] if i < len(hold) else {}
        for col, (k, fmt) in enumerate(zip(keys, fmts), 2):
            cc = ws.cell(row=r, column=col, value=hv.get(k))
            cc.font, cc.fill, cc.border = INPUT_FONT, INPUT_FILL, BOX
            if fmt:
                cc.number_format = fmt
            if k == "status":
                status_dv.add(cc)
            if k == "exit_type":
                exit_dv.add(cc)
            if k == "valuation_method":
                vm_dv.add(cc)
        row[0] += 1
    hlast = row[0] - 1
    r = row[0]
    ws.cell(row=r, column=2, value="Held at period end (unrealised and partially realised)").font = font(bold=True)
    held = lambda col: f'SUMIFS({col}{hfirst}:{col}{hlast},C{hfirst}:C{hlast},"unrealised")+SUMIFS({col}{hfirst}:{col}{hlast},C{hfirst}:C{hlast},"partially_realised")'
    ws.cell(row=r, column=4, value="cost still held").font = font(size=8, color="6B6B6B")
    cc = ws.cell(row=r, column=5, value=f"={held('E')}-({held('F')})")
    cc.font, cc.number_format = font(bold=True), AMT
    cc = ws.cell(row=r, column=7, value=f"={held('G')}")
    cc.font, cc.number_format = font(bold=True), AMT
    held_row = r
    row[0] += 2

    title("7. Subscription facility")
    field("Facility limit", "facility_limit", AMT)
    field("Outstanding at period end", "outstanding", AMT)
    field("Average days outstanding", "average_days_outstanding", "0")
    gap()

    title("8. Documents and notes")
    field("Documents (separate with ;)", "documents")
    field("Notes", "notes")
    gap()

    title("Checks")
    def check(label, formula):
        rr = row[0]
        ws.cell(row=rr, column=2, value=label).font = font()
        ws.cell(row=rr, column=3, value=formula).font = font(bold=True)
        row[0] += 1
    check("Period start before period end", f'=IF(OR({p_start}="",{p_end}=""),"n/a",IF({p_start}<={p_end},"OK","Check"))')
    check("Called + unfunded = size + recallable (or = size)", f'=IF(OR({size}="",{called}="",{unf}=""),"n/a",IF(OR(ABS({called}+{unf}-{size}-N({recall}))<0.005,ABS({called}+{unf}-{size})<0.005),"OK","Check"))')
    t, d_, rv = perf[("net", "tvpi")], perf[("net", "dpi")], perf[("net", "rvpi")]
    check("Net TVPI = DPI + RVPI", f'=IF(OR({t}="",{d_}="",{rv}=""),"n/a",IF(ABS({t}-{d_}-{rv})<=0.01,"OK","Check"))')
    check("Offsets, waivers, rebates not positive", f'=IF(COUNTIF(C{first + 1}:F{first + 3},">0")=0,"OK","Check")')
    check("Held companies add up to investments at fair value", f'=IF(OR({fv_cell}="",G{held_row}=0),"n/a",IF(ABS(G{held_row}-{fv_cell})<0.005,"OK","Check"))')
    check("Realised or written off: no fair value left", f'=IF(SUMPRODUCT(((C{hfirst}:C{hlast}="realised")+(C{hfirst}:C{hlast}="written_off"))*(G{hfirst}:G{hlast}<>0))=0,"OK","Check")')
    check("Realised cost not above cost", f'=IF(SUMPRODUCT((F{hfirst}:F{hlast}<>"")*(F{hfirst}:F{hlast}>E{hfirst}:E{hlast}))=0,"OK","Check")')
    check("Investor share not above fund amount", f'=IF(SUMPRODUCT((E{first}:E{last}<>"")*(ABS(E{first}:E{last})>ABS(C{first}:C{last})))=0,"OK","Check")')
    ws.freeze_panes = "A3"
    ws.sheet_view.zoomScale = 110

build(wb.create_sheet("Notice", 1))
EX = {
    "notice_id": "NV3-DN14-MBG", "kind": "capital_call", "issue_date": "2026-11-16", "due_date": "2026-11-30",
    "number": 14, "methodology": "granular", "currency": "EUR",
    "fund_name": "Nordlicht Ventures III GmbH & Co. KG", "fund_currency": "EUR", "fund_size": 180000000,
    "investor_name": "Muster Beteiligungs GmbH", "investor_code": "MBG", "commitment": 1000000,
    "ownership": 1000000 / 180000000,
    "unfunded_before": 387500, "called_to_date": 632500, "distributed_to_date": 84200, "recallable": 0,
    "lines": [
        {"type": "Capital Call: Investments", "desc": "Follow-on Alpha Robotics", "scope": "Inside", "fund": 2772000, "lp": 15400, "impact": -15400},
        {"type": "Capital Call: Management Fees", "desc": "Q1 and Q2 2027 incl. VAT", "scope": "Inside", "fund": 749700, "lp": 4165, "impact": -4165},
        {"type": "Capital Call: Partnership Expenses", "desc": "Audit and legal", "scope": "Inside", "fund": 78300, "lp": 435, "impact": -435},
    ],
    "holder": "Nordlicht Ventures III GmbH & Co. KG", "iban": "DE89370400440532013000", "bic": "COBADEFFXXX",
    "reference": "NV III DN14 MBG",
    "mgmt_note": "0.7% p.a. on commitment, half-yearly in advance: 3,500.00 plus 19% VAT 665.00",
    "footnotes": "No outside-fund transactions in this notice.",
}
from datetime import date
EX["issue_date"] = date(2026, 11, 16)
EX["due_date"] = date(2026, 11, 30)
build(wb.create_sheet("Example", 2), EX)
import json as _json, os as _os
from datetime import date as _date
_q = _json.load(open(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "examples", "quarterly-report.json")))
HOLDINGS = []
for _h in _q["report"]["holdings"]:
    _r = {}
    for _k, _v in _h.items():
        if _k in ("cost", "realised_cost", "fair_value", "realised_proceeds", "ownership"):
            _v = float(_v)
        elif _k in ("exit_date", "first_investment_date"):
            _v = _date.fromisoformat(_v)
        _r[_k] = _v
    HOLDINGS.append(_r)
REX = {
    "report_id": "NLV2-QR-2026Q3-LP0147", "report_type": "quarterly", "issue_date": date(2026, 11, 30),
    "period_start": date(2026, 7, 1), "period_end": date(2026, 9, 30), "currency": "EUR",
    "audit_status": "unaudited", "valuation_status": "final", "valuation_basis": "IPEV Valuation Guidelines (2022)",
    "issuer_name": "Nordlicht Fund Services S.à r.l.", "issuer_role": "administrator", "language": "en",
    "fund_name": "Nordlicht Ventures II", "size": 50000000, "called_to_date": 20000000, "distributed_to_date": 4750000,
    "recallable_distributed_to_date": 2000000, "unfunded": 32000000, "nav": 22760000, "nav_previous": 19000000,
    "investments_at_cost": 16400000, "investments_at_fair_value": 22100000,
    "investor_name": "Muster Beteiligungs GmbH", "investor_code": "LP-0147",
    "as_of": date(2026, 9, 30),
    "net_irr": 0.112, "net_tvpi": 1.38, "net_dpi": 0.24, "net_rvpi": 1.14,
    "gross_irr": 0.168, "gross_tvpi": 1.52,
    "net_without_facility_irr": 0.098, "net_without_facility_tvpi": 1.38, "net_without_facility_dpi": 0.24, "net_without_facility_rvpi": 1.14,
    "fees": {
        "management_fees.gross": {"amount": 650000, "itd": 5850000, "lp": 13000, "lp_itd": 117000, "desc": "2.0 % p.a. on commitments"},
        "management_fees.offsets": {"amount": -25000, "itd": -75000, "lp": -500, "lp_itd": -1500, "desc": "100 % offset of monitoring fees"},
        "partnership_expenses.accounting_audit_admin": {"amount": 60000, "itd": 480000, "lp": 1200, "lp_itd": 9600},
        "partnership_expenses.legal": {"amount": 40000, "itd": 310000, "lp": 800, "lp_itd": 6200},
        "partnership_expenses.subscription_facility": {"amount": 25000, "itd": 140000, "lp": 500, "lp_itd": 2800},
        "carried_interest.accrued_change": {"amount": 215000, "itd": 1180000, "lp": 4300, "lp_itd": 23600},
    },
    "carried_interest_accrued": 1180000,
    "holdings": HOLDINGS,
    "facility_limit": 7500000, "outstanding": 2500000, "average_days_outstanding": 74,
    "documents": "Quarterly report Q3 2026 (PDF); Portfolio company overview Q3 2026",
}
build_report(wb.create_sheet("Report", 3))
build_report(wb.create_sheet("Report example", 4), REX)
wb.move_sheet("Transaction types", offset=1)
wb.save(OUT)
print("saved", OUT)
