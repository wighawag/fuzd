#!/usr/bin/env node
import 'named-logs-context';
import {createServer, createProcessingLoop, RemoteSQLExecutorStorage, RemoteSQLSchedulerStorage} from '@fuzd/server';
import {serve} from '@hono/node-server';
import {RemoteLibSQL} from 'remote-sql-libsql';
import {createClient} from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import {Command, InvalidArgumentError} from 'commander';
import {loadCliEnv} from './env.js';

const __dirname = import.meta.dirname;

// the env (and `.env` files) still configure everything; a flag overrides its variable
try {
	loadCliEnv();
} catch (err) {
	// an env file ldenv refuses: its message names the file and the line
	console.error(`fuzd: ${(err as Error).message}`);
	process.exit(1);
}

type Env = Record<string, string | undefined> & {
	DB: string;
};

type ChainOptions = {
	/** `<chainId>=<rpc>` entries, by id */
	configured: Record<string, string>;
	/** the one chain given by its rpc alone, whose id is read from the node */
	fromNode?: string;
};

/** an http(s) url: a chain given by its rpc alone (its identity is read with a JSON-RPC POST) */
const URL_WITH_SCHEME = /^https?:\/\//i;

/**
 * `<chainId>=<rpc>`, or `<rpc>` alone (the id read from the node), the rpc keeping its
 * `#finality=..&worstCaseBlockTime=..&protocol=..` suffix.
 */
function parseChain(value: string, previous: ChainOptions = {configured: {}}): ChainOptions {
	const explicit = /^([0-9]+)=(.+)$/s.exec(value);
	if (explicit) {
		return {...previous, configured: {...previous.configured, [explicit[1]]: explicit[2]}};
	}
	if (URL_WITH_SCHEME.test(value)) {
		if (previous.fromNode !== undefined) {
			throw new InvalidArgumentError(
				`only one chain may be given by its rpc alone, got "${previous.fromNode}" and "${value}"`,
			);
		}
		return {...previous, fromNode: value};
	}
	throw new InvalidArgumentError(
		`expected <chainId>=<rpc> or an http(s) <rpc> alone, e.g. 31337=http://127.0.0.1:8555 or http://127.0.0.1:8555, got "${value}"`,
	);
}

/** A chain identity: its id and block 0's hash. A dev node restarted fresh on the same id has a new one. */
type ChainIdentity = {chainId: string; genesisHash: string};

