import {MiddlewareHandler} from 'hono/types';
import {ServerOptions} from './types.js';
import {ExecutorBackend, ExecutorStorage, createExecutor} from '@fuzd/executor';
import {Scheduler, SchedulerBackend, SchedulerConfig, SchedulerStorage, createScheduler} from '@fuzd/scheduler';
import {ETHAccount, initAccountFromHD} from 'remote-account';
import {ExecutionSubmission, Executor, IntegerString, ProcessingBudget, String0x} from '@fuzd/common';
import {mnemonicToSeedSync} from '@scure/bip39';
import {HDKey} from '@scure/bip32';
import {initDecrypter, mainnetClient} from '@fuzd/tlock-decrypter';
import {RemoteSQLExecutorStorage} from './storage/RemoteSQLExecutorStorage.js';
import {RemoteSQLSchedulerStorage} from './storage/RemoteSQLSchedulerStorage.js';
import {EthereumChainProtocol} from '@fuzd/chain-protocol/ethereum';
import {ChainProtocols, TransactionDataTypes} from '@fuzd/chain-protocol';
import {StarknetChainProtocol} from '@fuzd/chain-protocol/starknet';
import {String0xSchema} from './schemas/primitives.js';

const defaultPath = "m/44'/60'/0'/0/0";

// used to be hono Bindings but its type is now `object` which break compilation here
type Bindings = Record<string, any>;

export type SetupOptions<Env extends Bindings = Record<string, any>> = {
	serverOptions: ServerOptions<Env>;
};

type MyChainProtocols = EthereumChainProtocol | StarknetChainProtocol;

export type MyTransactionData = TransactionDataTypes<MyChainProtocols>;

export type Config = {
	executor: Executor<MyTransactionData> & ExecutorBackend;
	scheduler: Scheduler<MyTransactionData> & SchedulerBackend;
	executorStorage: ExecutorStorage<MyTransactionData>;
	schedulerStorage: SchedulerStorage<MyTransactionData>;
	account: ReturnType<typeof initAccountFromHD>;
	paymentAccount?: String0x;
	chainProtocols: ChainProtocols<MyChainProtocols>;
	contractTimestampAddress?: String0x;
	getTimeDiff(chainId: IntegerString): Promise<number>;
};

declare module 'hono' {
	interface ContextVariableMap {
		config: Config;
	}
}

type ServerAccount = ReturnType<typeof initAccountFromHD>;

// The server account derived from a mnemonic (PBKDF2 with 2048 rounds, then the HD path): most of
// the CPU of a request when done each time, so done once per mnemonic, per isolate or process.
// Filled lazily, in a request: nothing is computed at global scope (a Worker refuses to deploy
// with random values generated there). Keyed by the mnemonic, so a changed mnemonic derives anew.
const serverAccounts = new Map<string, ServerAccount>();

function getServerAccount(mnemonic: string): ServerAccount {
	let account = serverAccounts.get(mnemonic);
	if (!account) {
		const seed = mnemonicToSeedSync(mnemonic);
		const masterKey = HDKey.fromMasterSeed(seed);
		const accountHDKey = masterKey.derive(defaultPath);
		account = initAccountFromHD(accountHDKey);
		serverAccounts.set(mnemonic, account);
	}
	return account;
}

// The default drand client, made once (lazily, in a request): it caches the chain info it fetches,
// so a new one per request fetched that info again before each run's first decryption.
let defaultDrandClient: ReturnType<typeof mainnetClient> | undefined;
function getDefaultDrandClient() {
	return (defaultDrandClient ??= mainnetClient());
}

const chainOverrides: Record<string, string> = {};

export function setChainOverride(chainId: IntegerString, override: string) {
	chainOverrides[`CHAIN_${chainId}`] = override;
}

function assignChainProtocols(
	env: Record<string, string>,
	chainProtocols: ChainProtocols<MyChainProtocols>,
	contractTimestamp: `0x${string}`,
) {
	const envKeys = Object.keys(env);
	for (const envKey of envKeys) {
		// TODO use DEFAULT_ETHEREUM_NODE?
		/*
		{
			"type": "alchemy",
			"version": 2,
			"uri": "https://{chainName}.g.alchemy.com/v2/<api-key>#finality=12&worstCaseBlockTime=15"
		}
		*/
		// would need to consider ethereum as default
		// then we make a request to see if it works, if not reject request,
		// should be for most request but at least for writable ones
		if (envKey.startsWith('CHAIN_')) {
			const chainId = envKey.substring(6) as IntegerString;
			const chainString = env[envKey as `CHAIN_${IntegerString}`] as string;
			const [nodeURL, paramsString] = chainString.split('#');

			let protocol: 'ethereum' | 'starknet' = 'ethereum';
			let finality = 12;
			let worstCaseBlockTime = 15;
			let blocksOnDemand = false;
			if (paramsString) {
				const paramsSplits = paramsString.split('&');
				for (const split of paramsSplits) {
					const [key, value] = split.split('=');
					if (value) {
						if (key === 'finality') {
							const intValue = parseInt(value);
							if (!isNaN(intValue)) {
								finality = intValue;
							}
						} else if (key === 'worstCaseBlockTime') {
							const intValue = parseInt(value);
							if (!isNaN(intValue)) {
								worstCaseBlockTime = intValue;
							}
						} else if (key === 'blocksOnDemand') {
							if (value !== 'true' && value !== 'false') {
								throw new Error(`invalid blocksOnDemand: ${value} (true or false)`);
							}
							blocksOnDemand = value === 'true';
						} else if (key === 'protocol') {
							if (value === 'starknet' || value === 'ethereum') {
								protocol = value;
							} else {
								throw new Error(`invlaid protocol: ${value}`);
							}
						}
					}
				}
			}
			if (protocol === 'ethereum') {
				chainProtocols[chainId] = new EthereumChainProtocol(nodeURL, {
					expectedFinality: finality,
					worstCaseBlockTime,
					contractTimestamp,
					blocksOnDemand,
				});
			} else {
				chainProtocols[chainId] = new StarknetChainProtocol(nodeURL, {
					expectedFinality: finality,
					worstCaseBlockTime,
					accountContractClassHash: '0x', // TODO
					tokenContractAddress: '0x', // TODO
				});
			}
		}
	}
}

