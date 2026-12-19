# Open Fund Notice

An open standard for machine-readable fund notices and reports: capital calls, distributions, capital account statements and fund reports as the familiar PDF, with the data embedded, like ZUGFeRD / Factur-X for invoices.

The data model follows the **ILPA Capital Call & Distribution Template (v2.0, 2025)** and the **Invest Europe Investor Reporting Guidelines**, and adds what both leave to the cover letter: due date, bank details and payment reference.

Website: [openfundnotice.org](https://openfundnotice.org)

Version **1.0**: capital calls, distributions, netted notices, capital account statements, and quarterly, semi-annual and annual fund reports (fund figures, performance, fees and carry along the ILPA Reporting and Performance Templates, portfolio holdings along Invest Europe). Files written as 0.1 or 0.2 stay valid. Feedback from fund managers, administrators, portal vendors and investors is welcome: open an issue or write to contact@openfundnotice.org.

| File | What |
|---|---|
| [SPEC.md](SPEC.md) | Specification 1.0, with the ILPA (3.6) and Invest Europe (3.7) mappings and fund reports (3.8) |
| [schema/ofn-1.0.schema.json](schema/ofn-1.0.schema.json) | JSON Schema 2020-12 (normative); also accepts 0.1 and 0.2 files |
| [schema/](schema/) `ofn-0.1`, `ofn-0.2` | Earlier versions, superseded by 1.0 |
| [examples/](examples/) | Capital call (JSON + XML), distribution, netted notice, capital account statement; quarterly report (JSON + XML) and annual report. Fictional data. |
| [templates/ofn-notice-template.xlsx](templates/ofn-notice-template.xlsx) | Excel notice template in the ILPA sections plus payment details, with drop-downs, formulas, checks and a filled example; plus a fund report sheet. Own layout, not ILPA's workbook. Built by `build_template.py`. |
| [tools/](tools/) | Free tools: validate a notice, write the XML, embed it into an existing PDF without changing the page. TypeScript, runs in the browser and in Node. On the site as [/validator](https://www.openfundnotice.org/validator) and [/converter](https://www.openfundnotice.org/converter). |

This repository is the only source of the standard. The website is built from it: a push to `main` that changes `SPEC.md`, `schema/`, `examples/`, `templates/` or `tools/` rebuilds [openfundnotice.org](https://www.openfundnotice.org) within a minute or two, with the tools built from this commit.

## License

Specification, schema, examples and templates: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Code (`templates/build_template.py`, `tools/`): [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Anyone may implement Open Fund Notice.

ILPA and Invest Europe are named for mapping only. Their templates and guidelines remain theirs; this project is not affiliated with or endorsed by either.

Initiated by [Zahlenwerk](https://www.zahlenwerk.studio).
