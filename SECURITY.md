# Security Policy

## Reporting a vulnerability

Please report security issues privately to **mathias.paulenko@stackpractices.com** — do not open a public issue.

Include what you found, which tool it affects, and how to reproduce it. You will get an acknowledgment within a few days.

## Scope notes

These tools run entirely in the browser with no backend, so the realistic attack surface is limited. That said, issues we genuinely care about:

- XSS or injection through tool inputs or URL-shared state
- Generated output that breaks out of its format when pasted elsewhere (Markdown/HTML injection)
- Anything that causes user data to leave the browser unexpectedly

## Supported versions

Only the latest version of each tool — there are no versioned releases, the live site always runs `main`.
