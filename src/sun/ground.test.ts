import { describe, expect, it } from 'vitest'
import { readRepoJSON } from '../test/repo'
import { groundRamp, paintGround, sampleGround, weatherYearFor, type Ground } from './ground'
import { uvToEN } from './lab/beds'
import { ramp } from './ramp'
import { makeModel } from './shadow'

const model = makeModel(readRepoJSON('data/dsm.json'))

describe('ground layer', () => {
  it('interpolates between cell centres', () => {
    const hours = new Float32Array(model.W * model.H)
    for (let c = 0; c < hours.length; c++) hours[c] = c % model.W // rises 1 h per cell eastwards
    const g: Ground = { light: 'hours', model, values: hours }
    const E = model.E0 + 10.5 * model.res // halfway between cell 10 and 11 centres
    expect(sampleGround(g, E, model.N1 - 20 * model.res)).toBeCloseTo(10, 5)
    expect(sampleGround(g, E + 0.25 * model.res, model.N1 - 20 * model.res)).toBeCloseTo(10.25, 5)
  })

  it('paints with the stepped sun ramp over the bed frame', () => {
    const g: Ground = { light: 'hours', model, values: new Float32Array(model.W * model.H).fill(9) }
    const px = paintGround(g, 8, 4, { u0: -13.9, v0: -10.2, uSpan: 17.6, vSpan: 5.6 })
    const fill = ramp(9).fill
    const rgb = [1, 3, 5].map(i => parseInt(fill.slice(i, i + 2), 16))
    for (let k = 0; k < 32; k++) expect([px[k * 4], px[k * 4 + 1], px[k * 4 + 2], px[k * 4 + 3]]).toEqual([...rgb, 255])
  })

  it('puts the top-left pixel at the frame corner', () => {
    const hours = new Float32Array(model.W * model.H)
    const [E, N] = uvToEN(-13.9, -10.2)
    const i = Math.floor((model.N1 - N) / model.res)
    const j = Math.floor((E - model.E0) / model.res)
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) hours[(i + di) * model.W + j + dj] = 9
    const px = paintGround({ light: 'hours', model, values: hours }, 400, 128, { u0: -13.9, v0: -10.2, uSpan: 17.6, vSpan: 5.6 })
    const corner = [px[0], px[1], px[2]]
    const far = [px[(127 * 400 + 399) * 4], px[(127 * 400 + 399) * 4 + 1], px[(127 * 400 + 399) * 4 + 2]]
    expect(corner).not.toEqual(far)
  })

  it('paints light on the DLI steps, in the same five colours', () => {
    const g: Ground = { light: 'clear', model, values: new Float32Array(model.W * model.H).fill(14) }
    const px = paintGround(g, 2, 2, { u0: -13.9, v0: -10.2, uSpan: 17.6, vSpan: 5.6 })
    const fill = groundRamp('clear', 14).fill // 12–17 is the middle step
    expect(fill).toBe(ramp(4.5).fill)
    expect([px[0], px[1], px[2]]).toEqual([1, 3, 5].map(i => parseInt(fill.slice(i, i + 2), 16)))
    expect(groundRamp('clear', 3).fill).toBe(ramp(0).fill)
    expect(groundRamp('weather', 30).fill).toBe(ramp(9).fill)
  })
})

describe('weatherYearFor', () => {
  it('takes the latest year in which the month is over, with a week to spare', () => {
    const now = new Date(2026, 10, 27) // 27 November 2026
    expect(weatherYearFor(6, now)).toBe(2026)
    expect(weatherYearFor(10, now)).toBe(2026)
    expect(weatherYearFor(11, now)).toBe(2025)
    expect(weatherYearFor(10, new Date(2026, 10, 3))).toBe(2025)
  })
})
