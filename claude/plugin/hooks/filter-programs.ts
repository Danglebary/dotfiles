import { assertCondition, unreachable } from './assert'
import type { OptionItem } from './command-options'
import { dashPrefixes, OptionEndKind, OptionItemKind, OptionValueKind, optionReading, optionTable } from './command-options'

const SED_SEPARATORS = ' \t\n;{}!'
const SED_ADDRESS_NUMBER_PATTERN = /[0-9$~+]/
const SED_BLANKS = ' \t'
const SED_PLAIN_COMMANDS = '=dDgGhHnNpPxzF'
const SED_LINE_COMMANDS = 'rRwW#'
const SED_LABEL_COMMANDS = 'btTv:'
const SED_TEXT_COMMANDS = 'aic'
const SED_NUMBER_COMMANDS = 'qQlL'
const SED_FLAG_ENDS = ';\n}'
const SED_EXECUTE = 'e'
const SED_SUBSTITUTE = 's'
const SED_TRANSLITERATE = 'y'
const SED_WRITE_FLAG = 'w'
const SED_REGEX_DELIMITER = '/'
const SED_CUSTOM_DELIMITER = '\\'
const SED_ADDRESS_RANGE = ','
const SED_ADDRESS_FLAGS = 'IM'
const SED_LINE_CONTINUATION = '\\'
const AWK_COMMAND_FUNCTION = 'system'
const AWK_PIPE = '|'
const AWK_DIRECTIVE = '@'
const AWK_STRING_DELIMITER = '"'
const AWK_REGEX_DELIMITER = '/'
const AWK_IDENTIFIER_START_PATTERN = /[A-Za-z_]/
const AWK_IDENTIFIER_PATTERN = /[A-Za-z0-9_]/
const AWK_BLANK_PATTERN = /\s/
const awkRegexPrecedingTokens: readonly string[] = ['', '(', ',', '{', '}', ';', '~', '!', '&', '|', '=', '?', ':', '\n']
const sedScriptOptions: readonly string[] = ['-e', '--expression']
const sedFileOptions: readonly string[] = ['-f', '--file']
const sedTable = optionTable({
  flags: [
    '-n',
    '--quiet',
    '--silent',
    '--debug',
    '--follow-symlinks',
    '--posix',
    '-E',
    '-r',
    '--regexp-extended',
    '-s',
    '--separate',
    '--sandbox',
    '-u',
    '--unbuffered',
    '-z',
    '--null-data',
    '-b',
    '--help',
    '--version',
  ],
  required: [...sedScriptOptions, ...sedFileOptions, '-l', '--line-length'],
  optional: ['-i', '--in-place'],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: true,
})
const awkFileOptions: readonly string[] = ['-f', '--file']
const awkTable = optionTable({
  flags: [],
  required: [...awkFileOptions, '-F', '-v'],
  optional: [],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: false,
})

export const FilterReadingKind = {
  executing: 'executing',
  inert: 'inert',
} as const

/**
 * Whether a filter program may execute a command, and where it may, the indexes of the operands holding its
 * program text; every operand is named where the reader cannot tell program text from input files.
 */
export type FilterReading =
  | { readonly kind: typeof FilterReadingKind.executing; readonly programIndexes: readonly number[] }
  | { readonly kind: typeof FilterReadingKind.inert }

type SedScript = { readonly index: number; readonly text: string }

export function sedReading(operands: readonly string[]): FilterReading {
  const everyIndex = Array.from(operands.keys())
  const reading = optionReading({ words: operands, table: sedTable })
  switch (reading.end.kind) {
    case OptionEndKind.complete:
      break
    case OptionEndKind.unknown:
    case OptionEndKind.valueMissing:
      return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
    default:
      reading.end satisfies never
      return unreachable(reading.end)
  }
  const scripts: SedScript[] = []
  const plainIndexes: number[] = []
  let isScriptFileRead = false
  for (const item of reading.items) {
    switch (item.kind) {
      case OptionItemKind.operand:
        plainIndexes.push(item.wordIndex)
        break
      case OptionItemKind.option:
        if (sedFileOptions.includes(item.name)) {
          assertCondition(item.value.kind !== OptionValueKind.absent, `a sed file option carries its file: ${item.name}`)
          isScriptFileRead = true
        }
        if (sedScriptOptions.includes(item.name)) {
          scripts.push(sedOptionScript(item))
        }
        break
      default:
        item satisfies never
        return unreachable(item)
    }
  }
  if (isScriptFileRead) {
    return executingReading(scripts)
  }
  if (scripts.length === 0) {
    const plainIndex = plainIndexes[0]
    if (plainIndex === undefined) {
      return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
    }
    const text = operands[plainIndex]
    assertCondition(text !== undefined, 'a plain index names an operand')
    scripts.push({ index: plainIndex, text })
  }
  for (const script of scripts) {
    if (isSedScriptExecuting(script.text)) {
      return executingReading(scripts)
    }
  }
  return { kind: FilterReadingKind.inert }
}

