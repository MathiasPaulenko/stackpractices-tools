# StackPractices Tools

Source code of the free browser-based developer tools running at [stackpractices.com](https://stackpractices.com).

Every tool is 100% client-side: plain vanilla JavaScript, no build step, no dependencies, no backend. Nothing you type ever leaves your machine, and every tool serializes its state into the URL so any configuration can be bookmarked or shared with a link.

## Tools

| Live tool | What it does | Source |
| --- | --- | --- |
| [A/B Test Significance Calculator](https://stackpractices.com/tools/ab-test-calculator/) | Two-proportion z-test with confidence intervals, sample size, detectable-effect inversion, duration with running-test pacing, SRM check, Holm-corrected multi-variant analysis, Bayesian decision layer, non-inferiority testing and an experiment validity audit with peeking-inflation estimation | `tools/ab-test-calculator.js` |
| [Cron Expression Generator](https://stackpractices.com/tools/cron-expression-generator/) | Build cron schedules, explain them in plain language and preview execution times | `tools/cron-builder.js` |
| [Error Budget Calculator](https://stackpractices.com/tools/error-budget-calculator/) | Convert SLOs into allowed downtime, failed requests and burn rate | `tools/error-budget.js` |
| [Penetration Test Plan Generator](https://stackpractices.com/tools/pentest-plan-generator/) | Generate professional penetration test plans in Markdown | `tools/pentest-plan.js` |
| [Incident Postmortem Generator](https://stackpractices.com/tools/incident-postmortem-generator/) | Generate blameless incident postmortems in Markdown | `tools/postmortem.js` |
| [Deployment Checklist Generator](https://stackpractices.com/tools/deployment-checklist-generator/) | Generate production deployment checklists by project type and context | `tools/deploy-checklist.js` |
| [JSON Formatter & Workbench](https://stackpractices.com/tools/json-formatter/) | Format, validate, inspect and transform JSON locally | `tools/json-toolkit.js` |
| [JWT Decoder & Debugger](https://stackpractices.com/tools/jwt-decoder/) | Decode and debug JWTs with claims, expiration and signature context | `tools/jwt-decoder.js` |
| [Unix Timestamp Converter](https://stackpractices.com/tools/unix-timestamp-converter/) | Convert Unix timestamps and dates in both directions | `tools/unix-timestamp-converter.js` |
| [UUID Generator & Decoder](https://stackpractices.com/tools/uuid-generator/) | Generate UUID v4/v7 in bulk, convert output formats and decode embedded timestamps | `tools/uuid-generator.js` |
| [Regex Tester](https://stackpractices.com/tools/regex-tester/) | Test JavaScript regular expressions with live highlighting, capture groups, replacements, pattern explanations, test cases, match exports and ReDoS protection | `tools/regex-tester.js` |
| [Chmod Calculator](https://stackpractices.com/tools/chmod-calculator/) | Translate permissions between octal, symbolic and visual modes | `tools/chmod-calculator.js` |
| [CIDR & Subnet Calculator](https://stackpractices.com/tools/cidr-subnet-calculator/) | Calculate network ranges, broadcast addresses, hosts and subnet masks | `tools/cidr-subnet-calculator.js` |
| [cURL Command Studio](https://stackpractices.com/tools/curl-command-studio/) | Parse, edit and convert curl commands to fetch or Python requests | `tools/curl-command-studio.js` |
| [Diff Checker](https://stackpractices.com/tools/diff-checker/) | Compare text with line, word and character diffs and export patches | `tools/diff-checker.js` |
| [Hash Generator & File Integrity Checker](https://stackpractices.com/tools/hash-generator/) | Generate hashes, verify file integrity and sign HMAC webhooks | `tools/hash-toolkit.js` |
| [Visitor vs Pattern Matching Decision Tool](https://stackpractices.com/tools/visitor-pattern-decision-tool/) | Decide between classic Visitor, discriminated unions, visitor-like objects and polymorphic methods, and model accumulated maintenance cost with the E×V trade | `tools/visitor-pattern-decision-tool.js` |
| [Flatten/Unflatten JSON Playground](https://stackpractices.com/tools/flatten-json-playground/) | Flatten JSON with typed bracket paths, verify lossless round-trips and run a 22-case conformance corpus locally | `tools/flatten-json-playground.js` |
| [OpenAPI Breaking Change Diff](https://stackpractices.com/tools/openapi-breaking-change-diff/) | Compare two OpenAPI specs and classify every change as breaking, review, non-breaking or informational, with a markdown report ready for PRs | `tools/openapi-breaking-change-diff.js` |

All tools are available in English and Spanish on the site.

## Install as CLI

Two of the tools ship as dependency-free Node CLIs, published as the [`stackpractices-tools`](https://www.npmjs.com/package/stackpractices-tools) npm package:

```bash
npm install -g stackpractices-tools
```

That gives you two commands:

```bash
# Classify breaking changes between two OpenAPI specs, markdown report to stdout.
# Exit code 1 when breaking changes are found — drop it into CI to gate API PRs.
openapi-breaking-change-diff old-spec.yaml new-spec.yaml > report.md

# Flatten and unflatten JSON with typed bracket paths, or run the 22-case conformance corpus.
flatten-json flatten input.json -o flat.json
flatten-json unflatten flat.json -o restored.json
flatten-json --corpus
```

`flatten-json` also reads JSON from stdin when the input path is omitted and writes to stdout when `-o` is omitted, so it composes with pipes. Zero dependencies — the install is two files.

## How they work

Each file is a self-contained IIFE that wires a small form to a live preview or result panel:

- **No framework** — direct DOM manipulation, zero dependencies
- **DOM contract** — the script looks up elements by fixed ids and `data-*` attributes in the host page; if the root element is missing, the script exits quietly
- **URL state** — inputs serialize into the URL hash, so reloading or sharing the link restores the exact same configuration
- **i18n** — UI strings are injected by the host page as a JSON block, which is how the EN/ES versions share one script
- **Export** — document generators produce Markdown ready to paste into PRs, wikis or runbooks

## Using the code

The scripts expect their host markup to exist (the ids and `data-*` attributes each file queries). To reuse a tool in your own page, copy the script and replicate the DOM contract it expects — reading the top of each file tells you exactly which elements it looks for. If you want to see the production markup, view source on the live tool page.

### Flatten/Unflatten JSON Playground CLI

`tools/flatten-json-playground.js` keeps the browser contract, but it also exports its pure API through CommonJS and can run as a dependency-free Node CLI:

```bash
node tools/flatten-json-playground.js flatten input.json -o flat.json
node tools/flatten-json-playground.js unflatten flat.json -o restored.json
node tools/flatten-json-playground.js --corpus
```

Use `-` or omit the input path to read JSON from stdin; omit `-o` to write JSON to stdout. The 22-case conformance corpus is embedded in the file so the CLI stays self-contained and does not need a runtime network fetch.

### OpenAPI Breaking Change Diff CLI

`tools/openapi-breaking-change-diff.js` is a standalone Node CLI rather than the browser script itself: it ports the comparison engine of the web tool verbatim, so the classification rules are identical, and ships a dependency-free YAML subset parser (the website uses js-yaml). It covers typical OpenAPI YAML — block maps and sequences, flow collections, block scalars — and rejects anchors, aliases, tags and multi-document streams with an explicit error instead of misparsing them.

```bash
node tools/openapi-breaking-change-diff.js old-spec.yaml new-spec.yaml > report.md
```

Both specs may be JSON or YAML, auto-detected per file. The markdown report goes to stdout, ready to paste into a pull request. Exit code is 1 when breaking changes are detected (or input is invalid) and 0 otherwise, so it can gate a CI pipeline.

## License

MIT — see [LICENSE](LICENSE). Use it, adapt it, ship it.
