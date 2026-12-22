'use strict'

/**
 * A deliberately small markdown renderer.
 *
 * It builds nodes instead of HTML strings, so model output can never inject
 * markup. It covers what coding answers actually use: fenced code, headings,
 * lists, paragraphs, bold, emphasis, inline code and links.
 */
;(() => {
  const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|\[[^\]]+\]\([^)\s]+\))/g

  const inline = (text, target) => {
    let cursor = 0
    let match
    INLINE.lastIndex = 0
    while ((match = INLINE.exec(text))) {
      if (match.index > cursor) target.append(text.slice(cursor, match.index))
      const token = match[0]

      if (token.startsWith('**')) {
        const node = document.createElement('strong')
        node.textContent = token.slice(2, -2)
        target.append(node)
      } else if (token.startsWith('[')) {
        const split = token.indexOf('](')
        const node = document.createElement('a')
        node.textContent = token.slice(1, split)
        node.href = token.slice(split + 2, -1)
        node.target = '_blank'
        node.rel = 'noreferrer'
        target.append(node)
      } else if (token.startsWith('`')) {
        const node = document.createElement('code')
        node.textContent = token.slice(1, -1)
        target.append(node)
      } else {
        const node = document.createElement('em')
        node.textContent = token.slice(1, -1)
        target.append(node)
      }

      cursor = match.index + token.length
    }
    if (cursor < text.length) target.append(text.slice(cursor))
  }

  const copyText = async (text) => {
    const bridge = window.turbocode ?? window.turbocodeMock
    if (bridge && typeof bridge.copyText === 'function') {
      await bridge.copyText({ text })
      return
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return
    }
    throw new Error('Copy is not available.')
  }

  const codeBlock = (lines, lang) => {
    const text = lines.join('\n')
    const wrap = document.createElement('div')
    wrap.className = 'md-code-block'
    const pre = document.createElement('pre')
    pre.className = 'md-code'
    if (lang) {
      const label = document.createElement('span')
      label.className = 'md-code-lang'
      label.textContent = lang
      pre.append(label)
    }
    const body = document.createElement('code')
    body.className = 'md-code-body'
    body.textContent = text
    pre.append(body)
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'md-copy'
    copy.textContent = 'Copy'
    copy.title = 'Copy code'
    copy.setAttribute('aria-label', 'Copy code')
    copy.onclick = async () => {
      try {
        await copyText(text)
        copy.textContent = 'Copied'
        copy.classList.add('copied')
      } catch {
        copy.textContent = 'Copy failed'
      }
      setTimeout(() => {
        copy.textContent = 'Copy'
        copy.classList.remove('copied')
      }, 1600)
    }
    wrap.append(pre, copy)
    return wrap
  }

  const list = (items, ordered) => {
    const node = document.createElement(ordered ? 'ol' : 'ul')
    for (const item of items) {
      const li = document.createElement('li')
      inline(item, li)
      node.append(li)
    }
    return node
  }

  const render = (text) => {
    const fragment = document.createDocumentFragment()
    const lines = String(text ?? '').split('\n')
    let index = 0

    while (index < lines.length) {
      const line = lines[index]

      if (line.trimStart().startsWith('```')) {
        const lang = line.trim().slice(3).trim()
        const body = []
        index += 1
        while (index < lines.length && !lines[index].trimStart().startsWith('```')) {
          body.push(lines[index])
          index += 1
        }
        index += 1
        fragment.append(codeBlock(body, lang))
        continue
      }

      if (/^#{1,3} /.test(line)) {
        const level = line.match(/^#+/)[0].length
        const heading = document.createElement(`h${level}`)
        inline(line.replace(/^#+ /, ''), heading)
        fragment.append(heading)
        index += 1
        continue
      }

      if (/^\s*([-*]|\d+\.) /.test(line)) {
        const ordered = /^\s*\d+\./.test(line)
        const items = []
        while (index < lines.length && /^\s*([-*]|\d+\.) /.test(lines[index])) {
          items.push(lines[index].replace(/^\s*([-*]|\d+\.)\s+/, ''))
          index += 1
        }
        fragment.append(list(items, ordered))
        continue
      }

      if (line.trim() === '') {
        index += 1
        continue
      }

      const paragraph = []
      while (
        index < lines.length &&
        lines[index].trim() !== '' &&
        !/^\s*([-*]|\d+\.) /.test(lines[index]) &&
        !/^#{1,3} /.test(lines[index]) &&
        !lines[index].trimStart().startsWith('```')
      ) {
        paragraph.push(lines[index])
        index += 1
      }
      const node = document.createElement('p')
      inline(paragraph.join('\n'), node)
      fragment.append(node)
    }

    return fragment
  }

  window.renderMarkdown = render
})()
