import { expect, it } from 'vitest'
import { eventMachine, eventWords, statusWords } from '../modules/plainWords'

it.each([
  ['waiting-for-box', 'Waiting for box'],
  ['berthed', 'Berthed'],
  ['STS101, STS102', 'STS101, STS102'],
  ['QS:STS106:2', 'QS:STS106:2'],
  ['A1365', 'A1365'],
])('status %s reads "%s"', (code, words) => expect(statusWords(code)).toBe(words))

it.each([
  ['AscRoutingToWtp', 'Asc', 'Routing to pad'],
  ['AscRoutingToWtp', undefined, 'Yard crane routing to pad'],
  ['StsLoadStarted', 'Vessel', 'STS load started'],
  ['VesselBerthed', 'Vessel', 'Berthed'],
  ['TruckRoutingToTrack', undefined, 'Rail tractor routing to track'],
  ['TruckAtTrack', 'Truck', 'At track'],
  ['TruckRoutingToExit', undefined, 'Truck routing to exit'],
  ['DecisionRequested', 'Sts', 'Decision requested'],
])('event %s in the panel of %s reads "%s"', (type, about, words) => expect(eventWords(type, about)).toBe(words))

it('knows the machine of a panel by its id', () => {
  const of = (id: string, kind = 'equipment') => eventMachine({ id, kind })
  expect([of('STS101'), of('SHC03'), of('B07-ASC1'), of('T0495'), of('V001', 'vessel'), of('HDMU4179745', 'container')]).toEqual(['Sts', 'Shc', 'Asc', 'Truck', 'Vessel', undefined])
})
