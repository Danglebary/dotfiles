import { assertCondition, unreachable } from './assert'

const OPTION_PREFIX = '-'
const LONG_OPTION_PREFIX = '--'
const OPTION_END = '--'
const VALUE_SEPARATOR = '='
const SHORT_OPTION_LENGTH = 2
const PREFIX_LENGTH = 1

export const dashPrefixes: readonly string[] = [OPTION_PREFIX]
const OPTION_AND_VALUE_WORD_COUNT = 2

export const OptionValueRule = {
  none: 'none',
  required: 'required',
  optional: 'optional',
} as const
export type OptionValueRule = (typeof OptionValueRule)[keyof typeof OptionValueRule]

export type OptionTable = {
  readonly rules: ReadonlyMap<string, OptionValueRule>
  readonly prefixes: readonly string[]
  readonly ending: ReadonlySet<string>
  readonly isInterleaved: boolean
}

export const OptionValueKind = {
  absent: 'absent',
  attached: 'attached',
  separate: 'separate',
} as const

export type OptionValue =
  | { readonly kind: typeof OptionValueKind.absent }
  | { readonly kind: typeof OptionValueKind.attached; readonly text: string }
  | { readonly kind: typeof OptionValueKind.separate; readonly text: string; readonly wordIndex: number }

export const OptionItemKind = {
  option: 'option',
  operand: 'operand',
} as const

export type OptionItem =
  | {
      readonly kind: typeof OptionItemKind.option
      readonly name: string
      readonly wordIndex: number
      readonly value: OptionValue
    }
  | { readonly kind: typeof OptionItemKind.operand; readonly wordIndex: number }

export const OptionEndKind = {
  complete: 'complete',
  unknown: 'unknown',
  valueMissing: 'valueMissing',
} as const

export type OptionEnd =
  | { readonly kind: typeof OptionEndKind.complete }
  | { readonly kind: typeof OptionEndKind.unknown; readonly name: string; readonly wordIndex: number }
  | { readonly kind: typeof OptionEndKind.valueMissing; readonly name: string; readonly wordIndex: number }

export type OptionReading = ReturnType<typeof optionReading>

const WordReadingKind = {
  continued: 'continued',
  stopped: 'stopped',
} as const

type WordReading =
  | {
      readonly kind: typeof WordReadingKind.continued
      readonly options: readonly OptionItem[]
      readonly wordCount: number
    }
  | { readonly kind: typeof WordReadingKind.stopped; readonly options: readonly OptionItem[]; readonly end: OptionEnd }

export function optionReading(options: { readonly words: readonly string[]; readonly table: OptionTable }) {
  const words = options.words
  const table = options.table
  const items: OptionItem[] = []
  let isOptionEnded = false
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    const wordIndex = index
    if (isOptionEnded) {
      items.push({ kind: OptionItemKind.operand, wordIndex })
      index += 1
      continue
    }
    if (word === OPTION_END) {
      isOptionEnded = true
      index += 1
      continue
    }
    if (!isTableOptionWord({ word, table })) {
      items.push({ kind: OptionItemKind.operand, wordIndex })
      isOptionEnded = !table.isInterleaved
      index += 1
      continue
    }
    const reading = optionWordReading({ words, wordIndex, table })
    for (const option of reading.options) {
      items.push(option)
    }
    switch (reading.kind) {
      case WordReadingKind.stopped:
        assertCondition(reading.end.kind !== OptionEndKind.complete, 'a stopped reading ends short of complete')
        return { items, end: reading.end }
      case WordReadingKind.continued:
        assertCondition(reading.wordCount > 0, 'a read option word moves the reading forward')
        index += reading.wordCount
        isOptionEnded = isEndingRead({ options: reading.options, table })
        break
      default:
        reading satisfies never
        return unreachable(reading)
    }
  }
  assertCondition(index === words.length, 'the reading ends at the last word')
  const complete: OptionEnd = { kind: OptionEndKind.complete }
  return { items, end: complete }
}

