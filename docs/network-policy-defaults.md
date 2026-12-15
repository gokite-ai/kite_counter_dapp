# Shared Kite network defaults

`KITE_TESTNET_PARAMS` describes the application's shared Kite Testnet policy.
The top-level object, native currency metadata, RPC URL list and explorer URL
list are immutable. Callers must not rewrite the shared expected chain while
the wallet connection and counter reader are using it.

The chain ID, names, currency decimals, URLs and JSON-RPC parameter shape are
unchanged. Wallet transports can still serialize these values normally. A
consumer that needs editable data can create its own JSON copy without changing
the policy seen by later connections or readers.

Run `npm ci`, `npm run lint`,
`node --test src/wallet-session.test.js src/kite-network.test.js`, and
`npm run build` to check the connection helper, shared policy and application
build. Dependency audit findings must be reported separately; this policy fix
does not update the dependency lock.

The regression fixture checks mutation attempts and a mocked network-selection
flow, including a wrong selected chain and the add-then-switch fallback. It does
not contact a wallet, request authorization, send transactions, validate a live
RPC or establish wallet ownership. Protecting this shared JavaScript data does
not make an untrusted wallet provider safe.
