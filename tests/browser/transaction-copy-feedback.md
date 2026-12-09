# Transaction hash copy feedback

Use Node22 and the locked package dependencies. This callback exercises the actual App,
wallet adapter and Ethers paths. Only clipboard/provider/RPC transport is simulated;
no real clipboard integration, wallet signing, broadcast or on-chain outcome is claimed.

```sh
npm ci
node --test src/wallet-session.test.js
npm run lint
npm run build
npm run dev -- --host 127.0.0.1 --port 5220 --strictPort
```

In another terminal, run the six-case callback:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=transaction-copy-feedback open about:blank --browser chrome
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=transaction-copy-feedback run-code --filename tests/browser/transaction-copy-feedback.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=transaction-copy-feedback close
```

The original App passes2 cases and fails4: pending writes are not serialized,
old refusal leaks into a new transaction, successful retry leaves its error,
and an old copy refusal overwrites a later wallet rejection. The fixed App should pass6,
with0page errors. Current refusals remain visible and old successes never claim
that a later hash was copied. Local synthetic reverted receipts unlock the real UI;
full hash values are checked at the clipboard transport boundary. Render frames
settle React updates before negative assertions; components, styles and App state
are not replaced.

Stop development mode and repeat the same callback against the actual build:

```sh
npm run preview -- --host 127.0.0.1 --port 5220 --strictPort
```

The copy button stays pending until the prior write settles, even if another
transaction starts. Its completion can only update its initiating transaction.
Clipboard feedback is separate from wallet/submission errors. Test an actual
browser clipboard manually if end-to-end OS integration is needed.