export function optionTable(options: {
  readonly flags: readonly string[]
  readonly required: readonly string[]
  readonly optional: readonly string[]
  readonly ending: readonly string[]
  readonly prefixes: readonly string[]
  readonly isInterleaved: boolean
}): OptionTable {
  for (const prefix of options.prefixes) {
    assertCondition(prefix.length === PREFIX_LENGTH, `an option prefix is one character: ${prefix}`)
  }
  const rules = new Map<string, OptionValueRule>()
  const groups: readonly { readonly names: readonly string[]; readonly rule: OptionValueRule }[] = [
    { names: options.flags, rule: OptionValueRule.none },
    { names: options.required, rule: OptionValueRule.required },
    { names: options.optional, rule: OptionValueRule.optional },
  ]
  for (const group of groups) {
    for (const name of group.names) {
      assertCondition(
        isOptionName({ name, prefixes: options.prefixes }),
        `an option table names options with their prefixes: ${name}`,
      )
      assertCondition(!rules.has(name), `an option table names each option once: ${name}`)
      rules.set(name, group.rule)
    }
  }
  const ending = new Set<string>()
  for (const name of options.ending) {
    assertCondition(rules.get(name) === OptionValueRule.required, `an option ending the reading takes a value: ${name}`)
    assertCondition(!ending.has(name), `an option table names each ending option once: ${name}`)
    ending.add(name)
  }
  return { rules, prefixes: options.prefixes, ending, isInterleaved: options.isInterleaved }
}

export function isOptionWord(text: string) {
  if (!text.startsWith(OPTION_PREFIX)) {
    return false
  }
  return text.length > OPTION_PREFIX.length
}

function isLongOptionWord(text: string) {
  if (!text.startsWith(LONG_OPTION_PREFIX)) {
    return false
  }
  return text.length > LONG_OPTION_PREFIX.length
}

export function optionBody(text: string) {
  assertCondition(isOptionWord(text), 'an option body is read from an option word')
  return text.slice(OPTION_PREFIX.length)
}

function optionName(text: string) {
  assertCondition(isOptionWord(text), 'an option name is read from an option word')
  const separatorIndex = text.indexOf(VALUE_SEPARATOR)
  if (separatorIndex < 0) {
    return text
  }
  return text.slice(0, separatorIndex)
}

function isOptionName(options: { readonly name: string; readonly prefixes: readonly string[] }) {
  const name = options.name
  if (name === OPTION_END) {
    return false
  }
  if (name.includes(VALUE_SEPARATOR)) {
    return false
  }
  if (isLongOptionWord(name)) {
    return options.prefixes.includes(OPTION_PREFIX)
  }
  if (name.length !== SHORT_OPTION_LENGTH) {
    return false
  }
  const prefix = name.slice(0, PREFIX_LENGTH)
  return options.prefixes.includes(prefix)
}

function isTableOptionWord(options: { readonly word: string; readonly table: OptionTable }) {
  const word = options.word
  if (word.length <= PREFIX_LENGTH) {
    return false
  }
  const prefix = word.slice(0, PREFIX_LENGTH)
  return options.table.prefixes.includes(prefix)
}

function isEndingRead(options: { readonly options: readonly OptionItem[]; readonly table: OptionTable }) {
  const read = options.options
  const last = read.at(-1)
  assertCondition(last !== undefined, 'a continued reading reads an option')
  for (const option of read.slice(0, -1)) {
    assertCondition(option.kind === OptionItemKind.option, 'a word reading reads only options')
    assertCondition(!options.table.ending.has(option.name), 'an option ending the reading is the last its word reads')
  }
  assertCondition(last.kind === OptionItemKind.option, 'a word reading reads only options')
  return options.table.ending.has(last.name)
}

function optionWordReading(options: {
  readonly words: readonly string[]
  readonly wordIndex: number
  readonly table: OptionTable
}) {
  const word = options.words[options.wordIndex]
  assertCondition(word !== undefined, 'an option word stands at its index')
  assertCondition(isTableOptionWord({ word, table: options.table }), 'an option word is read as options')
  if (isLongOptionWord(word)) {
    return longOptionReading(options)
  }
  return clusterReading(options)
}

