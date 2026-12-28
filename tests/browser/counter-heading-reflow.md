# Counter heading and Sync control reflow

At 320 and 360 CSS-pixel viewport widths with a 200% root font, the
Counter card's title and Sync control exceed their row. Let this row wrap
with a bounded horizontal inset, a gap, and an end-aligned Sync control.

The actual App regression checks non-overlapping, contained title/button
bounds and no row horizontal overflow at four viewport widths and three
root font sizes. After checking layout, it clicks Sync at 320px/200% and
verifies the displayed count changes from 7 to 8. RPC is intercepted and
all other external traffic blocked; no wallet interaction or transactions.

From the repository, install dependencies and run:

```sh
npm ci
npm run build
npx eslint src/App.jsx tests/browser/counter-heading-reflow.mjs
npm run dev -- --host 127.0.0.1 --port 5189 --strictPort
```

In a separate terminal:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-heading open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-heading run-code --filename tests/browser/counter-heading-reflow.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=counter-heading close
```

Expected: 12 passing combinations and `syncUpdated: true`. The baseline
fails two combinations. This is scoped to the Counter title and Sync row;
it does not claim the whole page reflows, nor simulate full browser zoom.
