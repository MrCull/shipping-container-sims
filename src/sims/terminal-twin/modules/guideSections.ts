/** The parts of the user guide that Settings links to (#651), by their heading in `docs/user-guide.md`. */
export const GUIDE_SECTIONS = { vessels: 'vessels', yard: 'yard-and-equipment', advanced: 'advanced', decisions: 'decision-points' } as const
export type GuideSection = keyof typeof GUIDE_SECTIONS
