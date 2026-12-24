import { describe, expect, it } from 'vitest'
import { leverageOf, leverageRead, leverageWords } from './leverage.ts'

describe('a leverage as typed', () => {
  it.each([
    ['10', 10],
    ['1:10', 10],
    [' 1 : 30 ', 30],
    ['10x', 10],
    ['2.5', 2.5],
    ['2,5', 2.5],
    ['1', 1],
    ['1000', 1000],
    ['0.5', null],
    ['1001', null],
    ['', null],
    ['broker', null],
    ['-5', null],
  ])('“%s” is %s', (text, value) => {
    expect(leverageOf(text)).toBe(value)
  })
})

describe('what a leverage field understood', () => {
  it.each([
    ['2,5', '= 1:2.5'],
    ['1:2,5', '= 1:2.5'],
    ['1,000', '= 1:1'],
    ['1.000', '= 1:1'],
    ['10', null],
    ['1:10', null],
    ['2.5', null],
    ['', null],
    ['broker', null],
  ])('“%s” reads %j', (typed, words) => {
    expect(leverageRead(typed)).toBe(words)
  })
})

describe('a session’s leverage in words', () => {
  it.each([
    ['broker', 'the broker’s'],
    ['10', 'at most 1:10'],
    ['1', 'none'],
    [undefined, null],
  ])('%s reads “%s”', (leverage, words) => {
    expect(leverageWords(leverage)).toBe(words)
  })
})
