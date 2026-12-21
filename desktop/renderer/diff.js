'use strict'

/**
 * A small line diff for file edits.
 *
 * This is deliberately not a full Myers diff: an edit tool hands us two
 * fragments, and what a reader wants is the changed lines with a little
 * boundary context. Trimming the common head and tail of the two fragments gets
 * that in one pass, without pulling in a diff library.
 */
;(() => {
  const CONTEXT = 2
  const MAX_MIDDLE = 220

  const splitLines = (text) => {
    const value = String(text ?? '')
    if (value === '') return []
    return value.replace(/\r\n/g, '\n').split('\n')
  }

  const row = (kind, sign, text, number) => {
    const line = document.createElement('div')
    line.className = `diff-row ${kind}`

    const gutter = document.createElement('span')
    gutter.className = 'diff-number'
    gutter.textContent = number === null ? '' : String(number)

    const marker = document.createElement('span')
    marker.className = 'diff-sign'
    marker.textContent = sign

    const body = document.createElement('span')
    body.className = 'diff-text'
    body.textContent = text === '' ? ' ' : text

    line.append(gutter, marker, body)
    return line
  }

  /**
   * Renders `before` → `after` as a fragment of diff rows.
   * Returns null when there is nothing to compare.
   */
  window.renderDiff = (before, after) => {
    const oldLines = splitLines(before)
    const newLines = splitLines(after)

    // A single trailing newline is not a change worth showing.
    const trim = (lines) => {
      const copy = [...lines]
      if (copy.length > 1 && copy[copy.length - 1] === '') copy.pop()
      return copy
    }
    const left = trim(oldLines)
    const right = trim(newLines)

    let head = 0
    while (head < left.length && head < right.length && left[head] === right[head]) head += 1

    let tail = 0
    while (
      tail < left.length - head &&
      tail < right.length - head &&
      left[left.length - 1 - tail] === right[right.length - 1 - tail]
    ) {
      tail += 1
    }

    const removed = left.slice(head, left.length - tail)
    const added = right.slice(head, right.length - tail)

    if (!removed.length && !added.length) return null

    const fragment = document.createDocumentFragment()
    const contextHead = left.slice(Math.max(0, head - CONTEXT), head)
    for (let index = 0; index < contextHead.length; index += 1) {
      fragment.append(row('context', ' ', contextHead[index], head - contextHead.length + index + 1))
    }

    const shownRemoved = removed.slice(0, MAX_MIDDLE)
    shownRemoved.forEach((text, index) => {
      fragment.append(row('remove', '−', text, head + index + 1))
    })

    const shownAdded = added.slice(0, MAX_MIDDLE)
    shownAdded.forEach((text, index) => {
      fragment.append(row('add', '+', text, head + index + 1))
    })

    if (removed.length > MAX_MIDDLE || added.length > MAX_MIDDLE) {
      const more = document.createElement('div')
      more.className = 'diff-more'
      more.textContent = `… ${Math.max(removed.length, added.length) - MAX_MIDDLE} more changed lines not shown`
      fragment.append(more)
    }

    const tailStart = left.length - tail
    for (let index = 0; index < Math.min(tail, CONTEXT); index += 1) {
      fragment.append(row('context', ' ', left[tailStart + index], tailStart + index + 1))
    }

    return { fragment, added: added.length, removed: removed.length }
  }
})()
