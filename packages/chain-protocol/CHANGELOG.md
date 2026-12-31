# @fuzd/chain-protocol

## 0.12.0

### Minor Changes

- 94fe3f3: A chain that makes a block only when a transaction waits for one can be served: `&blocksOnDemand=true` in the suffix of its rpc (`blocksOnDemand` in the config of `EthereumChainProtocol`). The last block of such a chain may be minutes old, so what fell due waited for the next one. With the option, the time is the clock's (a second behind, and never before the last block's), and a transaction is estimated as of now, with a block override as the fourth parameter of `eth_estimateGas`, which the node must accept (Reth does). Without it nothing changes.

## 0.11.2

### Patch Changes

- Updated dependencies [634d9b2]
- Updated dependencies [78c897b]
- Updated dependencies [a86ddf2]
- Updated dependencies [7175a77]
  - @fuzd/common@0.12.0

## 0.11.1

### Package name

- Published as `@fuzd/chain-protocol`, previously `fuzd-chain-protocol`. Same code; `fuzd-chain-protocol` stops at its last version and is deprecated.

### Patch Changes

- Updated dependencies [fdeaaab]
  - fuzd-common@0.11.1

## 0.11.0

### Minor Changes

- update

### Patch Changes

- Updated dependencies
  - fuzd-common@0.11.0

## 0.10.0

### Minor Changes

- release

### Patch Changes

- Updated dependencies
  - fuzd-common@0.10.0

## 0.9.5

### Patch Changes

- Updated dependencies
  - fuzd-common@0.9.4

## 0.9.4

### Patch Changes

- Updated dependencies
  - fuzd-common@0.9.3

## 0.9.3

### Patch Changes

- 5279cf2: fix replaced detection
- Updated dependencies [1e8f8b0]
  - fuzd-common@0.9.2

## 0.9.2

### Patch Changes

- replaced tx status

## 0.9.1

### Patch Changes

- fixes + bestTime
- Updated dependencies
  - fuzd-common@0.9.1

## 0.9.0

### Minor Changes

- some changes

### Patch Changes

- Updated dependencies
  - fuzd-common@0.9.0

## 0.8.0

### Minor Changes

- refactor

### Patch Changes

- Updated dependencies
  - fuzd-common@0.8.0

## 0.7.4

### Patch Changes

- do not allowe zero gas fee

## 0.7.3

### Patch Changes

- fixes

## 0.7.2

### Patch Changes

- cli for nodejs + autoSetupDB
- Updated dependencies
  - fuzd-common@0.7.2

## 0.7.1

### Patch Changes

- tlock-js from drand
- Updated dependencies
  - fuzd-common@0.7.1

## 0.7.0

### Minor Changes

- major refactor

### Patch Changes

- Updated dependencies
  - fuzd-common@0.7.0
