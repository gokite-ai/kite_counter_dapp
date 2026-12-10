# Read-only counter synchronization regression

This regression checks the README's read-only Counter contract in the actual application: users without a wallet can load and retry the count, and a failed refresh retains the last successful value and timestamp.

It is test coverage of the current implementation, not a claim that the production read path is broken. The fixture does not replace App, React hooks, `counter-chain.js`, Ethers, or application styles. It holds and locally fulfills the browser's RPC HTTP requests. The existing Google Fonts stylesheet request receives an empty local CSS response, recorded as `blockedFontStylesheets`; every other external request is blocked and reported. It creates no wallet, signs nothing, and makes no real RPC request or transaction.

Run the existing checks first:

```sh
npm ci
npm run lint
node --test src/wallet-session.test.js
npm run build
```

Start development mode on the fixture's explicit local origin:

```sh
npm run dev -- --host 127.0.0.1 --port 5223 --strictPort
```

In a separate shell, open a disposable browser session and execute the fixture:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-readonly open about:blank --browser chrome
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-readonly run-code --filename tests/browser/counter-readonly-contract.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-readonly close
```

Expect seven passing checks, zero failed checks, and empty `pageErrors`, `unexpectedMethods`, and `unexpectedExternal` arrays. Every check verifies both write buttons remain disabled without a wallet. The cases cover initial loading, initial failure, recovery to 3, pending refresh, failed refresh, retry, and successful recovery to zero. A failed or pending read must not advance the last-success timestamp.

Stop development mode and repeat with `npm run preview -- --host 127.0.0.1 --port 5223 --strictPort` to exercise the actual production bundle. Screenshots are written under `output/playwright/`. The fixture clears local/session storage only for this disposable localhost session. It does not cover wallet-extension signing, live RPC reliability, transaction confirmation, or exhaustive accessibility.
