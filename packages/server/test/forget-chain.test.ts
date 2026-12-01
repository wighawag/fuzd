import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {RemoteLibSQL} from 'remote-sql-libsql';
import {privateKeyToAccount} from 'viem/accounts';
import {RemoteSQLExecutorStorage, RemoteSQLSchedulerStorage} from '../src/index.js';
import {CHAIN_ID, createTestServer, type TestServer} from './utils/server.js';

// A chain the CLI follows can be replaced under it (a dev node restarted: a new id, or the same id with
// a new genesis). What fuzd holds for the old chain is then meaningless, and its broadcaster nonces are
// harmful (they are ahead of the new chain's), so the CLI forgets that chain: every row of its id, in
// every table, and nothing of any other chain.

const wallet = privateKeyToAccount(`0x${'33'.repeat(32)}`);
const account = wallet.address.toLowerCase() as `0x${string}`;
const OTHER_CHAIN_ID = '8453';
const DELAY = 60;
const TABLES = [
	'ScheduledExecutions',
	'ArchivedScheduledExecutions',
	'BroadcastedExecutions',
	'Broadcasters',
	'ChainConfigurations',
];

let server: TestServer;

beforeEach(async () => {
	server = await createTestServer();
});
afterEach(() => {
	server?.close();
});

async function count(table: string, chainId: string): Promise<number> {
	const result = await server.db.execute({
		sql: `SELECT COUNT(*) AS n FROM ${table} WHERE chainId = ?`,
		args: [chainId],
	});
	return Number(result.rows[0].n);
}

/** a schedule on CHAIN_ID, broadcast: rows in every table the executor and the scheduler write */
async function scheduleAndBroadcast(slot: string) {
	const {json: remote} = await server.getJSON(`/api/execution/remoteAccount/${CHAIN_ID}/${account}`);
	expect(remote.success).toBe(true);
	const scheduled = await server.postSigned('/api/scheduling/scheduleExecution', wallet, {
		type: 'clear',
		chainId: CHAIN_ID,
		slot,
		timing: {type: 'fixed-time', scheduledTime: server.chain.now() + DELAY},
		executions: [
			{
				chainId: CHAIN_ID,
				transaction: {type: '0x2', gas: '0x5208', to: `0x${'aa'.repeat(20)}`},
				maxFeePerGasAuthorized: '0x10',
			},
		],
		executionServiceParameters: remote.account.serviceParameters,
	});
	expect(scheduled.json.success).toBe(true);
	server.chain.advanceTime(DELAY + 1);
	const {json} = await server.getJSON('/internal/processQueue', {headers: server.adminHeaders});
	expect(json.success).toBe(true);
}

/** the same rows for another chain, written directly: forgetting CHAIN_ID must leave them */
async function rowsOnAnotherChain() {
	await server.db.execute({
		sql: `INSERT INTO ScheduledExecutions (account, chainId, slot, broadcasted, finalized, nextCheckTime, type, payload, timing, executionServiceParameters)
			SELECT account, ?, slot, broadcasted, finalized, nextCheckTime, type, payload, timing, executionServiceParameters FROM ScheduledExecutions WHERE chainId = ?`,
		args: [OTHER_CHAIN_ID, CHAIN_ID],
	});
	await server.db.execute({
		sql: `INSERT INTO ArchivedScheduledExecutions (account, chainId, slot, broadcasted, finalized, nextCheckTime, type, payload, timing, executionServiceParameters)
			SELECT account, chainId, slot, broadcasted, finalized, nextCheckTime, type, payload, timing, executionServiceParameters FROM ScheduledExecutions`,
		args: [],
	});
	await server.db.execute({
		sql: `INSERT INTO BroadcastedExecutions SELECT account, ?, slot, batchIndex, serviceParameters, onBehalf, nextCheckTime, initialTime, bestTime, broadcastTime, hash, maxFeePerGasAuthorized, helpedForUpToGasPrice, debtAssigned, isVoidTransaction, retries, lastError, expiryTime, finalized, broadcaster, nonce, transactionParametersUsed, transactionData, claimedBy, claimExpiresAt FROM BroadcastedExecutions WHERE chainId = ?`,
		args: [OTHER_CHAIN_ID, CHAIN_ID],
	});
	await server.db.execute({
		sql: `INSERT INTO Broadcasters (address, chainId, nextNonce, debt_18, debt_0) VALUES (?, ?, 7, '0', '0')`,
		args: [`0x${'cc'.repeat(20)}`, OTHER_CHAIN_ID],
	});
	await server.db.execute({sql: `INSERT INTO ChainConfigurations (chainId) VALUES (?)`, args: [OTHER_CHAIN_ID]});
	await server.db.execute({sql: `INSERT OR IGNORE INTO ChainConfigurations (chainId) VALUES (?)`, args: [CHAIN_ID]});
}

describe('forgetChain', () => {
	it('deletes every row of one chain id, in every table, and keeps the other chains', async () => {
		await scheduleAndBroadcast('slot-1');
		await rowsOnAnotherChain();
		for (const table of TABLES) {
			expect(await count(table, CHAIN_ID), `${table} on ${CHAIN_ID} before`).toBeGreaterThan(0);
			expect(await count(table, OTHER_CHAIN_ID), `${table} on ${OTHER_CHAIN_ID} before`).toBeGreaterThan(0);
		}

		const db = new RemoteLibSQL(server.db);
		await new RemoteSQLExecutorStorage(db).forgetChain(CHAIN_ID);
		await new RemoteSQLSchedulerStorage(db).forgetChain(CHAIN_ID);

		for (const table of TABLES) {
			expect(await count(table, CHAIN_ID), `${table} on ${CHAIN_ID} after`).toBe(0);
			expect(await count(table, OTHER_CHAIN_ID), `${table} on ${OTHER_CHAIN_ID} after`).toBeGreaterThan(0);
		}
	});

	it('lets a chain start again from nonce 0 once forgotten', async () => {
		await scheduleAndBroadcast('slot-1');
		const before = await server.db.execute({
			sql: `SELECT nextNonce FROM Broadcasters WHERE chainId = ?`,
			args: [CHAIN_ID],
		});
		expect(Number(before.rows[0].nextNonce)).toBeGreaterThan(0);

		const db = new RemoteLibSQL(server.db);
		await new RemoteSQLExecutorStorage(db).forgetChain(CHAIN_ID);
		await new RemoteSQLSchedulerStorage(db).forgetChain(CHAIN_ID);

		// the mock node still reports nonce 0 for the broadcaster: the next broadcast signs with it
		await scheduleAndBroadcast('slot-2');
		const after = await server.db.execute({
			sql: `SELECT nonce FROM BroadcastedExecutions WHERE chainId = ?`,
			args: [CHAIN_ID],
		});
		expect(after.rows.map((r) => Number(r.nonce))).toEqual([0]);
	});
});
