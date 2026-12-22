/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// copied from https://github.com/microsoft/playwright/blob/3e38e4b306c5b944b6efe854ab6c9c9a2f94b52a/packages/isomorphic/locatorGenerators.ts
// removed support for all languages except javascript

import { escapeWithQuotes, normalizeEscapedRegexQuotes } from './stringUtils'
import type { NestedSelectorBody, ParsedSelector } from './selectorParser'
import {
  parseAttributeSelector,
  parseSelector,
  stringifySelector,
} from './selectorParser'
import { Ivya } from '.'

export type Language = 'javascript'
export type LocatorType =
  | 'default'
  | 'role'
  | 'text'
  | 'label'
  | 'placeholder'
  | 'alt'
  | 'title'
  | 'test-id'
  | 'nth'
  | 'first'
  | 'last'
  | 'visible'
  | 'filter-visible'
  | 'has-text'
  | 'has-not-text'
  | 'has'
  | 'hasNot'
  | 'frame'
  | 'frame-locator'
  | 'any-frame'
  | 'and'
  | 'or'
  | 'chain'
export type LocatorBase = 'page' | 'locator' | 'frame-locator'
export type Quote = "'" | '"' | '`'

interface LocatorOptions {
  attrs?: { name: string; value: string | boolean | number }[]
  exact?: boolean
  name?: string | RegExp
  description?: string | RegExp
  hasText?: string | RegExp
  hasNotText?: string | RegExp
}
export interface LocatorFactory {
  generateLocator: (
    base: LocatorBase,
    kind: LocatorType,
    body: string | RegExp,
    options?: LocatorOptions
  ) => string
  chainLocators: (locators: string[]) => string
}

export function asLocatorDescription(lang: Language, selector: string): string {
  try {
    const parsed = parseSelector(selector)
    const customDescription = parseCustomDescription(parsed)
    if (customDescription) {
      return customDescription
    }
    return innerAsLocators(new generators[lang](), parsed, false, 1)[0]
  } catch (e) {
    // Tolerate invalid input.
    return selector
  }
}

export function locatorCustomDescription(selector: string): string | undefined {
  try {
    const parsed = parseSelector(selector)
    return parseCustomDescription(parsed)
  } catch (e) {
    return undefined
  }
}

function parseCustomDescription(parsed: ParsedSelector): string | undefined {
  const lastPart = parsed.parts[parsed.parts.length - 1]
  if (lastPart?.name === 'internal:describe') {
    const description = JSON.parse(lastPart.body as string)
    if (typeof description === 'string') {
      return description
    }
  }
  return undefined
}

export function asLocator(
  lang: Language,
  selector: string,
  isFrameLocator: boolean = false
): string {
  return asLocators(lang, selector, isFrameLocator, 1)[0]
}

function asLocators(
  lang: Language,
  selector: string,
  isFrameLocator: boolean = false,
  maxOutputSize = 20,
  preferredQuote?: Quote
): string[] {
  try {
    // eslint-disable-next-line ts/no-use-before-define
    return innerAsLocators(
      new generators[lang](preferredQuote),
      parseSelector(selector),
      isFrameLocator,
      maxOutputSize
    )
  } catch (e) {
    // Tolerate invalid input.
    return [selector]
  }
}

