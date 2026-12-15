# Counter wallet error layout regression

This exercises the actual App, wallet adapter and built styles. A local EIP-1193
provider rejects a submission with either a short message, a 32-byte request ID,
or JSON diagnostic data. The RPC transport returns a synthetic count of three.
No components, React state or styles are replaced by the fixture. No real wallet
signing, clipboard action, RPC request, or transaction broadcast is performed.

All nine cases (three messages at 320, 375 and 1024 pixels) require the complete
message, no alert or document horizontal overflow, one attempted submission and
an enabled retry control. Long text wraps; it is not truncated or hidden.
The unchanged upstream App/style build passes three short-message controls and
fails the six long-message cases. Development and production builds must both
pass the same final fixture after the CSS correction.

Run the README gates (`npm ci`, `npm run lint`, `npm run build`) and the original
wallet suite (`node --test src/wallet-session.test.js`). Then start the actual
development server on the fixture's loopback port:

```sh
npm run dev -- --host 127.0.0.1 --port 5221 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-error-wrap open http://127.0.0.1:5221
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-error-wrap run-code --filename tests/browser/counter-error-wrap.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-error-wrap close
```

Stop that server, serve the completed `dist` directory on the same port (for
example `python -m http.server 5221 --bind 127.0.0.1 --directory dist`), and repeat
the identical browser fixture against the production build. Close the browser
and stop the local server after each run. Browser validation uses Chromium;
other engines, real wallet providers and real network behavior remain untested.
