/**
 * A chain given by its RPC URL alone (`--chain <url>`, or `CHAIN_FROM_NODE`): fuzd reads its id from the
 * node, waits for a node that is not up yet, and follows the node when it is replaced (a new id, or the
 * same id with a new genesis), forgetting what it held for the old chain. Against real anvil nodes, on
 * the two ports FUZD_TEST_ANVIL_PORTS gives (comma separated), or two free ones.
 */
import {spawn, type ChildProcess} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createClient} from '@libsql/client';
import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';

const packageDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(packageDir, 'dist', 'cli.js');

const MNEMONIC = 'test test test test test test test test test test test junk';
const ACCOUNT = '0x19e7e376e7c213b7e7e7e46cc70a5dd086daff2a';
let ANVIL_PORT: number;
let OTHER_ANVIL_PORT: number;
const DEV_ID = '313370000000001';
const OTHER_ID = '313370000000002';

async function freePort(exclude: number[] = []): Promise<number> {
	const port = await new Promise<number>((resolve, reject) => {
		const server = net.createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const {port} = server.address() as net.AddressInfo;
			server.close(() => resolve(port));
		});
	});
	return exclude.includes(port) ? freePort(exclude) : port;
}

function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (
			!key.startsWith('CHAIN_') &&
			![
				'DB',
				'HD_MNEMONIC',
				'TOKEN_ADMIN',
				'TIME_LOCK_DECRYPTION',
				'PAYMENT_ACCOUNT',
				'CONTRACT_TIMESTAMP',
				'DEV',
			].includes(key)
		) {
			env[key] = value;
		}
	}
	return {...env, ...extra};
}