function innerAsLocators(
  factory: LocatorFactory,
  parsed: ParsedSelector,
  isFrameLocator: boolean = false,
  maxOutputSize = 20
): string[] {
  const parts = [...parsed.parts]
  // DIVERGENCE(playwright): `frameLocator(selector)` is preferred over `locator(selector).contentFrame()`.
  // frameLocator('iframe').first() is actually "iframe >> nth=0 >> internal:control=enter-frame",
  // so turn it into "iframe >> internal:control=enter-frame >> nth=0" to generate it.
  for (let index = 1; index < parts.length - 1; index++) {
    if (
      parts[index].name === 'nth' &&
      ['xpath', 'css'].includes(parts[index - 1].name) &&
      parts[index + 1].name === 'internal:control' &&
      (parts[index + 1].body as string) === 'enter-frame'
    ) {
      const [nth] = parts.splice(index, 1)
      parts.splice(index + 1, 0, nth)
    }
  }

  const tokens: string[][] = []
  let nextBase: LocatorBase = isFrameLocator ? 'frame-locator' : 'page'
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]
    const base = nextBase
    nextBase = 'locator'

    if (part.name === 'internal:describe') {
      continue
    }
    if (part.name === 'nth') {
      if (part.body === '0') {
        tokens.push([
          factory.generateLocator(base, 'first', ''),
          factory.generateLocator(base, 'nth', '0'),
        ])
      } else if (part.body === '-1') {
        tokens.push([
          factory.generateLocator(base, 'last', ''),
          factory.generateLocator(base, 'nth', '-1'),
        ])
      } else {
        tokens.push([factory.generateLocator(base, 'nth', part.body as string)])
      }
      continue
    }
    if (part.name === 'visible') {
      const tokenList: string[] = []
      if (part.body === 'true') {
        tokenList.push(factory.generateLocator(base, 'visible', ''))
      }
      tokenList.push(
        factory.generateLocator(base, 'filter-visible', part.body as string),
        factory.generateLocator(base, 'default', `visible=${part.body}`)
      )
      tokens.push(tokenList)
      continue
    }
    if (part.name === 'internal:text') {
      const { exact, text } = detectExact(part.body as string)
      tokens.push([factory.generateLocator(base, 'text', text, { exact })])
      continue
    }
    if (part.name === 'internal:has-text') {
      const { exact, text } = detectExact(part.body as string)
      // There is no locator equivalent for strict has-text, leave it as is.
      if (!exact) {
        tokens.push([factory.generateLocator(base, 'has-text', text, { exact })])
        continue
      }
    }
    if (part.name === 'internal:has-not-text') {
      const { exact, text } = detectExact(part.body as string)
      // There is no locator equivalent for strict has-not-text, leave it as is.
      if (!exact) {
        tokens.push([factory.generateLocator(base, 'has-not-text', text, { exact })])
        continue
      }
    }
    if (part.name === 'internal:has') {
      const inners = innerAsLocators(
        factory,
        (part.body as NestedSelectorBody).parsed,
        false,
        maxOutputSize
      )
      tokens.push(inners.map((inner) => factory.generateLocator(base, 'has', inner)))
      continue
    }
    if (part.name === 'internal:has-not') {
      const inners = innerAsLocators(
        factory,
        (part.body as NestedSelectorBody).parsed,
        false,
        maxOutputSize
      )
      tokens.push(
        inners.map((inner) => factory.generateLocator(base, 'hasNot', inner))
      )
      continue
    }
    if (part.name === 'internal:and') {
      const inners = innerAsLocators(
        factory,
        (part.body as NestedSelectorBody).parsed,
        false,
        maxOutputSize
      )
      tokens.push(inners.map((inner) => factory.generateLocator(base, 'and', inner)))
      continue
    }
    if (part.name === 'internal:or') {
      const inners = innerAsLocators(
        factory,
        (part.body as NestedSelectorBody).parsed,
        false,
        maxOutputSize
      )
      tokens.push(inners.map((inner) => factory.generateLocator(base, 'or', inner)))
      continue
    }
    if (part.name === 'internal:chain') {
      const inners = innerAsLocators(
        factory,
        (part.body as NestedSelectorBody).parsed,
        false,
        maxOutputSize
      )
      tokens.push(
        inners.map((inner) => factory.generateLocator(base, 'chain', inner))
      )
      continue
    }
    if (part.name === 'internal:label') {
      const { exact, text } = detectExact(part.body as string)
      tokens.push([factory.generateLocator(base, 'label', text, { exact })])
      continue
    }
    if (part.name === 'internal:role') {
      const attrSelector = parseAttributeSelector(part.body as string, true)
      const options: LocatorOptions = { attrs: [] }
      for (const attr of attrSelector.attributes) {
        if (attr.name === 'name' || attr.name === 'description') {
          // Only string values carry exactness, regular expressions are used as is.
          if (typeof attr.value === 'string') {
            if (
              options.exact !== undefined &&
              options.exact !== attr.caseSensitive
            ) {
              throw new Error(
                `Conflicting exactness in internal:role selector: ${stringifySelector({ parts: [part] })}`
              )
            }
            options.exact = attr.caseSensitive
          }
          options[attr.name] = attr.value
        } else {
          if (attr.name === 'level' && typeof attr.value === 'string') {
            attr.value = +attr.value
          }
          options.attrs!.push({
            name: attr.name === 'include-hidden' ? 'includeHidden' : attr.name,
            value: attr.value,
          })
        }
      }
      tokens.push([
        factory.generateLocator(base, 'role', attrSelector.name, options),
      ])
      continue
    }
    if (part.name === 'internal:testid') {
      const attrSelector = parseAttributeSelector(part.body as string, true)
      const { value } = attrSelector.attributes[0]
      tokens.push([factory.generateLocator(base, 'test-id', value)])
      continue
    }
    if (part.name === 'internal:attr') {
      const attrSelector = parseAttributeSelector(part.body as string, true)
      const { name, value, caseSensitive } = attrSelector.attributes[0]
      const text = value as string | RegExp
      const exact = !!caseSensitive
      if (name === 'placeholder') {
        tokens.push([factory.generateLocator(base, 'placeholder', text, { exact })])
        continue
      }
      if (name === 'alt') {
        tokens.push([factory.generateLocator(base, 'alt', text, { exact })])
        continue
      }
      if (name === 'title') {
        tokens.push([factory.generateLocator(base, 'title', text, { exact })])
        continue
      }
    }
    if (part.name === 'internal:control' && (part.body as string) === 'any-frame') {
      tokens.push([factory.generateLocator(base, 'any-frame', '')])
      nextBase = 'frame-locator'
      continue
    }
    if (
      part.name === 'internal:control' &&
      (part.body as string) === 'enter-frame'
    ) {
      // transform last tokens from `${selector}` into `frameLocator(${selector})` and `${selector}.contentFrame()`
      const lastTokens = tokens[tokens.length - 1]
      const lastPart = parts[index - 1]

      const transformed = lastTokens.map((token) =>
        factory.chainLocators([token, factory.generateLocator(base, 'frame', '')])
      )
      if (['xpath', 'css'].includes(lastPart.name)) {
        // DIVERGENCE(playwright): `frameLocator` goes first, so `asLocator` prints it.
        transformed.unshift(
          factory.generateLocator(
            base,
            'frame-locator',
            stringifySelector({ parts: [lastPart] })
          ),
          factory.generateLocator(
            base,
            'frame-locator',
            stringifySelector({ parts: [lastPart] }, true)
          )
        )
      }

      lastTokens.splice(0, lastTokens.length, ...transformed)
      nextBase = 'frame-locator'
      continue
    }

    const nextPart = parts[index + 1]

    const selectorPart = stringifySelector({ parts: [part] })
    const locatorPart = factory.generateLocator(base, 'default', selectorPart)

    if (
      nextPart &&
      ['internal:has-text', 'internal:has-not-text'].includes(nextPart.name)
    ) {
      const { exact, text } = detectExact(nextPart.body as string)
      // There is no locator equivalent for strict has-text and has-not-text, leave it as is.
      if (!exact) {
        const nextLocatorPart = factory.generateLocator(
          'locator',
          nextPart.name === 'internal:has-text' ? 'has-text' : 'has-not-text',
          text,
          { exact }
        )
        const options: LocatorOptions = {}
        if (nextPart.name === 'internal:has-text') {
          options.hasText = text
        } else {
          options.hasNotText = text
        }
        const combinedPart = factory.generateLocator(
          base,
          'default',
          selectorPart,
          options
        )
        // Two options:
        // - locator('div').filter({ hasText: 'foo' })
        // - locator('div', { hasText: 'foo' })
        tokens.push([
          factory.chainLocators([locatorPart, nextLocatorPart]),
          combinedPart,
        ])
        index++
        continue
      }
    }

    // Selectors can be prefixed with engine name, e.g. xpath=//foo
    let locatorPartWithEngine: string | undefined
    if (['xpath', 'css'].includes(part.name)) {
      const selectorPart = stringifySelector(
        { parts: [part] },
        /* forceEngineName */ true
      )
      locatorPartWithEngine = factory.generateLocator(base, 'default', selectorPart)
    }

    tokens.push([locatorPart, locatorPartWithEngine].filter(Boolean) as string[])
  }

  return combineTokens(factory, tokens, maxOutputSize)
}

