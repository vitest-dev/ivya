/**
 * Behavior ported from Playwright. Based on:
 *   vendor/playwright/tests/library/role-utils.spec.ts
 *   vendor/playwright/tests/library/selector-generator.spec.ts
 *   vendor/playwright/tests/page/selectors-*.spec.ts
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { server } from 'vitest/browser'
import { asLocator, getByRoleSelector, getByTestIdSelector, Ivya } from '../src'
import {
  generateAriaTree,
  matchAriaTree,
  parseAriaTemplate,
  renderAriaTree,
} from '../src/aria'
import {
  getAriaExpanded,
  getAriaRole,
  getElementAccessibleDescription,
  getElementAccessibleName,
} from '../src/publicUtils'

const defaultOptions = { ...Ivya.options }
const ivya = Ivya.create({ browser: server.browser as 'chromium' })

beforeEach(() => {
  Object.assign(Ivya.options, defaultOptions, { browser: server.browser })
})

afterEach(() => {
  document.body.innerHTML = ''
  Object.assign(Ivya.options, defaultOptions)
})

function render(html: string) {
  document.body.innerHTML = html
}
function $(selector: string) {
  return document.querySelector(selector)!
}
function name(selector: string) {
  return getElementAccessibleName($(selector), false)
}

describe('roles', () => {
  test('table headers', () => {
    render(`
      <table>
        <tr><th id="a">A</th><th id="b">B</th></tr>
        <tr><th id="c">C</th><td>1</td></tr>
      </table>
      <table><tr><th id="single">Only</th></tr></table>
    `)
    expect(getAriaRole($('#a'))).toBe('columnheader')
    expect(getAriaRole($('#b'))).toBe('columnheader')
    expect(getAriaRole($('#c'))).toBe('rowheader')
    expect(getAriaRole($('#single'))).toBe(null)
  })

  test('search element, search input and mixed-case roles', () => {
    render(`
      <search></search>
      <input type="search" list="missing">
      <div id="mixed" role="BuTTon"></div>
    `)
    expect(getAriaRole($('search'))).toBe('search')
    expect(getAriaRole($('input'))).toBe('searchbox')
    expect(getAriaRole($('#mixed'))).toBe('button')
  })
})

describe('accessible name', () => {
  test('ignores invalid aria-labelledby', () => {
    render(`<button aria-labelledby="missing">Text</button>`)
    expect(name('button')).toBe('Text')
  })

  test('meter, progress and number input', () => {
    render(`
      <label for="m">Meter</label><meter id="m"></meter>
      <label for="p">Progress</label><progress id="p"></progress>
      <input type="number" placeholder="Amount">
    `)
    expect(name('meter')).toBe('Meter')
    expect(name('progress')).toBe('Progress')
    expect(name('input')).toBe('Amount')
  })

  test('css content with attr() and alternative text', () => {
    render(`
      <style>
        #attr::before { content: attr(data-text) }
        #alt::before { content: "x" / "alternative" }
        #hidden::before { content: "hidden"; display: none }
      </style>
      <button id="attr" data-text="Hello "> world</button>
      <button id="alt"></button>
      <button id="hidden">visible</button>
    `)
    expect(name('#attr')).toBe('Hello world')
    expect(name('#alt')).toBe('alternative')
    expect(name('#hidden')).toBe('visible')
  })

  test('option and optgroup labels', () => {
    render(`
      <select size="3">
        <optgroup label="Sizes">
          <option id="labeled" label="Small">S</option>
          <option id="plain">Large</option>
        </optgroup>
      </select>
    `)
    // Released WebKit reports <optgroup> as not visible.
    if (server.browser !== 'webkit') {
      expect(name('optgroup')).toBe('Sizes')
    }
    expect(name('#labeled')).toBe('Small')
    expect(name('#plain')).toBe('Large')
  })

  test('public utils keep returning primitives', () => {
    render(`<button aria-description="Description">Name</button>`)
    expect(getElementAccessibleName($('button'), false)).toBe('Name')
    expect(getElementAccessibleDescription($('button'), false)).toBe('Description')
    expect(getAriaExpanded($('button'))).toBe('none')
    $('button').setAttribute('aria-expanded', 'false')
    expect(getAriaExpanded($('button'))).toBe(false)
  })
})

describe('selectors', () => {
  test('getByRole description', () => {
    render(`
      <button aria-description="First item">Delete</button>
      <button aria-description="Second item">Delete</button>
    `)
    const options = { name: 'Delete', description: 'second' }
    expect(ivya.queryAllByRole('button', options)).toEqual([
      document.querySelectorAll('button')[1],
    ])
    expect(ivya.queryAllByRole('button', { ...options, exact: true })).toEqual([])
    expect(ivya.queryAllByRole('button', { description: /^First/ })).toHaveLength(1)
    expect(asLocator('javascript', getByRoleSelector('button', options))).toBe(
      `getByRole('button', { name: 'Delete', description: 'second' })`
    )

    Ivya.options.exact = true
    expect(ivya.queryAllByRole('button', options)).toEqual([])
  })

  test('multiple test id attributes', () => {
    render(`<i data-pw="x"></i><b data-ti="x"></b><u data-testid="x"></u>`)
    Ivya.options.testIdAttribute = 'data-pw,data-ti'
    expect(ivya.queryAllByTestId('x')).toEqual([$('i'), $('b')])
    expect(
      asLocator('javascript', getByTestIdSelector('data-pw,data-ti', 'x'))
    ).toBe(`getByTestId('x')`)
    $('i').remove()
    expect(ivya.generateSelectorSimple($('b'))).toBe(
      'internal:testid=[data-ti="x"s]'
    )
  })

  test('visible=false matches hidden elements', () => {
    render(`<p>visible</p><p hidden>hidden</p>`)
    const [visible, hidden] = document.querySelectorAll('p')
    expect(ivya.queryLocatorSelectorAll('p >> visible=true')).toEqual([visible])
    expect(ivya.queryLocatorSelectorAll('p >> visible=false')).toEqual([hidden])
    expect(asLocator('javascript', 'p >> visible=false')).toBe(
      `locator('p').filter({ visible: false })`
    )
  })

  test('global and sticky regular expressions match every element', () => {
    render(`<p title="foo">foo</p><p title="foo">foo</p>`)
    expect(ivya.queryAllByText(/foo/g)).toHaveLength(2)
    expect(ivya.queryAllByTitle(/foo/y)).toHaveLength(2)
  })

  test('text is not split by comments', () => {
    render(`<p>Hello <!-- comment -->world</p>`)
    expect(ivya.queryLocatorSelector('text="Hello world"')).toBe($('p'))
  })

  test('closed details without native checkVisibility', () => {
    render(`<details><summary>Title</summary><button>Save</button></details>`)
    const checkVisibility = Element.prototype.checkVisibility
    // jsdom does not implement it
    Element.prototype.checkVisibility = undefined!
    try {
      expect(ivya.queryAllByRole('button')).toEqual([])
      $('details').setAttribute('open', '')
      expect(ivya.queryAllByRole('button')).toEqual([$('button')])
    } finally {
      Element.prototype.checkVisibility = checkVisibility
    }
  })

  test('iframe locator', () => {
    const enterFrame = 'internal:control=enter-frame'
    const testId = getByTestIdSelector('data-testid', 'frame')
    const print = (selector: string) => asLocator('javascript', selector)
    expect(print(`iframe >> ${enterFrame} >> button`)).toBe(
      `frameLocator('iframe').locator('button')`
    )
    expect(print(`iframe >> nth=0 >> ${enterFrame} >> button`)).toBe(
      `frameLocator('iframe').first().locator('button')`
    )
    expect(print(`iframe >> nth=1 >> ${enterFrame} >> button`)).toBe(
      `frameLocator('iframe').nth(1).locator('button')`
    )
    expect(print(`//iframe >> ${enterFrame} >> button`)).toBe(
      `frameLocator('//iframe').locator('button')`
    )
    expect(
      print(`#outer >> ${enterFrame} >> #inner >> ${enterFrame} >> button`)
    ).toBe(`frameLocator('#outer').frameLocator('#inner').locator('button')`)
    // There is no `frameLocator` equivalent for other selectors.
    expect(print(`${testId} >> ${enterFrame} >> button`)).toBe(
      `getByTestId('frame').contentFrame().locator('button')`
    )
  })
})

describe('selector generator', () => {
  test('uses description to disambiguate', () => {
    render(`
      <button aria-description="First">Delete</button>
      <button aria-description="Second">Delete</button>
    `)
    const button = document.querySelectorAll('button')[1]
    const selector = ivya.generateSelectorSimple(button)
    expect(ivya.queryLocatorSelector(selector)).toBe(button)
    expect(asLocator('javascript', selector)).toMatchInlineSnapshot(
      `"getByRole('button', { name: 'Delete', description: 'Second' })"`
    )
  })

  test('ignores icon font names', () => {
    render(`<style>button::before { content: "\uE000" }</style><button></button>`)
    expect(ivya.generateSelectorSimple($('button'))).toBe('internal:role=button')
  })
})

describe('aria snapshot', () => {
  function capture(html: string) {
    render(html)
    return generateAriaTree(document.body)
  }

  test('invalid and required', () => {
    const tree = capture(`
      <input aria-label="A" required aria-invalid="true">
      <input aria-label="B" aria-invalid="spelling">
    `)
    expect(`\n${renderAriaTree(tree)}\n`).toMatchInlineSnapshot(`
      "
      - textbox "A" [invalid] [required]
      - textbox "B" [invalid=spelling]
      "
    `)

    const matching = '- textbox "A" [invalid] [required]'
    expect(matchAriaTree(tree, parseAriaTemplate(matching))).toEqual({
      pass: true,
      resolved: matching,
    })
    // Attributes missing from the template are not asserted.
    expect(matchAriaTree(tree, parseAriaTemplate('- textbox "A"')).pass).toBe(true)
    expect(
      matchAriaTree(tree, parseAriaTemplate('- textbox "B" [required]')).pass
    ).toBe(false)
  })

  test('explicit empty name', () => {
    const template = parseAriaTemplate('- button ""')
    expect(matchAriaTree(capture('<button>Save</button>'), template).pass).toBe(
      false
    )
    expect(matchAriaTree(capture('<button></button>'), template)).toEqual({
      pass: true,
      resolved: '- button ""',
    })
  })

  test('quoted /url: is a literal', () => {
    const literal = '- link "Docs":\n  - /url: "/docs/"'
    const tree = capture('<a href="/docs/">Docs</a>')
    expect(renderAriaTree(tree)).toBe(literal)
    expect(matchAriaTree(tree, parseAriaTemplate(literal))).toEqual({
      pass: true,
      resolved: literal,
    })
    const other = capture('<a href="/other/docs/">Docs</a>')
    expect(matchAriaTree(other, parseAriaTemplate(literal)).pass).toBe(false)
    // Not quoted, so it is a regular expression.
    const regex = '- link "Docs":\n  - /url: /docs/'
    expect(matchAriaTree(other, parseAriaTemplate(regex)).pass).toBe(true)
  })

  test('unknown property', () => {
    expect(() => parseAriaTemplate('- link:\n  - /href: foo')).toThrow(
      'Unknown property "/href"'
    )
  })

  test('data urls are truncated', () => {
    const tree = capture('<a href="data:text/plain;base64,AAAA">File</a>')
    expect(renderAriaTree(tree)).toContain('/url: data:text/plain;base64,…')
  })

  test('text that is not rendered is skipped', () => {
    const tree = capture('<details><summary>Title</summary>Closed</details>')
    expect(renderAriaTree(tree)).not.toContain('Closed')
  })

  // Released WebKit reports <optgroup> as not visible.
  test.skipIf(server.browser === 'webkit')('optgroup content', () => {
    const tree = capture(
      '<select size="3"><optgroup label="Sizes"><option>Small</option></optgroup></select>'
    )
    expect(`\n${renderAriaTree(tree)}\n`).toMatchInlineSnapshot(`
      "
      - listbox:
        - group "Sizes":
          - option "Small"
      "
    `)
  })
})