/** a child in its own process group, stopped as a whole */
async function stopChild(child: ChildProcess | undefined) {
	if (!child || child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((r) => child.once('exit', r));
	process.kill(-child.pid!, 'SIGTERM');
	await exited;
}

async function waitFor<T>(what: string, check: () => Promise<T | undefined>, timeoutMs = 20000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let lastError: unknown;
	while (Date.now() < deadline) {
		try {
			const value = await check();
			if (value !== undefined) return value;
		} catch (err) {
			lastError = err;
		}
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error(`timed out waiting for ${what}${lastError ? `: ${lastError}` : ''}`);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fuzd-cli-follow-'));
const anvils = new Map<number, ChildProcess>();
let fuzd: {child: ChildProcess; base: string; output: () => string} | undefined;

async function rpcCall(port: number, method: string, params: unknown[] = []) {
	const response = await fetch(`http://127.0.0.1:${port}`, {
		method: 'POST',
		headers: {'content-type': 'application/json', connection: 'close'},
		body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
		signal: AbortSignal.timeout(2000),
	});
	return ((await response.json()) as any).result;
}

/** an anvil node on `port`: its id, and its genesis fixed by `timestamp` (same timestamp, same genesis) */
async function startAnvil(port: number, chainId: string, timestamp: number) {
	await stopAnvil(port);
	const child = spawn('anvil', ['--port', String(port), '--chain-id', chainId, '--timestamp', String(timestamp)], {
		stdio: 'ignore',
		detached: true,
	});
	anvils.set(port, child);
	await waitFor(`anvil on ${port}`, async () => ((await rpcCall(port, 'eth_chainId')) ? true : undefined));
}

async function stopAnvil(port: number) {
	await stopChild(anvils.get(port));
	anvils.delete(port);
}

/** start fuzd; resolves once its port answers (it opens only once the followed node's id is known) */
async function startFuzd(args: string[], env: Record<string, string> = {}, timeoutMs = 20000) {
	const port = await freePort([ANVIL_PORT, OTHER_ANVIL_PORT]);
	let out = '';
	const child = spawn(
		'node',
		[cli, '--port', String(port), '--process-interval', '0', '--mnemonic', MNEMONIC, ...args],
		{
			cwd: scratch,
			env: cleanEnv(env),
			stdio: ['ignore', 'pipe', 'pipe'],
			detached: true,
		},
	);
	child.stdout!.on('data', (d) => (out += d));
	child.stderr!.on('data', (d) => (out += d));
	fuzd = {child, base: `http://127.0.0.1:${port}`, output: () => out};
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`fuzd exited with ${child.exitCode}: ${out}`);
		try {
			const response = await fetch(`${fuzd.base}/`, {
				headers: {connection: 'close'},
				signal: AbortSignal.timeout(1000),
			});
			await response.arrayBuffer();
			return fuzd;
		} catch {
			await new Promise((r) => setTimeout(r, 100));
		}
	}
	throw new Error(`fuzd did not start: ${out}`);
}

async function serves(chainId: string): Promise<boolean> {
	const response = await fetch(`${fuzd!.base}/api/execution/remoteAccount/${chainId}/${ACCOUNT}`, {
		headers: {connection: 'close'},
		signal: AbortSignal.timeout(5000),
	});
	return ((await response.json()) as any).success === true;
}

beforeAll(async () => {
	expect(fs.existsSync(cli), `${cli} is missing, run \`pnpm build\` first`).toBe(true);
	const anvil = spawn('anvil', ['--version'], {stdio: 'ignore'});
	const found = await new Promise<boolean>((resolve) => {
		anvil.once('error', () => resolve(false));
		anvil.once('exit', (code) => resolve(code === 0));
	});
	expect(found, 'these tests need anvil (foundry) on PATH').toBe(true);
	const ports = process.env.FUZD_TEST_ANVIL_PORTS?.split(',').map(Number);
	[ANVIL_PORT, OTHER_ANVIL_PORT] = ports?.length === 2 ? ports : [await freePort(), await freePort()];
	if (OTHER_ANVIL_PORT === ANVIL_PORT) OTHER_ANVIL_PORT = await freePort([ANVIL_PORT]);
});
afterEach(async () => {
	await stopChild(fuzd?.child);
	fuzd = undefined;
	for (const port of [...anvils.keys()]) await stopAnvil(port);
});
afterAll(() => {
	fs.rmSync(scratch, {recursive: true, force: true});
});

describe('a chain given by its RPC URL alone', () => {
	it('serves the id the node reports, and only that one', async () => {
		await startAnvil(ANVIL_PORT, DEV_ID, 1000);
		await startFuzd(['--chain', `http://127.0.0.1:${ANVIL_PORT}#finality=1&worstCaseBlockTime=2`]);
		expect(await serves(DEV_ID)).toBe(true);
		expect(await serves('31337')).toBe(false);
		expect(fuzd!.output()).toContain(`chain ${DEV_ID}`);
	});

	it('takes it from CHAIN_FROM_NODE too, the flag winning over it', async () => {
		await startAnvil(ANVIL_PORT, DEV_ID, 1000);
		await startAnvil(OTHER_ANVIL_PORT, OTHER_ID, 1000);
		await startFuzd([], {CHAIN_FROM_NODE: `http://127.0.0.1:${ANVIL_PORT}`});
		expect(await serves(DEV_ID)).toBe(true);
		await stopChild(fuzd!.child);

		await startFuzd(['--chain', `http://127.0.0.1:${OTHER_ANVIL_PORT}`], {
			CHAIN_FROM_NODE: `http://127.0.0.1:${ANVIL_PORT}`,
		});
		expect(await serves(OTHER_ID)).toBe(true);
		expect(await serves(DEV_ID)).toBe(false);
	}, 60000);

	it('keeps <id>=<url> chains beside it, an explicit line for the same id winning', async () => {
		await startAnvil(ANVIL_PORT, DEV_ID, 1000);
		await startFuzd([
			'--chain',
			`http://127.0.0.1:${ANVIL_PORT}`,
			'--chain',
			`8453=http://127.0.0.1:${OTHER_ANVIL_PORT}`,
			'--chain',
			`${DEV_ID}=http://127.0.0.1:${OTHER_ANVIL_PORT}`,
		]);
		expect(await serves(DEV_ID)).toBe(true);
		expect(await serves('8453')).toBe(true);
		expect(fuzd!.output()).toContain(`chain ${DEV_ID} is configured explicitly`);
	});

	it('waits for a node that is not up yet, and opens its port once it knows the id', async () => {
		let opened = false;
		const starting = startFuzd(['--chain', `http://127.0.0.1:${ANVIL_PORT}`], {}, 30000);
		starting.then(() => (opened = true)).catch(() => {});
		await new Promise((r) => setTimeout(r, 2000));
		expect(fuzd!.child.exitCode).toBe(null);
		expect(opened).toBe(false);
		await expect(fetch(`${fuzd!.base}/`, {headers: {connection: 'close'}})).rejects.toThrow();
		expect(fuzd!.output()).toContain('waiting for the node');
		await startAnvil(ANVIL_PORT, DEV_ID, 1000);
		await starting;
		expect(await serves(DEV_ID)).toBe(true);
	}, 40000);

	it('follows the node when it is replaced by one with another id', async () => {
		await startAnvil(ANVIL_PORT, DEV_ID, 1000);
		await startFuzd(['--chain', `http://127.0.0.1:${ANVIL_PORT}`]);
		expect(await serves(DEV_ID)).toBe(true);

		await startAnvil(ANVIL_PORT, OTHER_ID, 1000);
		await waitFor(`fuzd to serve ${OTHER_ID}`, async () => ((await serves(OTHER_ID)) ? true : undefined));
		expect(await serves(DEV_ID)).toBe(false);
	}, 40000);

	it('forgets the old chain on a new genesis with the same id, and keeps everything on the same chain restarted', async () => {
		const dbFile = path.join(scratch, `follow-${Date.now()}.db`);
		await startAnvil(ANVIL_PORT, DEV_ID, 1000);
		// a file database nobody set up: fuzd sets it up at start
		// with its processing running, which the switch stops and starts again
		await startFuzd(['--chain', `http://127.0.0.1:${ANVIL_PORT}`, '--db', `file:${dbFile}`, '--process-interval', '1']);
		expect(await serves(DEV_ID)).toBe(true);

		const db = createClient({url: `file:${dbFile}`});
		try {
			const broadcasters = async () =>
				Number(
					(await db.execute({sql: 'SELECT COUNT(*) AS n FROM Broadcasters WHERE chainId = ?', args: [DEV_ID]})).rows[0]
						.n,
				);
			// a broadcaster nonce on the chain, as a broadcast leaves it
			await db.execute({
				sql: `INSERT INTO Broadcasters (address, chainId, nextNonce, debt_18, debt_0) VALUES (?, ?, 5, '0', '0')`,
				args: [`0x${'cc'.repeat(20)}`, DEV_ID],
			});

			// the same chain restarted (same id, same genesis): nothing is forgotten
			await startAnvil(ANVIL_PORT, DEV_ID, 1000);
			await new Promise((r) => setTimeout(r, 5000));
			expect(await broadcasters()).toBe(1);
			expect(await serves(DEV_ID)).toBe(true);

			// a new chain on the same id (a new genesis): its nonce would be from the future, so it goes
			await startAnvil(ANVIL_PORT, DEV_ID, 2000);
			await waitFor('the old chain to be forgotten', async () => ((await broadcasters()) === 0 ? true : undefined));
			expect(await serves(DEV_ID)).toBe(true);
			expect(fuzd!.output()).toContain('forgetting');
			// the processing was stopped for the switch and runs on after it, without errors
			await new Promise((r) => setTimeout(r, 2500));
			expect(fuzd!.output()).not.toMatch(/failed|could not forget/);
			expect(fuzd!.child.exitCode).toBe(null);
		} finally {
			db.close();
		}
	}, 60000);

	it('refuses two chains given by URL alone, a CHAIN_FROM_NODE that is not a url, and a starknet one', async () => {
		await expect(
			startFuzd(['--chain', `http://127.0.0.1:${ANVIL_PORT}`, '--chain', `http://127.0.0.1:${OTHER_ANVIL_PORT}`]),
		).rejects.toThrow(/exited/);
		await expect(startFuzd([], {CHAIN_FROM_NODE: '127.0.0.1:8545'})).rejects.toThrow(/exited/);
		await expect(startFuzd(['--chain', `ws://127.0.0.1:${ANVIL_PORT}`])).rejects.toThrow(/exited/);
		await expect(startFuzd(['--chain', `http://127.0.0.1:${ANVIL_PORT}#finality=1&protocol=starknet`])).rejects.toThrow(
			/exited/,
		);
	});
});
