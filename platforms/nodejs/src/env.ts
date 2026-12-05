import path from 'node:path';
import {loadEnv} from 'ldenv';

/**
 * Loads the CLI's environment from the current directory: `.env`, the files its
 * `LDENV_EXTRA_FILES` names, `.env.local` and the mode's files, above the package's
 * `.env.default`. A value already in the environment wins over every file; a flag overrides its
 * variable after this.
 */
export function loadCliEnv(): Record<string, string> {
	return loadEnv({
		defaultEnvFile: path.join(import.meta.dirname, '../.env.default'),
	});
}
