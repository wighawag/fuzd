---
'fuzd': minor
'@fuzd/server': minor
---

fuzd: a chain given by its RPC URL alone (`--chain http://127.0.0.1:8545#finality=1`, or `CHAIN_FROM_NODE`) is served under the id its node reports (`eth_chainId`), so a local dev stack no longer has to know its chain id. fuzd waits for that node at start, and follows it when it is replaced while fuzd runs (a new id, or the same id with a new block 0, like every hardhat restart): it stops processing, forgets everything it held for the old chain (scheduled and broadcast executions, broadcaster nonces, gas configuration) and serves the new one. `<chainId>=<rpc>` chains work as before, and one for the same id wins. A `file:` database is now set up at start too, like `:memory:`.

@fuzd/server: `RemoteSQLExecutorStorage.forgetChain(chainId)` and `RemoteSQLSchedulerStorage.forgetChain(chainId)` delete every row of one chain id.
