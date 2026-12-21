import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

/**
 * A small DOM used by the renderer checks.
 *
 * The renderer is plain browser code with no framework. Rather than add a DOM
 * dependency, this implements the handful of methods `renderer/app.js`,
 * `renderer/diff.js` and `renderer/markdown.js` use, and parses the real
 * `index.html` so the tests also catch missing element ids.
 */

type Listener = (event: Record<string, any>) => unknown

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const makeEvent = (
  target: unknown,
  type: string,
  init: Record<string, any> = {},
): Record<string, any> => ({
  type,
  target,
  currentTarget: target,
  defaultPrevented: false,
  preventDefault() {
    this.defaultPrevented = true
  },
  stopPropagation() {},
  ...init,
})

export class TextNode {
  parentNode: ElementNode | null = null
  constructor(public data: string) {}

  get textContent(): string {
    return this.data
  }

  set textContent(value: string) {
    this.data = String(value)
  }
}

export class Fragment {
  children: Array<ElementNode | TextNode> = []

  append(...items: Array<ElementNode | TextNode | Fragment | string>) {
    for (const item of items) {
      if (item instanceof Fragment) {
        for (const child of [...item.children]) {
          child.parentNode = null
          this.children.push(child)
        }
        item.children = []
      } else if (typeof item === 'string') {
        this.children.push(new TextNode(item))
      } else {
        item.parentNode = null
        this.children.push(item)
      }
    }
  }

  get textContent(): string {
    return this.children.map((child) => child.textContent).join('')
  }
}

class ClassList {
  constructor(private readonly element: ElementNode) {}

  private tokens(): string[] {
    return this.element.className.split(/\s+/).filter(Boolean)
  }

  private write(tokens: string[]) {
    this.element.className = tokens.join(' ')
  }

  add(...names: string[]) {
    const set = new Set(this.tokens())
    for (const name of names) {
      for (const token of String(name).split(/\s+/).filter(Boolean)) set.add(token)
    }
    this.write([...set])
  }

  remove(...names: string[]) {
    const set = new Set(this.tokens())
    for (const name of names) set.delete(name)
    this.write([...set])
  }

  contains(name: string) {
    return this.tokens().includes(name)
  }

  toggle(name: string, force?: boolean) {
    const has = this.contains(name)
    const next = force === undefined ? !has : force
    if (next) this.add(name)
    else this.remove(name)
    return next
  }
}

type Compound = {
  tag?: string
  id?: string
  classes: string[]
  attrs: Array<{ name: string; value: string | null }>
}

const parseCompound = (part: string): Compound => {
  const compound: Compound = { classes: [], attrs: [] }
  const pattern =
    /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(part))) {
    if (match[1]) compound.tag = match[1].toLowerCase()
    else if (match[2]) compound.id = match[2]
    else if (match[3]) compound.classes.push(match[3])
    else if (match[4]) {
      compound.attrs.push({
        name: match[4],
        value: match[5] ?? match[6] ?? match[7] ?? null,
      })
    }
  }
  return compound
}

const matchesCompound = (element: ElementNode, compound: Compound): boolean => {
  if (compound.tag && element.tagName.toLowerCase() !== compound.tag) return false
  if (compound.id && element.id !== compound.id) return false
  if (compound.classes.length) {
    const classes = new Set(element.className.split(/\s+/).filter(Boolean))
    for (const name of compound.classes) {
      if (!classes.has(name)) return false
    }
  }
  for (const attr of compound.attrs) {
    const attrValue = element.getAttribute(attr.name)
    if (attrValue === null) return false
    if (attr.value !== null && attrValue !== attr.value) return false
  }
  return true
}

const matchesSelector = (element: ElementNode, selector: string): boolean => {
  for (const group of selector.split(',').map((part) => part.trim())) {
    if (!group) continue
    const parts = group
      .split(/\s+/)
      .filter(Boolean)
      .map(parseCompound)
    const last = parts[parts.length - 1]
    if (!last || !matchesCompound(element, last)) continue
    let index = parts.length - 2
    let ancestor = element.parentNode
    while (index >= 0 && ancestor) {
      if (matchesCompound(ancestor, parts[index]!)) index -= 1
      ancestor = ancestor.parentNode
    }
    if (index < 0) return true
  }
  return false
}