async function readChainIdentity(rpc: string): Promise<ChainIdentity> {
	const url = rpc.split('#')[0];
	const call = async (method: string, params: unknown[]) => {
		const response = await fetch(url, {
			method: 'POST',
			headers: {'content-type': 'application/json'},
			body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
			signal: AbortSignal.timeout(5000),
		});
		const json = (await response.json()) as {result?: any; error?: {message?: string}};
		if (json.error || json.result === undefined || json.result === null) {
			throw new Error(`${method} failed: ${json.error?.message || 'no result'}`);
		}
		return json.result;
	};
	const chainId = BigInt(await call('eth_chainId', [])).toString();
	const genesis = await call('eth_getBlockByNumber', ['0x0', false]);
	if (typeof genesis.hash !== 'string') {
		throw new Error(`block 0 has no hash`);
	}
	return {chainId, genesisHash: genesis.hash.toLowerCase()};
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** how often a chain given by its rpc alone is checked for a replaced node */
const FOLLOW_CHECK_INTERVAL_MS = 2000;

function parseBoolean(value: string): 'true' | 'false' {
	if (value !== 'true' && value !== 'false') {
		throw new InvalidArgumentError(`expected true or false, got "${value}"`);
	}
	return value;
}

async function main() {
	const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf-8'));
	const program = new Command();

	program
		.name('fuzd')
		.version(pkg.version)
		.usage(`[--port 3000] [--db :memory:] --chain <chainId>=<rpc>|<rpc> [--chain ...] --mnemonic <mnemonic>`)
		.description(
			'run fuzd-server as a node process. Every option falls back to its environment variable (in brackets), which `.env` files may set.',
		)
		.option('-p, --port <port>', 'port to listen on', '3000')
		.option('-d, --db <url>', 'libsql database url: :memory:, file:<path> (both set up at start) or a remote one [DB]')
		.option(
			'-c, --chain <chainId=rpc|rpc>',
			'a chain to serve, repeatable: <chainId>=<rpc>, with an optional #finality=<blocks>&worstCaseBlockTime=<seconds>&protocol=<ethereum|starknet> suffix [CHAIN_<chainId>]; or, for one ethereum chain, <rpc> alone: its id is read from the node, which fuzd waits for at start and follows when it is replaced, forgetting what it held for the old chain [CHAIN_FROM_NODE]',
			parseChain,
		)
		.option('-m, --mnemonic <mnemonic>', 'mnemonic the remote accounts are derived from [HD_MNEMONIC]')
		.option('--admin-token <token>', 'password of the admin routes (user "admin") [TOKEN_ADMIN]')
		.option(
			'--time-lock-decryption <true|false>',
			'decrypt time-locked executions with drand (mainnet) [TIME_LOCK_DECRYPTION, default true]',
			parseBoolean,
		)
		.option(
			'--payment-account <address>',
			'account whose remote account covers a gas price above what an execution authorised [PAYMENT_ACCOUNT]',
		)
		.option(
			'--contract-timestamp <address>',
			'contract the chain time is read from, instead of the latest block [CONTRACT_TIMESTAMP]',
		)
		.option('--dev', 'enable the development routes, like /admin/setChainOverride [DEV=true]')
		.option(
			'-i, --process-interval <seconds>',
			'seconds between two runs of processQueue/processTransactions/checkScheduledExecutionStatus when the previous one found nothing more to do (they run back to back during a burst), 0 to disable',
			'1',
		);

	program.parse(process.argv);

	type Options = {
		port: string;
		db?: string;
		chain?: ChainOptions;
		mnemonic?: string;
		adminToken?: string;
		timeLockDecryption?: 'true' | 'false';
		paymentAccount?: string;
		contractTimestamp?: string;
		dev?: boolean;
		processInterval: string;
	};

	const options: Options = program.opts();
	const port = parseInt(options.port);
	const processInterval = parseInt(options.processInterval);
	if (isNaN(port) || isNaN(processInterval)) {
		program.error(`--port and --process-interval take a number`);
	}

	const fromFlags: Record<string, string | undefined> = {
		DB: options.db,
		HD_MNEMONIC: options.mnemonic,
		TOKEN_ADMIN: options.adminToken,
		TIME_LOCK_DECRYPTION: options.timeLockDecryption,
		PAYMENT_ACCOUNT: options.paymentAccount,
		CONTRACT_TIMESTAMP: options.contractTimestamp,
		DEV: options.dev ? 'true' : undefined,
	};
	for (const [chainId, rpc] of Object.entries(options.chain?.configured || {})) {
		fromFlags[`CHAIN_${chainId}`] = rpc;
	}
	const env: Env = {DB: ':memory:', ...process.env};
	for (const [key, value] of Object.entries(fromFlags)) {
		if (value !== undefined) {
			env[key] = value;
		}
	}
	// not a CHAIN_<chainId> entry: the server would read it as a chain named FROM_NODE
	const chainFromNode = options.chain?.fromNode ?? (env.CHAIN_FROM_NODE || undefined);
	delete env.CHAIN_FROM_NODE;
	if (chainFromNode !== undefined) {
		if (!URL_WITH_SCHEME.test(chainFromNode)) {
			program.error(`CHAIN_FROM_NODE expects an http(s) rpc url, got "${chainFromNode}"`);
		}
		if (/[#&]protocol=(?!ethereum(&|$))/.test(chainFromNode)) {
			program.error(`a chain given by its rpc alone is an ethereum chain, got "${chainFromNode}"`);
		}
	}
	// the chains configured with their id: one of them wins over the node's id if they are the same
	const configuredChainKeys = new Set(Object.keys(env).filter((v) => v.startsWith('CHAIN_')));

	const dbURL = env.DB;
	const client = createClient({
		url: dbURL,
	});
	const remoteSQL = new RemoteLibSQL(client);
	const executorStorage = new RemoteSQLExecutorStorage(remoteSQL);
	const schedulerStorage = new RemoteSQLSchedulerStorage(remoteSQL);

	const app = createServer<Env>({
		getDB: (c) => remoteSQL,
		getEnv: (c) => env,
	});

	// a local database (in memory, or a file) is set up at start; the setup is idempotent. A remote one
	// is set up through /admin/setup by its operator
	if (dbURL === ':memory:' || dbURL.startsWith('file:')) {
		console.log(`executing setup...`);
		try {
			await executorStorage.setup();
			await schedulerStorage.setup();
		} catch (err) {
			console.error(`setup failed: ${err}`);
			process.exit(1);
		}
	}

	// the chain given by its rpc alone: served under the id its node reports, once the node answers
	let followed: {identity: ChainIdentity; key?: string} | undefined;
	function follow(identity: ChainIdentity) {
		const key = `CHAIN_${identity.chainId}`;
		if (configuredChainKeys.has(key)) {
			console.log(
				`chain ${identity.chainId} is configured explicitly: serving that configuration, not the node at ${chainFromNode}`,
			);
			followed = {identity};
		} else {
			env[key] = chainFromNode;
			followed = {identity, key};
			console.log(
				`following the node at ${chainFromNode}: chain ${identity.chainId} (block 0 ${identity.genesisHash})`,
			);
		}
	}
	if (chainFromNode !== undefined) {
		let waitingSince: number | undefined;
		while (!followed) {
			try {
				follow(await readChainIdentity(chainFromNode));
			} catch (err) {
				const now = Date.now();
				if (waitingSince === undefined || now - waitingSince >= 10000) {
					console.log(`waiting for the node at ${chainFromNode} (${err})...`);
					waitingSince = now;
				}
				await sleep(1000);
			}
		}
	}

	// each action runs again only once its previous run is over, at once while its runs stop on their
	// budget (a burst is due), else every --process-interval. Several processes on one database are
	// safe: each run claims what it processes (docs/adr/0004-claim-due-items-with-a-lease.md)
	const startProcessing = () =>
		processInterval > 0
			? createProcessingLoop(app, {
					intervalMs: processInterval * 1000,
					onError: (action, err) => console.error(`${action} failed: ${err}`),
				})
			: undefined;
	let processing = startProcessing();

	serve({
		fetch: app.fetch,
		port,
	});

	const chains = Object.keys(env)
		.filter((v) => v.startsWith('CHAIN_'))
		.map((v) => v.slice(6));
	console.log(
		`Server is running on http://localhost:${port} (db: ${dbURL}, chains: ${chains.length ? chains.join(', ') : 'none'})`,
	);

	// the node behind the rpc may be replaced while fuzd runs (a dev node restarted: a new id, or the
	// same id with a new genesis). What fuzd holds for the old chain would then be wrong (its broadcaster
	// nonces are ahead of the new chain's), so the processing stops, the old chain is forgotten, and the
	// new one is served. A node that does not answer (restarting) changes nothing.
	if (chainFromNode !== undefined) {
		let unreachable = false;
		// a switch that could not forget the old chain: serving nothing until a check completes it
		let switching = false;
		while (true) {
			await sleep(FOLLOW_CHECK_INTERVAL_MS);
			let identity: ChainIdentity;
			try {
				identity = await readChainIdentity(chainFromNode);
			} catch (err) {
				if (!unreachable) {
					console.log(
						`the node at ${chainFromNode} does not answer (${err}), still serving chain ${followed!.identity.chainId}`,
					);
					unreachable = true;
				}
				continue;
			}
			unreachable = false;
			const previous = followed!;
			if (
				!switching &&
				identity.chainId === previous.identity.chainId &&
				identity.genesisHash === previous.identity.genesisHash
			) {
				continue;
			}
			console.log(
				`the node at ${chainFromNode} is now chain ${identity.chainId} (block 0 ${identity.genesisHash}), it was chain ${previous.identity.chainId} (block 0 ${previous.identity.genesisHash})`,
			);
			// new requests for the old id are refused from here on; one already past its chain lookup may
			// still write a row for it after the forget below (a short window, accepted for a dev chain)
			if (previous.key) {
				delete env[previous.key];
			}
			await processing?.stop();
			processing = undefined;
			if (previous.key) {
				console.log(`forgetting chain ${previous.identity.chainId}`);
				try {
					await executorStorage.forgetChain(previous.identity.chainId);
					await schedulerStorage.forgetChain(previous.identity.chainId);
				} catch (err) {
					// serving the new chain with the old one's nonces is what this avoids: serve nothing and
					// process nothing until the next check forgets it
					console.error(`could not forget chain ${previous.identity.chainId}, trying again: ${err}`);
					switching = true;
					continue;
				}
			}
			switching = false;
			follow(identity);
			processing = startProcessing();
		}
	}
}
main();
