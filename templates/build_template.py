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
wb.move_sheet("Transaction types", offset=1)
wb.save(OUT)
print("saved", OUT)
