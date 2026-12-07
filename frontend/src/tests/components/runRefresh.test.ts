// @vitest-environment happy-dom
/* eslint vue/one-component-per-file: "off" -- Test mocks. */
import { createPinia, setActivePinia } from 'pinia'
import { createApp, defineComponent, h, nextTick, type Component } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import RunChart from '@/components/RunChart.vue'
import RunHeatmap from '@/components/RunHeatmap.vue'
import { store as useStore } from '@/stores/store'

const { chartData, toast } = vi.hoisted(() => ({
  chartData: new Map<string, unknown>(),
  toast: vi.fn(),
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: toast }) }))
vi.mock('primevue/dialog', () => ({ default: { render: () => null } }))
vi.mock('primevue/chart', () => ({
  default: defineComponent({
    props: { data: { type: Object, required: true } },
    setup: (props) => () => {
      chartData.set('current', props.data)
      return h('canvas')
    },
  }),
}))

const unmounts: (() => void)[] = []
const fetchMock = vi.fn<typeof fetch>()
const run = {
  id: 7,
  run_date: '2026-11-13',
  distance_m: 5000,
  duration_s: 1800,
  calories: 350,
  vo2max: 45,
  pace: 10,
  weight_kg: 75,
  avg_heart_rate: 140,
  max_heart_rate: 170,
}
const flush = async () => {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('fetch', fetchMock)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-13T12:00:00'))
  chartData.clear()
})
afterEach(() => {
  unmounts.splice(0).forEach((unmount) => unmount())
  vi.useRealTimers()
})
function mount(component: Component, extraProps: Record<string, unknown> = {}) {
  const root = document.createElement('div')
  const app = createApp(component, {
    ...extraProps,
    user: {
      name: 'Runner',
      date: new Date('2025-01-01'),
      isAuthenticated: true,
    },
  })
  app.use(createPinia())
  app.directive('tooltip', {})
  app.mount(root)
  unmounts.push(() => app.unmount())
  return root
}

it('refreshes the chart after a successful run save', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          data: fetchMock.mock.calls.length === 1 ? [] : [run],
        }),
      ),
    ),
  )
  mount(RunChart)
  await flush()
  useStore().resyncRuns++
  await flush()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(chartData.get('current')).toMatchObject({
    datasets: [{ data: expect.arrayContaining([5]) }],
  })
  expect(toast).not.toHaveBeenCalled()
})

it('refreshes the heatmap after a successful run save', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          data: fetchMock.mock.calls.length === 1 ? [] : [run],
        }),
      ),
    ),
  )
  const root = mount(RunHeatmap)
  await flush()
  useStore().resyncRuns++
  await flush()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(
    root.querySelector('[aria-label="13 Nov 2026: 5.00 km"]'),
  ).not.toBeNull()
  expect(toast).not.toHaveBeenCalled()
})

it.each([RunChart, RunHeatmap])(
  'includes a new day after the page stays open overnight',
  async (component) => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ data: [] }))),
    )
    mount(component)
    await flush()
    vi.setSystemTime(new Date('2026-11-14T12:00:00'))
    useStore().resyncRuns++
    await flush()
    expect(fetchMock.mock.lastCall?.[0]).toEqual(
      expect.stringContaining('end_date=2026-11-14'),
    )
  },
)

it('keeps an explicitly selected historical chart range on refresh', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ data: [] }))),
  )
  mount(RunChart, {
    modelValue: {
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-10-31'),
      xAxis: 'distance_m',
      yAxis: 'months',
    },
  })
  await flush()
  vi.setSystemTime(new Date('2026-11-14T12:00:00'))
  useStore().resyncRuns++
  await flush()
  expect(fetchMock.mock.lastCall?.[0]).toEqual(
    expect.stringContaining('end_date=2026-10-31'),
  )
})

it('keeps a selected historical heatmap year on refresh', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ data: [] }))),
  )
  const root = mount(RunHeatmap)
  await flush()
  const select = root.querySelector('select')!
  select.value = '2025'
  select.dispatchEvent(new Event('change'))
  await flush()
  vi.setSystemTime(new Date('2026-11-14T12:00:00'))
  useStore().resyncRuns++
  await flush()
  expect(fetchMock.mock.lastCall?.[0]).toEqual(
    expect.stringContaining('end_date=2025-12-31'),
  )
})

it('moves the rolling heatmap into a new month after a save', async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ data: [] }))),
  )
  const root = mount(RunHeatmap)
  await flush()
  vi.setSystemTime(new Date('2026-12-01T12:00:00'))
  useStore().resyncRuns++
  await flush()
  expect(fetchMock.mock.lastCall?.[0]).toEqual(
    expect.stringContaining('start_date=2026-01-01'),
  )
  expect(root.textContent).toContain('Dec 2026')
})
