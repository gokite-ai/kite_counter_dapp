# Activity feed layout regression

After `npm ci`, start the real app at the fixed local fixture origin:

```sh
npx vite --host 127.0.0.1 --port 5212 --strictPort
```

In another terminal:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=activity-layout open http://127.0.0.1:5212
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=activity-layout run-code --filename=tests/browser/activity-feed-layout.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=activity-layout close
```

Expect six passes, zero failures and an empty `pageErrors` array. The actual App, wallet connection, Ethers receipt parsing and ActivityFeed run unchanged. At widths 320, 375 and 1024, check both the empty state and two records produced by the normal simulated increment-confirmed/decrement-reverted flow. The fixture validates the feed against main content bounds, each row's internal overflow, and both existing KiteScan link targets. The width cap remains the same on wider screens; small rows can wrap their link.

The extension provider and read-only RPC transport are synthetic local fixtures; other external requests are denied. `simulatedSends` records zero or two calls to the fake provider. No private key, real signature, network broadcast, wallet funds or on-chain confirmation is used or claimed. No App state, component or CSS is replaced. This tests ordinary short activity labels and the browser's current locale; it is not a claim about every page or arbitrary text.

The callback also runs against a fresh production build: stop development, run `npm run build`, then `npx vite preview --host 127.0.0.1 --port 5212 --strictPort`.