export class ElementNode {
  readonly tagName: string
  readonly classList = new ClassList(this)
  readonly attributes = new Map<string, string>()
  readonly style: Record<string, string> = {}
  readonly listeners = new Map<string, Listener[]>()
  children: Array<ElementNode | TextNode> = []
  parentNode: ElementNode | null = null
  className = ''
  id = ''
  title = ''
  placeholder = ''
  type = ''
  src = ''
  alt = ''
  href = ''
  target = ''
  rel = ''
  hidden = false
  disabled = false
  open = false
  files: unknown[] = []
  scrollTop = 0
  scrollHeight = 0
  clientHeight = 0
  onclick: ((event: Record<string, any>) => unknown) | null = null
  onsubmit: ((event: Record<string, any>) => unknown) | null = null
  private valueText = ''
  private valueExplicit = false
  private readonly document: FakeDocument

  constructor(tagName: string, document: FakeDocument) {
    this.tagName = tagName.toUpperCase()
    this.document = document
  }

  get value(): string {
    if (this.tagName === 'SELECT' && !this.valueExplicit) {
      const first = this.children.find(
        (child): child is ElementNode =>
          child instanceof ElementNode && child.tagName === 'OPTION',
      )
      return first?.value ?? ''
    }
    return this.valueText
  }

  set value(value: string) {
    this.valueExplicit = true
    this.valueText = String(value ?? '')
  }

  get childElementCount(): number {
    return this.children.filter((child) => child instanceof ElementNode).length
  }

  get textContent(): string {
    return this.children.map((child) => child.textContent).join('')
  }

  set textContent(value: string) {
    this.children = []
    const text = String(value ?? '')
    if (text !== '') this.append(text)
  }

  set innerHTML(value: string) {
    this.children = []
    if (this.tagName === 'SELECT') {
      this.valueExplicit = false
      this.valueText = ''
    }
    // The renderer only clears lists with innerHTML; nothing else is needed.
    if (value) this.append(value)
  }

  get innerHTML(): string {
    return this.textContent
  }

  private childNodes(items: unknown[]): Array<ElementNode | TextNode> {
    const nodes: Array<ElementNode | TextNode> = []
    for (const item of items) {
      if (item instanceof Fragment) {
        nodes.push(...item.children)
        item.children = []
      } else if (item instanceof ElementNode || item instanceof TextNode) {
        nodes.push(item)
      } else if (item !== null && item !== undefined) {
        nodes.push(new TextNode(String(item)))
      }
    }
    return nodes
  }

  append(...items: unknown[]) {
    for (const node of this.childNodes(items)) {
      if (node.parentNode) node.parentNode.removeChild(node)
      node.parentNode = this
      this.children.push(node)
    }
  }

  appendChild(item: unknown) {
    this.append(item)
    return item
  }

  insertBefore(item: unknown, reference: ElementNode | TextNode | null) {
    const [node] = this.childNodes([item])
    if (!node) return
    if (node.parentNode) node.parentNode.removeChild(node)
    const index = reference ? this.children.indexOf(reference) : -1
    if (index === -1) this.children.push(node)
    else this.children.splice(index, 0, node)
    node.parentNode = this
  }

