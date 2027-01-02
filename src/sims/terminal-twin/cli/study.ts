/** Process entry point for the what-if studies: `pnpm run tt:study --help`. */
import { runStudyCli } from './studyCli'

process.exitCode = runStudyCli(process.argv.slice(2))
