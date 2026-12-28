import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { sweepSummary } from '../../backtest/fixtures.ts'
import { drawnCells, SweepHeatMap } from './SweepReport.tsx'

afterEach(cleanup)

describe('the heat map of a big sweep', () => {
  it('draws every cell while there are few, and at least 50 values of each parameter that has them', () => {
    expect([drawnCells(100, 10), drawnCells(2, 1000), drawnCells(500, 500), drawnCells(1000, 20), drawnCells(1, 1)]).toEqual([[100, 10], [2, 1000], [50, 50], [125, 20], [1, 1]])
  })

  it('draws the values around the chosen trial, and says that it left some out', () => {
    const values = Array.from({ length: 200 }, (_, i) => i)
    // Trial numbers as the engine gives them: across times 200, plus down. The chosen one is at 150 and 3.
    const cells = values.flatMap((x) => values.map((y) => ({ x, y, trial: x * 200 + y, inSample: 0.5, outOfSample: 0.2 })))
    const market = sweepSummary({ chosen: { index: 30_003, inSampleObjective: 0.5, outOfSampleObjective: 0.2, outOfSampleRank: 1, rankedOutOfSample: 40_000 }, heatMap: { x: 'length', y: 'spread', xValues: values, yValues: values, cells } }).markets[0]!
    render(<SweepHeatMap market={market} selected={null} onSelect={() => {}} />)

    expect(screen.getByRole('button', { name: 'length 150, spread 3: 0.50, the chosen trial' })).toBeInTheDocument()
    expect(document.querySelectorAll('.heat-map button')).toHaveLength(2500)
    expect(screen.getByText(/^Drawn: the 50 of 200 values of length and the 50 of 200 of spread nearest the chosen trial’s\./)).toBeInTheDocument()
  })
})
