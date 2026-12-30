---
'@fuzd/chain-protocol': minor
'@fuzd/server': minor
'fuzd': minor
---

A chain that makes a block only when a transaction waits for one can be served: `&blocksOnDemand=true` in the suffix of its rpc (`blocksOnDemand` in the config of `EthereumChainProtocol`). The last block of such a chain may be minutes old, so what fell due waited for the next one. With the option, the time is the clock's (a second behind, and never before the last block's), and a transaction is estimated as of now, with a block override as the fourth parameter of `eth_estimateGas`, which the node must accept (Reth does). Without it nothing changes.