  removeChild(node: ElementNode | TextNode) {
    const index = this.children.indexOf(node)
    if (index >= 0) this.children.splice(index, 1)
    node.parentNode = null
    return node
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this)
  }

  addEventListener(type: string, listener: Listener) {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: Listener) {
    const list = this.listeners.get(type)
    if (!list) return
    const index = list.indexOf(listener)
    if (index >= 0) list.splice(index, 1)
  }

  dispatchEvent(event: Record<string, any>) {
    event.currentTarget = this
    const list = [...(this.listeners.get(event.type) ?? [])]
    return list.map((listener) => listener(event))
  }

  private async runHandlers(event: Record<string, any>) {
    const pending: Array<Promise<unknown>> = []
    const collect = (result: unknown) => {
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        pending.push(result as Promise<unknown>)
      }
    }
    if (event.type === 'click' && this.onclick) collect(this.onclick(event))
    if (event.type === 'submit' && this.onsubmit) collect(this.onsubmit(event))
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      collect(listener(event))
    }
    await Promise.all(pending)
  }

  async click(): Promise<void> {
    if (this.disabled) return
    const event = makeEvent(this, 'click')
    await this.runHandlers(event)
    if (this.tagName === 'BUTTON' && this.type === 'submit' && !event.defaultPrevented) {
      const form = this.closest('form')
      if (form) await form.requestSubmit()
    }
  }

  async requestSubmit(): Promise<void> {
    await this.runHandlers(makeEvent(this, 'submit'))
  }

  showModal() {
    this.open = true
  }

  close() {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(makeEvent(this, 'close'))
  }

  focus() {
    this.document.activeElement = this
  }

  setAttribute(name: string, value: string) {
    const lower = name.toLowerCase()
    this.attributes.set(lower, String(value))
    if (lower === 'class') this.className = String(value)
    else if (lower === 'id') this.id = String(value)
    else if (lower === 'type') this.type = String(value)
    else if (lower === 'placeholder') this.placeholder = String(value)
    else if (lower === 'title') this.title = String(value)
    else if (lower === 'href') this.href = String(value)
    else if (lower === 'target') this.target = String(value)
    else if (lower === 'rel') this.rel = String(value)
    else if (lower === 'value') this.value = String(value)
    else if (lower === 'hidden') this.hidden = true
    else if (lower === 'disabled') this.disabled = true
    else if (lower === 'open') this.open = true
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name.toLowerCase())
      ? this.attributes.get(name.toLowerCase())!
      : null
  }

  hasAttribute(name: string): boolean {
    const lower = name.toLowerCase()
    if (this.attributes.has(lower)) return true
    if (lower === 'hidden') return this.hidden
    if (lower === 'disabled') return this.disabled
    if (lower === 'open') return this.open
    return false
  }

  matches(selector: string): boolean {
    return matchesSelector(this, selector)
  }

  closest(selector: string): ElementNode | null {
    let node: ElementNode | null = this
    while (node) {
      if (matchesSelector(node, selector)) return node
      node = node.parentNode
    }
    return null
  }

  private descendants(): ElementNode[] {
    const found: ElementNode[] = []
    const walk = (element: ElementNode) => {
      for (const child of element.children) {
        if (child instanceof ElementNode) {
          found.push(child)
          walk(child)
        }
      }
    }
    walk(this)
    return found
  }

  querySelectorAll(selector: string): ElementNode[] {
    return this.descendants().filter((element) => matchesSelector(element, selector))
  }

  querySelector(selector: string): ElementNode | null {
    return this.querySelectorAll(selector)[0] ?? null
  }
}

class FakeStorage {
  private readonly values = new Map<string, string>()

  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.values.set(key, value)
  }

  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null
  }

  setItem(key: string, value: string) {
    this.values.set(key, String(value))
  }

  removeItem(key: string) {
    this.values.delete(key)
  }

  clear() {
    this.values.clear()
  }
}

export class FakeDocument {
  documentElement!: ElementNode
  head!: ElementNode
  body!: ElementNode
  activeElement: ElementNode | null = null
  scripts: ElementNode[] = []
  readonly listeners = new Map<string, Listener[]>()

  constructor(html: string) {
    this.parse(html)
  }

