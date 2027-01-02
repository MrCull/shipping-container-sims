/** Process entry point for outside shuttle decisions: `pnpm run tt:external --help`. */
import { runExternalCli } from './externalCli'

process.exitCode = await runExternalCli(process.argv.slice(2))