function longOptionReading(options: {
  readonly words: readonly string[]
  readonly wordIndex: number
  readonly table: OptionTable
}): WordReading {
  const wordIndex = options.wordIndex
  const word = options.words[wordIndex]
  assertCondition(word !== undefined, 'a long option word stands at its index')
  const name = optionName(word)
  const isValueAttached = name.length < word.length
  const attachedText = word.slice(name.length + VALUE_SEPARATOR.length)
  const rule = options.table.rules.get(name)
  if (rule === undefined) {
    return stopped({ options: [], end: { kind: OptionEndKind.unknown, name, wordIndex } })
  }
  switch (rule) {
    case OptionValueRule.none:
      if (isValueAttached) {
        return stopped({ options: [], end: { kind: OptionEndKind.unknown, name, wordIndex } })
      }
      return continued({ options: [absentOption({ name, wordIndex })], wordCount: 1 })
    case OptionValueRule.optional:
      if (isValueAttached) {
        return continued({ options: [attachedOption({ name, wordIndex, text: attachedText })], wordCount: 1 })
      }
      return continued({ options: [absentOption({ name, wordIndex })], wordCount: 1 })
    case OptionValueRule.required:
      if (isValueAttached) {
        return continued({ options: [attachedOption({ name, wordIndex, text: attachedText })], wordCount: 1 })
      }
      return separateReading({ words: options.words, name, wordIndex, options: [] })
    default:
      rule satisfies never
      return unreachable(rule)
  }
}

function clusterReading(options: {
  readonly words: readonly string[]
  readonly wordIndex: number
  readonly table: OptionTable
}): WordReading {
  const wordIndex = options.wordIndex
  const word = options.words[wordIndex]
  assertCondition(word !== undefined, 'a cluster word stands at its index')
  const prefix = word.slice(0, PREFIX_LENGTH)
  assertCondition(options.table.prefixes.includes(prefix), 'a cluster word starts with a prefix of its table')
  const letters = Array.from(word.slice(PREFIX_LENGTH))
  const read: OptionItem[] = []
  for (const [letterIndex, letter] of letters.entries()) {
    const name = `${prefix}${letter}`
    const rule = options.table.rules.get(name)
    if (rule === undefined) {
      return stopped({ options: read, end: { kind: OptionEndKind.unknown, name, wordIndex } })
    }
    const restLetters = letters.slice(letterIndex + 1)
    const rest = restLetters.join('')
    switch (rule) {
      case OptionValueRule.none:
        read.push(absentOption({ name, wordIndex }))
        break
      case OptionValueRule.optional:
        if (rest === '') {
          read.push(absentOption({ name, wordIndex }))
          return continued({ options: read, wordCount: 1 })
        }
        read.push(attachedOption({ name, wordIndex, text: rest }))
        return continued({ options: read, wordCount: 1 })
      case OptionValueRule.required:
        if (rest === '') {
          return separateReading({ words: options.words, name, wordIndex, options: read })
        }
        read.push(attachedOption({ name, wordIndex, text: rest }))
        return continued({ options: read, wordCount: 1 })
      default:
        rule satisfies never
        return unreachable(rule)
    }
  }
  return continued({ options: read, wordCount: 1 })
}

function separateReading(options: {
  readonly words: readonly string[]
  readonly name: string
  readonly wordIndex: number
  readonly options: readonly OptionItem[]
}) {
  const name = options.name
  const wordIndex = options.wordIndex
  const valueIndex = wordIndex + 1
  const text = options.words[valueIndex]
  if (text === undefined) {
    assertCondition(valueIndex === options.words.length, 'only the word past the last is missing')
    return stopped({ options: options.options, end: { kind: OptionEndKind.valueMissing, name, wordIndex } })
  }
  const option: OptionItem = {
    kind: OptionItemKind.option,
    name,
    wordIndex,
    value: { kind: OptionValueKind.separate, text, wordIndex: valueIndex },
  }
  const read = [...options.options, option]
  return continued({ options: read, wordCount: OPTION_AND_VALUE_WORD_COUNT })
}

function absentOption(options: { readonly name: string; readonly wordIndex: number }) {
  const option: OptionItem = {
    kind: OptionItemKind.option,
    name: options.name,
    wordIndex: options.wordIndex,
    value: { kind: OptionValueKind.absent },
  }
  return option
}

function attachedOption(options: { readonly name: string; readonly wordIndex: number; readonly text: string }) {
  const option: OptionItem = {
    kind: OptionItemKind.option,
    name: options.name,
    wordIndex: options.wordIndex,
    value: { kind: OptionValueKind.attached, text: options.text },
  }
  return option
}

function continued(options: { readonly options: readonly OptionItem[]; readonly wordCount: number }) {
  const reading: WordReading = { kind: WordReadingKind.continued, options: options.options, wordCount: options.wordCount }
  return reading
}

function stopped(options: { readonly options: readonly OptionItem[]; readonly end: OptionEnd }) {
  const reading: WordReading = { kind: WordReadingKind.stopped, options: options.options, end: options.end }
  return reading
}
