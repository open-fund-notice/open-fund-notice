# Open Fund Notice

An open standard for machine-readable fund notices: capital calls, distributions and capital account statements as the familiar PDF, with the data embedded, like ZUGFeRD / Factur-X for invoices.

The data model follows the **ILPA Capital Call & Distribution Template (v2.0, 2025)** and the **Invest Europe Investor Reporting Guidelines**, and adds what both leave to the cover letter: due date, bank details and payment reference.

Website: [openfundnotice.org](https://openfundnotice.org)

Status: **draft 0.1**, with **0.2 proposed**: quarterly, semi-annual and annual fund reports (fund figures, performance, fees and carry along the ILPA Reporting and Performance Templates, portfolio holdings along Invest Europe). Feedback from fund managers, administrators, portal vendors and investors is welcome: open an issue or write to contact@openfundnotice.org.

| File | What |
|---|---|
| [SPEC.md](SPEC.md) | Specification 0.1, with the ILPA (3.6) and Invest Europe (3.7) mappings; fund reports proposed for 0.2 (3.8) |
| [schema/ofn-0.1.schema.json](schema/ofn-0.1.schema.json) | JSON Schema 2020-12 (normative) |
| [schema/ofn-0.2.schema.json](schema/ofn-0.2.schema.json) | Proposed 0.2: everything in 0.1 plus `fund_report` |
| [examples/](examples/) | Capital call (JSON + XML), distribution, netted notice, capital account statement; quarterly report (JSON + XML) and annual report (0.2). Fictional data. |
| [templates/ofn-notice-template.xlsx](templates/ofn-notice-template.xlsx) | Excel notice template in the ILPA sections plus payment details, with drop-downs, formulas, checks and a filled example; plus a fund report sheet (0.2). Own layout, not ILPA's workbook. Built by `build_template.py`. |
| [tools/](tools/) | Free tools: validate a notice, write the XML, embed it into an existing PDF without changing the page. TypeScript, runs in the browser and in Node. On the site as [/validator](https://www.openfundnotice.org/validator) and [/converter](https://www.openfundnotice.org/converter). |

## License

Specification, schema, examples and templates: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Code (`templates/build_template.py`, `tools/`): [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Anyone may implement Open Fund Notice.

ILPA and Invest Europe are named for mapping only. Their templates and guidelines remain theirs; this project is not affiliated with or endorsed by either.

Initiated by [Zahlenwerk](https://www.zahlenwerk.studio).
