// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { LeaveGuard } from '@/types/sim'
import { useLeaveConfirm } from './useLeaveConfirm'

function setup(inProgress: boolean) {
  const release = vi.fn()
  const hold = vi.fn(() => release)
  const guard: LeaveGuard = { inProgress: () => inProgress, hold, warning: 'The run will end.' }
  let api!: ReturnType<typeof useLeaveConfirm>
  const wrapper = mount({
    setup() {
      api = useLeaveConfirm(() => guard)
      return () => null
    },
  })
  return { api, hold, release, wrapper }
}

describe('useLeaveConfirm', () => {
  it('lets the player go without asking when nothing is in progress', () => {
    const { api, hold } = setup(false)
    expect(api.confirmLeave()).toBe(true)
    expect(api.asking.value).toBe(false)
    expect(hold).not.toHaveBeenCalled()
  })

  it.each([true, false])('holds the game while asking and answers %s', async (leave) => {
    const { api, hold, release } = setup(true)
    const answer = api.confirmLeave()
    expect(api.asking.value).toBe(true)
    expect(api.warning.value).toBe('The run will end.')
    expect(hold).toHaveBeenCalledOnce()
    expect(release).not.toHaveBeenCalled()
    api.answer(leave)
    expect(await answer).toBe(leave)
    expect(api.asking.value).toBe(false)
    expect(release).toHaveBeenCalledOnce()
  })

  it('gives the answer to the newest request and holds the game once', async () => {
    const { api, hold, release } = setup(true)
    const first = api.confirmLeave()
    const second = api.confirmLeave()
    expect(await first).toBe(false)
    api.answer(true)
    expect(await second).toBe(true)
    expect(hold).toHaveBeenCalledOnce()
    expect(release).toHaveBeenCalledOnce()
  })

  it('settles an open question when the page goes', async () => {
    const { api, release, wrapper } = setup(true)
    const answer = api.confirmLeave()
    wrapper.unmount()
    expect(await answer).toBe(false)
    expect(release).toHaveBeenCalledOnce()
  })
})
