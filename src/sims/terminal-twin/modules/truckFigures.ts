/** The final report's figures of truck bookings and of truck visits (#646): two different things, never added up. Pure TS. */
import type { AttendanceCounts, LandsideKpiReport } from '../engine'

export interface TruckFigures {
  /** The whole booking plan, whatever was measured; null without an appointment system. */
  bookings: {
    made: number
    refused: number
    /** Of those made: in another window than asked, and with another job than asked. One booking can be both. */
    moved: number
    changed: number
    /** How the drivers kept them (#658); null where they all do. */
    attendance: AttendanceCounts | null
  } | null
  /** The measured period only. */
  visits: {
    /** Trucks through the out gate. */
    completed: number
    /** Arrivals that came to drop an empty because the job they came for could not be done by then. */
    fellBack: number
  }
}

export function truckFigures({ appointments: a, trucksOut, fallbacks }: Pick<LandsideKpiReport, 'appointments' | 'trucksOut' | 'fallbacks'>): TruckFigures {
  return {
    bookings: a ? { made: a.booked, refused: a.rejected, moved: a.moved ?? 0, changed: a.swapped, attendance: a.attendance ?? null } : null,
    visits: { completed: trucksOut, fellBack: fallbacks },
  }
}