export function awkReading(operands: readonly string[]): FilterReading {
  const everyIndex = Array.from(operands.keys())
  const reading = optionReading({ words: operands, table: awkTable })
  switch (reading.end.kind) {
    case OptionEndKind.complete:
      break
    case OptionEndKind.unknown:
    case OptionEndKind.valueMissing:
      return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
    default:
      reading.end satisfies never
      return unreachable(reading.end)
  }
  const programIndexes: number[] = []
  let isProgramFileRead = false
  let isOperandSeen = false
  for (const item of reading.items) {
    switch (item.kind) {
      case OptionItemKind.operand:
        if (!isOperandSeen) {
          if (!isProgramFileRead) {
            programIndexes.push(item.wordIndex)
          }
        }
        isOperandSeen = true
        break
      case OptionItemKind.option:
        assertCondition(!isOperandSeen, 'awk reads no option past its first operand')
        if (awkFileOptions.includes(item.name)) {
          assertCondition(item.value.kind !== OptionValueKind.absent, `an awk file option carries its file: ${item.name}`)
          isProgramFileRead = true
          break
        }
        programIndexes.push(item.wordIndex)
        if (item.value.kind === OptionValueKind.separate) {
          programIndexes.push(item.value.wordIndex)
        }
        break
      default:
        item satisfies never
        return unreachable(item)
    }
  }
  if (isProgramFileRead) {
    return { kind: FilterReadingKind.executing, programIndexes }
  }
  for (const programIndex of programIndexes) {
    const text = operands[programIndex]
    assertCondition(text !== undefined, 'a program index names an operand')
    if (isAwkProgramExecuting(text)) {
      return { kind: FilterReadingKind.executing, programIndexes }
    }
  }
  return { kind: FilterReadingKind.inert }
}

function sedOptionScript(option: Extract<OptionItem, { readonly kind: typeof OptionItemKind.option }>) {
  const value = option.value
  assertCondition(value.kind !== OptionValueKind.absent, `a sed script option carries its script: ${option.name}`)
  switch (value.kind) {
    case OptionValueKind.attached: {
      const script: SedScript = { index: option.wordIndex, text: value.text }
      return script
    }
    case OptionValueKind.separate: {
      const script: SedScript = { index: value.wordIndex, text: value.text }
      return script
    }
    default:
      value satisfies never
      return unreachable(value)
  }
}

function executingReading(scripts: readonly SedScript[]) {
  const programIndexes: number[] = []
  for (const script of scripts) {
    programIndexes.push(script.index)
  }
  const reading: FilterReading = { kind: FilterReadingKind.executing, programIndexes }
  return reading
}

function isAwkProgramExecuting(program: string) {
  let previous = ''
  let index = 0
  while (index < program.length) {
    const character = program.charAt(index)
    if (character === AWK_STRING_DELIMITER) {
      const end = delimitedEnd({ script: program, index: index + 1, delimiter: AWK_STRING_DELIMITER })
      if (end === undefined) {
        return true
      }
      previous = AWK_STRING_DELIMITER
      index = end
      continue
    }
    if (character === AWK_REGEX_DELIMITER) {
      if (awkRegexPrecedingTokens.includes(previous)) {
        const end = delimitedEnd({ script: program, index: index + 1, delimiter: AWK_REGEX_DELIMITER })
        if (end === undefined) {
          return true
        }
        previous = AWK_REGEX_DELIMITER
        index = end
        continue
      }
    }
    if (character === AWK_PIPE) {
      if (program.charAt(index + 1) !== AWK_PIPE) {
        return true
      }
      previous = AWK_PIPE
      index += 2
      continue
    }
    if (character === AWK_DIRECTIVE) {
      return true
    }
    if (AWK_IDENTIFIER_START_PATTERN.test(character)) {
      const end = identifierEnd({ program, index })
      if (program.slice(index, end) === AWK_COMMAND_FUNCTION) {
        return true
      }
      previous = character
      index = end
      continue
    }
    if (character === '\n') {
      previous = character
    } else if (!AWK_BLANK_PATTERN.test(character)) {
      previous = character
    }
    index += 1
  }
  return false
}

function identifierEnd(options: { readonly program: string; readonly index: number }) {
  let index = options.index
  while (index < options.program.length) {
    if (!AWK_IDENTIFIER_PATTERN.test(options.program.charAt(index))) {
      return index
    }
    index += 1
  }
  return index
}

function isSedScriptExecuting(script: string) {
  let index = 0
  while (index < script.length) {
    const start = index
    index = skippedEnd({ script, index, characters: SED_SEPARATORS })
    if (index >= script.length) {
      return false
    }
    const addressEnd = sedAddressEnd({ script, index })
    if (addressEnd === undefined) {
      return true
    }
    index = skippedEnd({ script, index: addressEnd, characters: `${SED_BLANKS}!` })
    const command = script.charAt(index)
    const commandEnd = sedCommandEnd({ script, index, command })
    if (commandEnd === undefined) {
      return true
    }
    assertCondition(commandEnd > start, 'each sed command moves the reading forward')
    index = commandEnd
  }
  return false
}