function combineTokens(
  factory: LocatorFactory,
  tokens: string[][],
  maxOutputSize: number
): string[] {
  const currentTokens = tokens.map(() => '')
  const result: string[] = []

  const visit = (index: number) => {
    if (index === tokens.length) {
      result.push(factory.chainLocators(currentTokens))
      return result.length < maxOutputSize
    }
    for (const taken of tokens[index]) {
      currentTokens[index] = taken
      if (!visit(index + 1)) {
        return false
      }
    }
    return true
  }

  visit(0)
  return result
}

function detectExact(text: string): { exact?: boolean; text: string | RegExp } {
  let exact = false
  const match = text.match(/^\/(.*)\/([dgimsuvy]*)$/)
  if (match) {
    return { text: new RegExp(match[1], match[2]) }
  }
  if (text.endsWith('"')) {
    text = JSON.parse(text)
    exact = true
  } else if (text.endsWith('"s')) {
    text = JSON.parse(text.substring(0, text.length - 1))
    exact = true
  } else if (text.endsWith('"i')) {
    text = JSON.parse(text.substring(0, text.length - 1))
    exact = false
  }
  return { exact, text }
}

export class JavaScriptLocatorFactory implements LocatorFactory {
  constructor(private preferredQuote?: Quote) {}

  generateLocator(
    base: LocatorBase,
    kind: LocatorType,
    body: string | RegExp,
    options: LocatorOptions = {}
  ): string {
    switch (kind) {
      case 'default':
        if (options.hasText !== undefined) {
          return `locator(${this.quote(body as string)}, { hasText: ${this.toHasText(options.hasText)} })`
        }
        if (options.hasNotText !== undefined) {
          return `locator(${this.quote(body as string)}, { hasNotText: ${this.toHasText(options.hasNotText)} })`
        }
        return `locator(${this.quote(body as string)})`
      case 'frame-locator':
        return `frameLocator(${this.quote(body as string)})`
      case 'frame':
        return `contentFrame()`
      case 'any-frame':
        return `frameLocator()`
      case 'nth':
        return `nth(${body})`
      case 'first':
        return `first()`
      case 'last':
        return `last()`
      case 'visible':
        return `visible()`
      case 'filter-visible':
        return `filter({ visible: ${body === 'true' ? 'true' : 'false'} })`
      case 'role': {
        const attrs: string[] = []
        if (isRegExp(options.name)) {
          attrs.push(`name: ${this.regexToSourceString(options.name)}`)
        } else if (typeof options.name === 'string') {
          attrs.push(`name: ${this.quote(options.name)}`)
        }
        if (isRegExp(options.description)) {
          attrs.push(`description: ${this.regexToSourceString(options.description)}`)
        } else if (typeof options.description === 'string') {
          attrs.push(`description: ${this.quote(options.description)}`)
        }
        if (
          options.exact != null &&
          Ivya.options.exact !== options.exact &&
          (typeof options.name === 'string' ||
            typeof options.description === 'string')
        ) {
          attrs.push(`exact: ${options.exact}`)
        }
        for (const { name, value } of options.attrs!) {
          attrs.push(
            `${name}: ${typeof value === 'string' ? this.quote(value) : value}`
          )
        }
        const attrString = attrs.length ? `, { ${attrs.join(', ')} }` : ''
        return `getByRole(${this.quote(body as string)}${attrString})`
      }
      case 'has-text':
        return `filter({ hasText: ${this.toHasText(body)} })`
      case 'has-not-text':
        return `filter({ hasNotText: ${this.toHasText(body)} })`
      case 'has':
        return `filter({ has: ${body} })`
      case 'hasNot':
        return `filter({ hasNot: ${body} })`
      case 'and':
        return `and(${body})`
      case 'or':
        return `or(${body})`
      case 'chain':
        return `locator(${body})`
      case 'test-id': {
        // special use case in vitest-browser-* packages
        const value = this.toTestIdValue(body)
        if (value.startsWith("'__vitest_") && value.endsWith("__'")) {
          return 'page'
        }
        return `getByTestId(${value})`
      }
      case 'text':
        return this.toCallWithExact('getByText', body, !!options.exact)
      case 'alt':
        return this.toCallWithExact('getByAltText', body, !!options.exact)
      case 'placeholder':
        return this.toCallWithExact('getByPlaceholder', body, !!options.exact)
      case 'label':
        return this.toCallWithExact('getByLabel', body, !!options.exact)
      case 'title':
        return this.toCallWithExact('getByTitle', body, !!options.exact)
      default:
        throw new Error(`Unknown selector kind ${kind}`)
    }
  }

  chainLocators(locators: string[]): string {
    return locators.join('.')
  }

  private regexToSourceString(re: RegExp) {
    return normalizeEscapedRegexQuotes(String(re))
  }

  private toCallWithExact(method: string, body: string | RegExp, exact?: boolean) {
    if (isRegExp(body)) {
      return `${method}(${this.regexToSourceString(body)})`
    }
    return exact != null && Ivya.options.exact !== exact
      ? `${method}(${this.quote(body)}, { exact: ${exact} })`
      : `${method}(${this.quote(body)})`
  }

  private toHasText(body: string | RegExp) {
    if (isRegExp(body)) {
      return this.regexToSourceString(body)
    }
    return this.quote(body)
  }

  private toTestIdValue(value: string | RegExp): string {
    if (isRegExp(value)) {
      return this.regexToSourceString(value)
    }
    return this.quote(value)
  }

  private quote(text: string) {
    return escapeWithQuotes(text, this.preferredQuote ?? "'")
  }
}

const generators: Record<Language, new (preferredQuote?: Quote) => LocatorFactory> =
  {
    javascript: JavaScriptLocatorFactory,
  }

function isRegExp(obj: any): obj is RegExp {
  return obj instanceof RegExp
}
