# Contributing

Thanks for considering it. These tools are small on purpose, and contributions are welcome in any size.

## What makes a good contribution here

- **Bug fixes** — a tool producing wrong output (a bad cron explanation, a miscalculated subnet) is the top priority
- **Correctness improvements** — edge cases in specs: cron semantics, JWT quirks, CIDR math, Unicode in diffs
- **New features** — open an issue first so we can agree on scope before you write code
- **New tools** — also issue-first; the bar is: useful to developers, feasible 100% client-side, no dependencies

## Ground rules

- **Vanilla JS only.** No frameworks, no build step, no dependencies. This is a hard constraint of the project
- **Client-side only.** Nothing may send user input anywhere — no analytics, no logging, no external calls with user data
- **Keep the DOM contract pattern**: scripts look up elements by id/data-attribute and exit quietly if the host markup is absent
- **URL state** where it makes sense: configurations should serialize into the URL hash so they can be shared
- **Match the existing style**: plain ES5-compatible functions, small helpers, comments only where the why is not obvious

## Workflow

1. Fork and create a branch from `main`
2. Make your change, test it in a real page replicating the DOM contract
3. Open a PR describing what it does and why — screenshots welcome for anything visual

## License

By contributing you agree your work is licensed under the MIT license of this repository.
