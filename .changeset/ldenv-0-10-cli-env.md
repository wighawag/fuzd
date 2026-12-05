---
'fuzd': minor
'@fuzd/client': minor
---

The `fuzd` and `fuzd-client` CLIs load their `.env` files with ldenv 0.10 (was 0.3), so a `.env` can name more files in `LDENV_EXTRA_FILES` (a dev stack's ports file, say) and a `${PORT_X}` reference from one of them expands to its value instead of an empty string. Breaking for an env file written for ldenv 0.3: `ENV_EXTRA_FILES` is refused (renamed `LDENV_EXTRA_FILES`), so is `ENV_ROOT_FOLDER` (replaced by `LDENV_OVERRIDE_FOLDER` or `LDENV_BASE_FOLDER`), `MODE_ENV` and `.root.env` are no longer read, and a reference to a key that only a later file defines expands empty. An env file ldenv refuses stops the CLI with `fuzd: <file>: <reason>` (or `fuzd-client: ...`), exit 1. The process env still wins over every file, and `.env.default` still sits below `.env`.
