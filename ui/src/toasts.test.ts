import { describe, expect, it } from 'vitest'
import { createToastStore, TOAST_MS } from './toasts'

function manualClock() {
  const timers: { run: () => void; ms: number; live: boolean }[] = []
  const schedule = (run: () => void, ms: number) => {
    const timer = { run, ms, live: true }
    timers.push(timer)
    return () => {
      timer.live = false
    }
  }
  const fire = () => {
    for (const timer of timers.splice(0)) if (timer.live) timer.run()
  }
  return { schedule, fire, timers }
}

describe('toast store', () => {
  it('shows one toast at a time and drops it after its lifetime', () => {
    const clock = manualClock()
    const store = createToastStore(clock.schedule)
    store.show('first')
    store.show('second')
    expect(store.get()?.message).toBe('second')
    expect(clock.timers.at(-1)?.ms).toBe(TOAST_MS)
    clock.fire()
    expect(store.get()).toBeNull()
  })

  it('runs the undo once, then says so', async () => {
    const store = createToastStore(manualClock().schedule)
    let undone = 0
    store.show('p1 set', async () => {
      undone += 1
    })
    expect(store.get()?.undo).not.toBeNull()
    await store.runUndo()
    await store.runUndo()
    expect(undone).toBe(1)
    expect(store.get()?.message).toBe('Undone')
  })

  it('says it is undoing while the inverse runs, with no second undo', async () => {
    const store = createToastStore(manualClock().schedule)
    let finish: () => void = () => {}
    store.show('p1 set', () => new Promise<void>((resolve) => (finish = resolve)))
    const running = store.runUndo()
    expect(store.get()).toMatchObject({ message: 'Undoing…', undo: null })
    finish()
    await running
    expect(store.get()?.message).toBe('Undone')
  })

  it('turns a failed undo into an error toast', async () => {
    const store = createToastStore(manualClock().schedule)
    store.show('filed', async () => {
      throw new Error('gone already')
    })
    await store.runUndo()
    expect(store.get()).toMatchObject({ tone: 'error', message: 'Undo failed: gone already' })
  })

  it('tells subscribers about every change', () => {
    const store = createToastStore(manualClock().schedule)
    let calls = 0
    const stop = store.subscribe(() => (calls += 1))
    store.fail('nope')
    store.dismiss()
    stop()
    store.show('unheard')
    expect(calls).toBe(2)
  })

  it('keeps a saving toast up with no undo and no timeout until the write answers', () => {
    const clock = manualClock()
    const store = createToastStore(clock.schedule)
    store.show('p1 set', async () => {})
    store.saving('Saving: a +house…')
    expect(store.get()).toMatchObject({ saving: true, undo: null })
    clock.fire()
    expect(store.get()?.message).toBe('Saving: a +house…')
    store.show('a +house', async () => {})
    expect(store.get()).toMatchObject({ saving: false })
    clock.fire()
    expect(store.get()).toBeNull()
  })
})
