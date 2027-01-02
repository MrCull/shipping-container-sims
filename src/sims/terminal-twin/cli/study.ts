/** Process entry point for the what-if studies: `pnpm run tt:study --help`. */
import { runStudyCli } from './studyCli'

// a large terminal takes minutes: what is running goes to stderr, apart from the result
process.exitCode = runStudyCli(process.argv.slice(2), console.log, console.error)
