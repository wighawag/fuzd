# @fuzd/client

## 0.14.1

### Patch Changes

- Updated dependencies [94fe3f3]
  - @fuzd/chain-protocol@0.12.0
  - @fuzd/executor@0.12.1
  - @fuzd/scheduler@0.12.1

## 0.14.0

### Minor Changes

- 4d320ed: The `fuzd` and `fuzd-client` CLIs load their `.env` files with ldenv 0.10 (was 0.3), so a `.env` can name more files in `LDENV_EXTRA_FILES` (a dev stack's ports file, say) and a `${PORT_X}` reference from one of them expands to its value instead of an empty string. Breaking for an env file written for ldenv 0.3: `ENV_EXTRA_FILES` is refused (renamed `LDENV_EXTRA_FILES`), so is `ENV_ROOT_FOLDER` (replaced by `LDENV_OVERRIDE_FOLDER` or `LDENV_BASE_FOLDER`), `MODE_ENV` and `.root.env` are no longer read, and a reference cycle between variables is an error. An env file ldenv refuses stops the CLI with `fuzd: <file>: <reason>` (or `fuzd-client: ...`), exit 1. The process env still wins over every file, and `.env.default` still sits below `.env`.

## 0.13.0

### Minor Changes

- a86ddf2: The failure that `scheduleExecution` and `broadcastExecution` return is typed as the server's body, `FailureResponse` (`{success: false, errors: [{message, name?, code?, status?}]}`, now exported), instead of `{success: false, error}`: over HTTP the client returns the server's body unchanged, and it never had an `error` field. `broadcastExecution` with a function `schedulerEndPoint` returns that shape too (`errors: [{message}]`) instead of `{success: false, error}`.

### Patch Changes

- 1eb7e0f: When the server refuses a remote account or reserved-amount request, the client's error now carries the server's messages. It threw `failed: <url>` for the remote account (it read a field the server never sends, `error`), and `[object Object]` for the reserved amount (it passed the `errors` array to `Error`).
- Updated dependencies [634d9b2]
- Updated dependencies [ef023b9]
- Updated dependencies [ce469f4]
- Updated dependencies [c3df485]
- Updated dependencies [78c897b]
- Updated dependencies [a86ddf2]
- Updated dependencies [d63f9c0]
- Updated dependencies [a86ddf2]
- Updated dependencies [52e27a9]
- Updated dependencies [7175a77]
  - @fuzd/common@0.12.0
  - @fuzd/scheduler@0.12.0
  - @fuzd/executor@0.12.0
  - @fuzd/chain-protocol@0.11.2

## 0.12.0

### Minor Changes

- 7af6e4f: `scheduleExecution` takes several transactions in one submission: pass `transactions: [...]` instead of `transaction`. The scheduler broadcasts them in that order, from the same remote account, at the submission's time, each readable at its index (`/api/execution/execution/:chainId/:account/:slot/:batchIndex`). The slot, timing, `maxFeePerGasAuthorized` (per transaction), `criticalDelta`, `paymentReserve`, `onBehalf` and `inClear` stay per submission; a time-locked batch is encrypted as one payload. The one-transaction form (`transaction`) is unchanged, byte for byte on the wire.

  `computeTotalMaxCost` and `computeBalanceRequired` take `{maxFeePerGasAuthorized, transactions: [{gas, value?}, ...]}` as well as `{maxFeePerGasAuthorized, gas, value?}` (a list may be readonly; an empty one throws): a batch costs the sum over its transactions of `gas * maxFeePerGasAuthorized`, the service's fees on that (fixed and proportional, charged per transaction as the executor charges each broadcast) and the transaction's value.

## 0.11.4

### Patch Changes

- 351f157: The `fuzd-client` command runs when installed from npm: its entry file now starts with `#!/usr/bin/env node`, so the shell no longer tries to execute it as a shell script.

## 0.11.3

### Patch Changes

- 05d9f09: `--help` no longer prints the command name twice (`Usage: fuzd fuzd ...`, `Usage: fuzd-client fuzd-client ...`), and `fuzd-client` starts again on Node 22+: it imported its package.json with `assert` (removed from Node) and from a path that does not exist in the published package.

## 0.11.2

### Package name

- Published as `@fuzd/client`, previously `fuzd-client`. Same code; `fuzd-client` stops at its last version and is deprecated. Its command is now `fuzd-client` (was `fuzd`), so that `fuzd` names the node server.

### Patch Changes

- Updated dependencies [fdeaaab]
  - fuzd-common@0.11.1
  - fuzd-chain-protocol@0.11.1
  - fuzd-executor@0.11.1
  - fuzd-scheduler@0.11.1

## 0.11.1

### Patch Changes

- update

## 0.11.0

### Minor Changes

- update

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.11.0
  - fuzd-common@0.11.0
  - fuzd-executor@0.11.0
  - fuzd-scheduler@0.11.0

## 0.10.2

### Patch Changes

- add broadcastExecution

## 0.10.1

### Patch Changes

- export getBestGasEstimate as standalone function

## 0.10.0

### Minor Changes

- release

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.10.0
  - fuzd-common@0.10.0
  - fuzd-executor@0.10.0
  - fuzd-scheduler@0.10.0

## 0.9.8

### Patch Changes

- fixes + allow more timing options
- Updated dependencies
  - fuzd-scheduler@0.9.7
  - fuzd-executor@0.9.6

## 0.9.7

### Patch Changes

- targetTimeUnlessHigherDelta + expiryDelta
- Updated dependencies
  - fuzd-scheduler@0.9.6

## 0.9.6

### Patch Changes

- crititialDelta
- Updated dependencies
  - fuzd-scheduler@0.9.5
  - fuzd-executor@0.9.5
  - fuzd-common@0.9.4
  - fuzd-chain-protocol@0.9.5

## 0.9.5

### Patch Changes

- fix client bestTime

## 0.9.4

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.9.4
  - fuzd-common@0.9.3
  - fuzd-chain-protocol@0.9.4
  - fuzd-scheduler@0.9.4

## 0.9.3

### Patch Changes

- Updated dependencies [1e8f8b0]
- Updated dependencies [5279cf2]
  - fuzd-executor@0.9.3
  - fuzd-common@0.9.2
  - fuzd-chain-protocol@0.9.3
  - fuzd-scheduler@0.9.3

## 0.9.2

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.9.2
  - fuzd-scheduler@0.9.2
  - fuzd-executor@0.9.2

## 0.9.1

### Patch Changes

- fixes + bestTime
- Updated dependencies
  - fuzd-chain-protocol@0.9.1
  - fuzd-scheduler@0.9.1
  - fuzd-executor@0.9.1
  - fuzd-common@0.9.1

## 0.9.0

### Minor Changes

- some changes

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.9.0
  - fuzd-common@0.9.0
  - fuzd-executor@0.9.0
  - fuzd-scheduler@0.9.0

## 0.8.3

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.8.2

## 0.8.2

### Patch Changes

- break down the required balance computation

## 0.8.1

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.8.1

## 0.8.0

### Minor Changes

- refactor

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.8.0
  - fuzd-common@0.8.0
  - fuzd-executor@0.8.0
  - fuzd-scheduler@0.8.0

## 0.7.6

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.7.4
  - fuzd-executor@0.7.4
  - fuzd-scheduler@0.7.4

## 0.7.5

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.7.3
  - fuzd-executor@0.7.3
  - fuzd-scheduler@0.7.3

## 0.7.4

### Patch Changes

- a5a3054: export type for fuzd-client

## 0.7.3

### Patch Changes

- fix dependencies for fuzd-client and fuzd-nodejs

## 0.7.2

### Patch Changes

- cli for nodejs + autoSetupDB
- Updated dependencies
  - fuzd-chain-protocol@0.7.2
  - fuzd-scheduler@0.7.2
  - fuzd-executor@0.7.2
  - fuzd-common@0.7.2

## 0.7.1

### Patch Changes

- tlock-js from drand
- Updated dependencies
  - fuzd-chain-protocol@0.7.1
  - fuzd-common@0.7.1
  - fuzd-executor@0.7.1
  - fuzd-scheduler@0.7.1

## 0.7.0

### Minor Changes

- major refactor

### Patch Changes

- Updated dependencies
  - fuzd-chain-protocol@0.7.0
  - fuzd-common@0.7.0
  - fuzd-executor@0.7.0
  - fuzd-scheduler@0.7.0

## 0.6.0

### Minor Changes

- release

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.6.0
  - fuzd-scheduler@0.6.0

## 0.5.0

### Minor Changes

- 0.5.0

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.5.0
  - fuzd-scheduler@0.5.1

## 0.4.0

### Minor Changes

- new fuzd

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.4.0
  - fuzd-scheduler@0.5.0

## 0.3.0

### Minor Changes

- wip: simplified scheduler api

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.3.0
  - fuzd-scheduler@0.4.0

## 0.2.1

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.2.1

## 0.2.0

### Minor Changes

- use hono server + sqlite

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.2.0
  - remote-account@0.1.0
  - fuzd-scheduler@0.3.0

## 0.1.20

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.1.14

## 0.1.19

### Patch Changes

- Updated dependencies
  - fuzd-scheduler@0.2.4
  - fuzd-executor@0.1.13

## 0.1.18

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.1.12

## 0.1.17

### Patch Changes

- fuzd-executor@0.1.11
- fuzd-scheduler@0.2.3

## 0.1.16

### Patch Changes

- Updated dependencies
  - fuzd-scheduler@0.2.3
  - fuzd-executor@0.1.10

## 0.1.15

### Patch Changes

- latest deps (including tlock-js)
- Updated dependencies
  - remote-account@0.0.6
  - fuzd-scheduler@0.2.2
  - fuzd-executor@0.1.9

## 0.1.14

### Patch Changes

- export DecryptedPayload + fix
- Updated dependencies
  - fuzd-scheduler@0.2.1

## 0.1.13

### Patch Changes

- Updated dependencies
  - fuzd-scheduler@0.2.0

## 0.1.12

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.1.8

## 0.1.11

### Patch Changes

- Updated dependencies
  - fuzd-executor@0.1.7
  - fuzd-scheduler@0.1.9

## 0.1.10

### Patch Changes

- latest deps + remove isomorphic-unfetch
- Updated dependencies
  - remote-account@0.0.5
  - fuzd-scheduler@0.1.8
  - fuzd-executor@0.1.6

## 0.1.9

### Patch Changes

- Updated dependencies
  - fuzd-scheduler@0.1.7

## 0.1.8

### Patch Changes

- Updated dependencies
  - fuzd-scheduler@0.1.6

## 0.1.7

### Patch Changes

- rework the system to allow slot and fetching list per account
- Updated dependencies
  - fuzd-executor@0.1.5
  - fuzd-scheduler@0.1.5

## 0.1.6

### Patch Changes

- exports
- Updated dependencies
  - remote-account@0.0.4

## 0.1.5

### Patch Changes

- default-client request remote account

## 0.1.4

### Patch Changes

- remove timeContract tracking
- Updated dependencies
  - fuzd-scheduler@0.1.4
  - fuzd-executor@0.1.4

## 0.1.3

### Patch Changes

- update latest deps
- Updated dependencies
  - fuzd-scheduler@0.1.3
  - fuzd-executor@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies
  - fuzd-scheduler@0.1.2
  - fuzd-executor@0.1.2

## 0.1.1

### Patch Changes

- first release
- Updated dependencies
  - fuzd-executor@0.1.1
  - fuzd-scheduler@0.1.1
