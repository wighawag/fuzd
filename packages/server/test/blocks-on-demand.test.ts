import {afterEach, describe, expect, it, vi} from 'vitest';
import {EthereumChainProtocol} from '@fuzd/chain-protocol/ethereum';
import {privateKeyToAccount} from 'viem/accounts';
import {keccak256, toHex} from 'viem';
import {CHAIN_ID, createTestServer, type TestServer} from './utils/server.js';

// A chain that makes a block only when a transaction waits for one: its last block may be minutes
// old, and says nothing of what time it is. What is scheduled on it must still be sent in time.

const RPC = 'http://fuzd-test-rpc.invalid/#finality=1&worstCaseBlockTime=2';

let server: TestServer | undefined;
afterEach(() => {
	vi.useRealTimers();
	server?.close();
	server = undefined;
});

/** Schedule an execution due in 2 s on a chain whose last block is 290 s old, and process it once due. */
async function processOnceDue(chain: string) {
	const s = (server = await createTestServer({[`CHAIN_${CHAIN_ID}`]: chain}));
	s.chain.advanceTime(-290);
	const wallet = privateKeyToAccount(keccak256(toHex('reveal')));
	const {json: remote} = await s.getJSON(`/api/execution/remoteAccount/${CHAIN_ID}/${wallet.address}`);
	const scheduledTime = Math.floor(Date.now() / 1000) + 2;
	const {json} = await s.postSigned('/api/scheduling/scheduleExecution', wallet, {
		type: 'clear',
		chainId: CHAIN_ID,
		slot: 'reveal',
		timing: {type: 'fixed-time', scheduledTime},
		executions: [
			{
				chainId: CHAIN_ID,
				transaction: {type: '0x2', gas: '0x5208', to: remote.account.address},
				maxFeePerGasAuthorized: '0x10',
			},
		],
		executionServiceParameters: remote.account.serviceParameters,
	});
	expect(json).toMatchObject({success: true});
	vi.useFakeTimers({toFake: ['Date'], now: (scheduledTime + 1) * 1000});
	const processed = await s.getJSON('/internal/processQueue', {headers: s.adminHeaders});
	expect(processed.status).toBe(200);
	return {
		scheduledTime,
		sent: s.chain.sent.length,
		estimates: s.rpc.calls.filter((v) => v.method === 'eth_estimateGas').map((v) => v.params),
	};
}

describe('a chain that makes blocks only on demand', () => {
	it('is sent what is due by the clock, estimated as of now', async () => {
		const {sent, estimates, scheduledTime} = await processOnceDue(`${RPC}&blocksOnDemand=true`);
		expect(sent).toBe(1);
		expect(estimates).toEqual([[expect.anything(), 'latest', {}, {time: `0x${scheduledTime.toString(16)}`}]]);
	});

	it('any other goes by its last block', async () => {
		expect((await processOnceDue(RPC)).sent).toBe(0);
	});

	it('is told so by true or false alone', async () => {
		await expect(processOnceDue(`${RPC}&blocksOnDemand=yes`)).rejects.toThrow();
	});
});

describe("the ethereum protocol's time", () => {
	const NOW = 1_900_000_000;
	const protocol = (blockTimestamp: number, blocksOnDemand?: boolean) => {
		vi.useFakeTimers({toFake: ['Date'], now: NOW * 1000});
		const asked: {method: string; params?: any}[] = [];
		const rpc = {
			async request(args: {method: string; params?: any}) {
				asked.push(args);
				return args.method === 'eth_estimateGas' ? '0x5208' : {timestamp: `0x${blockTimestamp.toString(16)}`};
			},
		};
		return {
			asked,
			chain: new EthereumChainProtocol(rpc as any, {expectedFinality: 1, worstCaseBlockTime: 2, blocksOnDemand}),
		};
	};

	it('is its last block’s, and an estimate is asked as it always was', async () => {
		const {chain, asked} = protocol(NOW - 290);
		expect(await chain.getTimestamp()).toBe(NOW - 290);
		asked.length = 0;
		await chain._estimateGasNeeded({to: '0x01'});
		expect(asked).toEqual([{method: 'eth_estimateGas', params: [{to: '0x01'}]}]);
	});

	it('is the clock’s, a second behind, where blocks are made on demand', async () => {
		expect(await protocol(NOW - 290, true).chain.getTimestamp()).toBe(NOW - 1);
	});

	it('is never before the last block, whatever the clock says', async () => {
		expect(await protocol(NOW + 60, true).chain.getTimestamp()).toBe(NOW + 60);
	});
});