  private parse(html: string) {
    const stack: ElementNode[] = []
    const tagPattern =
      /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/\s*([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi
    let cursor = 0
    let match: RegExpExecArray | null
    while ((match = tagPattern.exec(html))) {
      const text = html.slice(cursor, match.index)
      if (text && stack.length) stack[stack.length - 1]!.append(text)
      cursor = match.index + match[0].length

      const closeName = match[1]
      if (closeName) {
        const lower = closeName.toLowerCase()
        for (let index = stack.length - 1; index >= 0; index -= 1) {
          if (stack[index]!.tagName.toLowerCase() === lower) {
            stack.splice(index)
            break
          }
        }
        continue
      }

      const tagName = match[2]
      if (!tagName) continue
      const rawAttrs = match[3] ?? ''
      const selfClosing = /\/\s*$/.test(rawAttrs)
      const attrs = rawAttrs.replace(/\s*\/\s*$/, '')
      const element = new ElementNode(tagName, this)

      const attrPattern =
        /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
      let attr: RegExpExecArray | null
      while ((attr = attrPattern.exec(attrs))) {
        const name = attr[1]!
        const value = attr[2] ?? attr[3] ?? attr[4]
        if (value === undefined) {
          element.setAttribute(name, '')
          element.attributes.set(name.toLowerCase(), '')
          if (name.toLowerCase() === 'hidden') element.hidden = true
          else if (name.toLowerCase() === 'disabled') element.disabled = true
          else if (name.toLowerCase() === 'open') element.open = true
        } else {
          element.setAttribute(name, value)
        }
      }

      if (stack.length) stack[stack.length - 1]!.append(element)
      else this.documentElement = element

      const lower = tagName.toLowerCase()
      if (lower === 'html') this.documentElement = element
      else if (lower === 'head') this.head = element
      else if (lower === 'body') this.body = element
      else if (lower === 'script') this.scripts.push(element)

      if (!VOID_TAGS.has(lower) && !selfClosing) stack.push(element)
    }
  }

  createElement(tagName: string): ElementNode {
    return new ElementNode(tagName, this)
  }

  createDocumentFragment(): Fragment {
    return new Fragment()
  }

  private elements(): ElementNode[] {
    if (!this.documentElement) return []
    return [this.documentElement, ...this.documentElement.querySelectorAll('*')]
  }

  getElementById(id: string): ElementNode | null {
    return (
      this.elements().find((element) => element.id === id) ?? null
    )
  }

  querySelectorAll(selector: string): ElementNode[] {
    return this.elements().filter((element) => matchesSelector(element, selector))
  }

  querySelector(selector: string): ElementNode | null {
    return this.querySelectorAll(selector)[0] ?? null
  }

  addEventListener(type: string, listener: Listener) {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  dispatchEvent(event: Record<string, any>) {
    const results: unknown[] = []
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      results.push(listener(event))
    }
    return Promise.all(results)
  }
}

export type RendererHarness = {
  document: FakeDocument
  window: Record<string, any>
  storage: FakeStorage
  flush: (ms?: number) => Promise<void>
}

export const createRenderer = (options: {
  bridge: Record<string, any>
  localStorage?: Record<string, string>
  html?: string
}): RendererHarness => {
  const rendererDir = path.resolve(import.meta.dir, '../../renderer')
  const html =
    options.html ?? readFileSync(path.join(rendererDir, 'index.html'), 'utf8')
  const document = new FakeDocument(html)
  const storage = new FakeStorage(options.localStorage)
  let rafId = 0
  const sandbox: Record<string, any> = {
    console,
    // UI reset timers (2.2 s on the Test button) do not need to fire in tests;
    // shorter timers still run so paints and microtasks behave normally.
    setTimeout: ((callback: (...args: any[]) => void, delay?: number, ...args: any[]) => {
      const ms = Number(delay ?? 0)
      if (ms >= 1000) return 0
      return setTimeout(callback, ms, ...args)
    }) as typeof setTimeout,
    clearTimeout,
    document,
    localStorage: storage,
    navigator: { platform: 'win32' },
    btoa: (value: string) => Buffer.from(String(value), 'binary').toString('base64'),
    atob: (value: string) => Buffer.from(String(value), 'base64').toString('binary'),
    prompt: () => null,
    confirm: () => false,
    requestAnimationFrame: (callback: (time: number) => void) => {
      rafId += 1
      const id = rafId
      setTimeout(() => callback(Date.now()), 0)
      return id
    },
  }
  sandbox.window = sandbox
  sandbox.turbocode = options.bridge
  const context = vm.createContext(sandbox)

  for (const file of ['diff.js', 'markdown.js', 'app.js']) {
    vm.runInContext(readFileSync(path.join(rendererDir, file), 'utf8'), context, {
      filename: file,
    })
  }

  return {
    document,
    window: sandbox,
    storage,
    flush: (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
}
