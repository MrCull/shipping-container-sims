/** Process entry point for the CPU profile: `pnpm run tt:cpu` (options in `cpuProfileCli.ts`). */
import { runCpuProfileCli } from './cpuProfileCli'

process.exitCode = await runCpuProfileCli(process.argv.slice(2))