function sedCommandEnd(options: { readonly script: string; readonly index: number; readonly command: string }) {
  const script = options.script
  const command = options.command
  const index = options.index
  if (command === '') {
    return undefined
  }
  if (command === SED_EXECUTE) {
    return undefined
  }
  if (command === SED_SUBSTITUTE) {
    return sedSubstitutionEnd({ script, index })
  }
  if (command === SED_TRANSLITERATE) {
    const delimiter = script.charAt(index + 1)
    const patternEnd = delimitedEnd({ script, index: index + 2, delimiter })
    if (patternEnd === undefined) {
      return undefined
    }
    return delimitedEnd({ script, index: patternEnd, delimiter })
  }
  if (SED_TEXT_COMMANDS.includes(command)) {
    return textEnd({ script, index: index + 1 })
  }
  if (SED_LINE_COMMANDS.includes(command)) {
    return lineEnd({ script, index: index + 1, ends: '\n' })
  }
  if (SED_LABEL_COMMANDS.includes(command)) {
    return lineEnd({ script, index: index + 1, ends: ';\n' })
  }
  if (SED_NUMBER_COMMANDS.includes(command)) {
    return skippedEnd({ script, index: index + 1, characters: `${SED_BLANKS}0123456789` })
  }
  if (SED_PLAIN_COMMANDS.includes(command)) {
    return index + 1
  }
  return undefined
}

function sedSubstitutionEnd(options: { readonly script: string; readonly index: number }) {
  const script = options.script
  const delimiter = script.charAt(options.index + 1)
  if (delimiter === '' || delimiter === '\n' || delimiter === SED_CUSTOM_DELIMITER) {
    return undefined
  }
  const patternEnd = delimitedEnd({ script, index: options.index + 2, delimiter })
  if (patternEnd === undefined) {
    return undefined
  }
  const replacementEnd = delimitedEnd({ script, index: patternEnd, delimiter })
  if (replacementEnd === undefined) {
    return undefined
  }
  let index = replacementEnd
  while (index < script.length) {
    const flag = script.charAt(index)
    if (SED_FLAG_ENDS.includes(flag)) {
      return index
    }
    if (flag === SED_EXECUTE) {
      return undefined
    }
    if (flag === SED_WRITE_FLAG) {
      return lineEnd({ script, index: index + 1, ends: '\n' })
    }
    index += 1
  }
  return index
}

function sedAddressEnd(options: { readonly script: string; readonly index: number }) {
  const script = options.script
  let index = options.index
  for (let part = 0; part < 2; part += 1) {
    const character = script.charAt(index)
    if (SED_ADDRESS_NUMBER_PATTERN.test(character)) {
      while (SED_ADDRESS_NUMBER_PATTERN.test(script.charAt(index))) {
        index += 1
      }
    } else if (character === SED_REGEX_DELIMITER || character === SED_CUSTOM_DELIMITER) {
      let delimiter = SED_REGEX_DELIMITER
      let patternStart = index + 1
      if (character === SED_CUSTOM_DELIMITER) {
        delimiter = script.charAt(index + 1)
        patternStart = index + 2
      }
      const patternEnd = delimitedEnd({ script, index: patternStart, delimiter })
      if (patternEnd === undefined) {
        return undefined
      }
      index = skippedEnd({ script, index: patternEnd, characters: SED_ADDRESS_FLAGS })
    } else {
      return index
    }
    index = skippedEnd({ script, index, characters: SED_BLANKS })
    if (script.charAt(index) !== SED_ADDRESS_RANGE) {
      return index
    }
    index = skippedEnd({ script, index: index + 1, characters: SED_BLANKS })
  }
  return index
}

function delimitedEnd(options: { readonly script: string; readonly index: number; readonly delimiter: string }) {
  const script = options.script
  if (options.delimiter === '') {
    return undefined
  }
  let index = options.index
  while (index < script.length) {
    const character = script.charAt(index)
    if (character === '\\') {
      index += 2
      continue
    }
    if (character === options.delimiter) {
      return index + 1
    }
    index += 1
  }
  return undefined
}

function textEnd(options: { readonly script: string; readonly index: number }) {
  let index = options.index
  while (index < options.script.length) {
    const end = lineEnd({ script: options.script, index, ends: '\n' })
    if (options.script.charAt(end - 1) !== SED_LINE_CONTINUATION) {
      return end
    }
    index = end + 1
  }
  return index
}

function lineEnd(options: { readonly script: string; readonly index: number; readonly ends: string }) {
  let index = options.index
  while (index < options.script.length) {
    if (options.ends.includes(options.script.charAt(index))) {
      return index
    }
    index += 1
  }
  return index
}

function skippedEnd(options: { readonly script: string; readonly index: number; readonly characters: string }) {
  let index = options.index
  while (index < options.script.length) {
    if (!options.characters.includes(options.script.charAt(index))) {
      return index
    }
    index += 1
  }
  return index
}
