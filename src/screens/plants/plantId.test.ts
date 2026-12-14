import { describe, expect, it } from 'vitest'
import { slugId } from './plantId'

describe('slugId', () => {
  it('lower-cases, dashes and strips diacritics', () => {
    expect(slugId('Pepper', 'Early Jalapeño', new Set())).toBe('pepper-early-jalapeno')
  })

  it('adds -2, -3 when the id is taken', () => {
    expect(slugId('Pepper', 'Early Jalapeño', new Set(['pepper-early-jalapeno']))).toBe('pepper-early-jalapeno-2')
    expect(slugId('Pepper', 'Early Jalapeño', new Set(['pepper-early-jalapeno', 'pepper-early-jalapeno-2']))).toBe(
      'pepper-early-jalapeno-3',
    )
  })

  it('drops punctuation and an empty variety', () => {
    expect(slugId("  Tom's  Basil! ", '', new Set())).toBe('toms-basil')
    expect(slugId('', '', new Set())).toBe('plant')
  })
})
