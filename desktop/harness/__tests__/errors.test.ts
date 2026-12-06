import { expect, test } from 'bun:test'

import { describeError, describeErrorLine } from '../errors'

test('explains a rejected key without hiding the provider text', () => {
  const described = describeError(new Error('401 Unauthorized: Incorrect API key provided'))
  expect(described.summary).toContain('rejected the key')
  expect(described.detail).toContain('401 Unauthorized')
})

test('separates an unroutable model from an unreachable host', () => {
  expect(describeError('404 model not found: gpt-9').summary).toContain('does not know that model')
  expect(describeError('Error: connect ECONNREFUSED 127.0.0.1:11434').summary).toContain(
    'Nothing answered',
  )
  expect(describeError('getaddrinfo ENOTFOUND api.example.invalid').summary).toContain(
    'could not be resolved',
  )
})

test('names rate limits and context overflow', () => {
  expect(describeError('429 Too Many Requests').summary).toContain('rate limiting')
  expect(
    describeError("This model's maximum context length is 8192 tokens").summary,
  ).toContain('no longer fits')
})

test('passes an unmatched message through untouched', () => {
  const described = describeError(new Error('Something odd happened'))
  expect(described.summary).toBe('Something odd happened')
  expect(describeErrorLine(new Error('Something odd happened'))).toBe('Something odd happened')
  expect(describeErrorLine(new Error('401 Unauthorized'))).toContain('\n')
})
