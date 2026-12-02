# StackPractices Tools

Source code of the free browser-based developer tools running at [stackpractices.com](https://stackpractices.com).

Every tool is 100% client-side: plain vanilla JavaScript, no build step, no dependencies, no backend. Nothing you type ever leaves your machine, and every tool serializes its state into the URL so any configuration can be bookmarked or shared with a link.

## Tools

| Live tool | Source |
| --- | --- |
| [Cron Expression Generator](https://stackpractices.com/tools/cron-expression-generator/) | `tools/cron-builder.js` |
| [Error Budget Calculator](https://stackpractices.com/tools/error-budget-calculator/) | `tools/error-budget.js` |
| [Penetration Test Plan Generator](https://stackpractices.com/tools/pentest-plan-generator/) | `tools/pentest-plan.js` |
| [Incident Postmortem Generator](https://stackpractices.com/tools/incident-postmortem-generator/) | `tools/postmortem.js` |
| [Deployment Checklist Generator](https://stackpractices.com/tools/deployment-checklist-generator/) | `tools/deploy-checklist.js` |
| [JSON Formatter & Workbench](https://stackpractices.com/tools/json-formatter/) | `tools/json-toolkit.js` |
| [JWT Decoder & Debugger](https://stackpractices.com/tools/jwt-decoder/) | `tools/jwt-decoder.js` |
| [Unix Timestamp Converter](https://stackpractices.com/tools/unix-timestamp-converter/) | `tools/unix-timestamp-converter.js` |
| [Chmod Calculator](https://stackpractices.com/tools/chmod-calculator/) | `tools/chmod-calculator.js` |
| [CIDR & Subnet Calculator](https://stackpractices.com/tools/cidr-subnet-calculator/) | `tools/cidr-subnet-calculator.js` |
| [cURL Command Studio](https://stackpractices.com/tools/curl-command-studio/) | `tools/curl-command-studio.js` |
| [Diff Checker](https://stackpractices.com/tools/diff-checker/) | `tools/diff-checker.js` |
| [Hash Generator & File Integrity Checker](https://stackpractices.com/tools/hash-generator/) | `tools/hash-toolkit.js` |

All tools are available in English and Spanish on the site.

## How they work

Each file is a self-contained IIFE that wires a small form to a live preview or result panel:

- **No framework** — direct DOM manipulation, zero dependencies
- **DOM contract** — the script looks up elements by fixed ids and `data-*` attributes in the host page; if the root element is missing, the script exits quietly
- **URL state** — inputs serialize into a base64url JSON payload in the URL hash, so reloading or sharing the link restores the exact same configuration
- **i18n** — UI strings are injected by the host page as a JSON block, which is how the EN/ES versions share one script
- **Export** — document generators produce Markdown ready to paste into PRs, wikis or runbooks

## Using the code

The scripts expect their host markup to exist (the ids and `data-*` attributes each file queries). To reuse a tool in your own page, copy the script and replicate the DOM contract it expects — reading the top of each file tells you exactly which elements it looks for. If you want to see the production markup, view source on the live tool page.

## License

MIT — see [LICENSE](LICENSE). Use it, adapt it, ship it.