/**
 * The processing budget of each processQueue / processTransactions run, from the env. Unset or
 * invalid values keep the defaults (`DEFAULT_PROCESSING_BUDGET`, sized for a Cloudflare cron).
 */
function processingBudgetFromEnv(env: Record<string, unknown>): Partial<ProcessingBudget> {
	const read = (name: string) => {
		const value = env[name];
		return typeof value === 'string' && value !== '' ? Number(value) : undefined;
	};
	return {
		batchSize: read('PROCESSING_BATCH_SIZE'),
		concurrency: read('PROCESSING_CONCURRENCY'),
		maxItemsPerRun: read('PROCESSING_MAX_ITEMS_PER_RUN'),
		maxDurationPerRunMs: read('PROCESSING_MAX_DURATION_MS'),
		leaseDurationMs: read('PROCESSING_LEASE_DURATION_MS'),
	};
}

/** How many broadcast executions one checkScheduledExecutionStatus run looks at per chain (STATUS_CHECK_MAX_PER_RUN). */
function statusChecksPerRunFromEnv(env: Record<string, unknown>): number {
	const value = Number(env.STATUS_CHECK_MAX_PER_RUN);
	// a few statements per batch of executions: 1000 stays far below D1's 1000 queries per invocation
	return Number.isInteger(value) && value > 0 ? value : 1000;
}

export function setup<Env extends Bindings = Bindings>(options: SetupOptions<Env>): MiddlewareHandler {
	const {getDB, getEnv, getDrandClient} = options.serverOptions;

	return async (c, next) => {
		const env = getEnv(c);

		const mnemonic: string = env.HD_MNEMONIC as string;
		if (!mnemonic) {
			throw new Error(`no HD_MNEMONIC defined`);
		}
		const account = getServerAccount(mnemonic);

		const contractTimestamp: String0x = env.CONTRACT_TIMESTAMP as String0x;
		const chainProtocols: ChainProtocols<MyChainProtocols> = {};
		assignChainProtocols(env, chainProtocols, contractTimestamp);
		assignChainProtocols(chainOverrides, chainProtocols, contractTimestamp);

		const db = getDB(c);
		const executorStorage = new RemoteSQLExecutorStorage<MyTransactionData>(db);
		const schedulerStorage = new RemoteSQLSchedulerStorage<MyTransactionData>(db);

		const baseConfig = {
			serverAccount: account,
			maxExpiry: 24 * 3600,
			maxNumTransactionsToProcessInOneGo: statusChecksPerRunFromEnv(env),
			processing: processingBudgetFromEnv(env),
			chainProtocols,
			contractTimestampAddress: contractTimestamp,
		};
		const paymentAccount = env.PAYMENT_ACCOUNT ? String0xSchema.parse(env.PAYMENT_ACCOUNT) : undefined;
		const executorConfig = {
			...baseConfig,
			storage: executorStorage,
			paymentAccount,
		};
		const executor = createExecutor<MyChainProtocols>(executorConfig);

		const decrypter =
			env.TIME_LOCK_DECRYPTION === 'false'
				? undefined
				: initDecrypter<ExecutionSubmission<MyTransactionData>>({
						client: getDrandClient ? getDrandClient(c) : getDefaultDrandClient(),
					});
		const schedulerConfig: SchedulerConfig<MyChainProtocols> = {
			...baseConfig,
			executor,
			decrypter,
			storage: schedulerStorage,
		};
		const scheduler = createScheduler<MyChainProtocols>(schedulerConfig);

		c.set('config', {
			executor,
			scheduler,
			executorStorage,
			schedulerStorage,
			account,
			chainProtocols,
			paymentAccount,
			async getTimeDiff(chainId: IntegerString) {
				if (!chainId) {
					return 0;
				}
				const chainProtocol = chainProtocols[chainId];
				if (!chainProtocol) {
					throw new Error(`cannot get protocol for chain with id ${chainId}`);
				}
				const virtualTimestamp = await chainProtocol.getTimestamp();
				const timestamp = Math.floor(Date.now() / 1000);
				return virtualTimestamp - timestamp;
			},
		});

		// auto setup
		if (c.req.query('_initDB') == 'true') {
			await executorStorage.setup();
			await schedulerStorage.setup();
		}

		return next();
	};
}
