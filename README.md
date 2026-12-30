# Dashwright

Give it data, get a dashboard and a written report. Open `index.html` in a browser: no install, no build step, no server.

| File | Job |
|---|---|
| `reader.js` | Reads CSV, TSV, JSON, .xlsx and pasted cells |
| `engine.js` | Decides: what each column means, dashboard type, KPIs, charts, filters. Recognises a profit and loss |
| `charts.js` | Works out each chart's finding and draws it |
| `report.js` | Writes the report: summary, profit and loss, what needs attention, what drove the change, outlook |
| `extras.js` | Goals, what-if, exact figures for questions, and combining tables |
| `store.js` | Saved dashboards: in the person's Claude account, or in the browser when that is not available |
| `export.js` | PowerPoint, PDF, picture, Excel, CSV |
| `app.js`, `index.html`, `style.css` | The page |
| `samples.js` | Made-up example data |

Run the checks with `node test/run.js` (Node 18 or later).

To tune it: `TYPES` and `BOOST` in `engine.js` hold the dashboard types and which charts each type prefers. The look is `THEME` in `engine.js` (chart colours) and the top of `style.css` (everything else). `account()` holds the words that identify income and cost lines.

## Advanced page

Add `#advanced` to the address to combine tables and write formulas. Nothing in the menus links to it. It is hidden, not locked: anyone who can open the app and knows the address can use it.

## Where data goes

- Reading, charts, the report, what-if and exports all run in the browser.
- Asking a question sends Claude the column names, group names, totals, findings, goals and notes, plus any grouped figures it asks for. Rows are not sent. Works only inside Claude.
- Saving stores the dashboard with its data, private to that person. PowerPoint export loads PptxGenJS 3.12.0 from jsDelivr; no data goes there.
