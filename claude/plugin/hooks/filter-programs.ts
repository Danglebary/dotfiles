import { assertCondition } from './assert'

const LONG_OPTION_PREFIX = '--'
const OPTION_PREFIX = '-'
const OPTION_END = '--'
const VALUE_SEPARATOR = '='
const LONG_OPTION_ABBREVIATION_LENGTH_MIN = 3
const SED_EXPRESSION_OPTION = '--expression'
const SED_FILE_OPTION = '--file'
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
const AWK_FILE_OPTION = '-f'
const AWK_LONG_FILE_OPTION = '--file'
const AWK_IDENTIFIER_START_PATTERN = /[A-Za-z_]/
const AWK_IDENTIFIER_PATTERN = /[A-Za-z0-9_]/
const AWK_BLANK_PATTERN = /\s/
const awkRegexPrecedingTokens: readonly string[] = ['', '(', ',', '{', '}', ';', '~', '!', '&', '|', '=', '?', ':', '\n']
const sedFlagLetters: readonly string[] = ['n', 's', 'E', 'r', 'u', 'z', 'b']
const awkValuedOptions: readonly string[] = ['-F', '-v']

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

/**
 * Reads `sed` run on these operands: it may execute a command through the `e` command or the `e` flag of `s`,
 * a script read from a file, or an option or script this reader does not know.
 */
export function sedReading(operands: readonly string[]): FilterReading {
  const everyIndex = Array.from(operands.keys())
  const scriptIndexes: number[] = []
  const plainIndexes: number[] = []
  let isScriptOptionSeen = false
  let isOptionEnded = false
  let index = 0
  while (index < operands.length) {
    const operand = operands[index]
    assertCondition(operand !== undefined, 'an operand stands at every index below the length')
    const operandIndex = index
    index += 1
    if (isOptionEnded || !isOptionWord(operand)) {
      plainIndexes.push(operandIndex)
      continue
    }
    if (operand === OPTION_END) {
      isOptionEnded = true
      continue
    }
    const option = sedOptionReading(operand)
    switch (option.kind) {
      case SedOptionKind.unknown:
        return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
      case SedOptionKind.file:
        return { kind: FilterReadingKind.executing, programIndexes: scriptIndexes }
      case SedOptionKind.flags:
        break
      case SedOptionKind.valued:
        if (!option.isAttached) {
          index += 1
        }
        break
      case SedOptionKind.script:
        isScriptOptionSeen = true
        if (option.isAttached) {
          scriptIndexes.push(operandIndex)
          break
        }
        if (index >= operands.length) {
          return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
        }
        scriptIndexes.push(index)
        index += 1
        break
      default:
        option satisfies never
        return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
    }
  }
  if (!isScriptOptionSeen) {
    const plainIndex = plainIndexes[0]
    if (plainIndex === undefined) {
      return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
    }
    scriptIndexes.push(plainIndex)
  }
  for (const scriptIndex of scriptIndexes) {
    const script = operands[scriptIndex]
    assertCondition(script !== undefined, 'a script index names an operand')
    if (isSedScriptExecuting(script)) {
      return { kind: FilterReadingKind.executing, programIndexes: scriptIndexes }
    }
  }
  return { kind: FilterReadingKind.inert }
}

/**
 * Reads `awk` run on these operands: it may execute a command where its program or an assignment names
 * `system`, a pipe, or a gawk directive, or where an option other than a field separator or an assignment
 * stands.
 */
export function awkReading(operands: readonly string[]): FilterReading {
  const everyIndex = Array.from(operands.keys())
  const programIndexes: number[] = []
  let isProgramSeen = false
  let index = 0
  while (index < operands.length) {
    const operand = operands[index]
    assertCondition(operand !== undefined, 'an operand stands at every index below the length')
    const operandIndex = index
    index += 1
    if (isProgramSeen) {
      continue
    }
    if (!isOptionWord(operand)) {
      programIndexes.push(operandIndex)
      isProgramSeen = true
      continue
    }
    const name = operand.slice(0, OPTION_PREFIX.length + 1)
    if (name === AWK_FILE_OPTION) {
      return { kind: FilterReadingKind.executing, programIndexes }
    }
    if (operand.startsWith(AWK_LONG_FILE_OPTION)) {
      return { kind: FilterReadingKind.executing, programIndexes }
    }
    if (!awkValuedOptions.includes(name)) {
      return { kind: FilterReadingKind.executing, programIndexes: everyIndex }
    }
    programIndexes.push(operandIndex)
    if (operand === name) {
      if (index < operands.length) {
        programIndexes.push(index)
      }
      index += 1
    }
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

function isOptionWord(text: string) {
  if (!text.startsWith(OPTION_PREFIX)) {
    return false
  }
  return text.length > OPTION_PREFIX.length
}

function isAbbreviation(options: { readonly name: string; readonly option: string }) {
  if (options.name.length < LONG_OPTION_ABBREVIATION_LENGTH_MIN) {
    return false
  }
  return options.option.startsWith(options.name)
}

const SedOptionKind = {
  flags: 'flags',
  script: 'script',
  valued: 'valued',
  file: 'file',
  unknown: 'unknown',
} as const

type SedOption =
  | { readonly kind: typeof SedOptionKind.flags }
  | { readonly kind: typeof SedOptionKind.script; readonly isAttached: boolean }
  | { readonly kind: typeof SedOptionKind.valued; readonly isAttached: boolean }
  | { readonly kind: typeof SedOptionKind.file }
  | { readonly kind: typeof SedOptionKind.unknown }

function sedOptionReading(operand: string): SedOption {
  if (operand.startsWith(LONG_OPTION_PREFIX)) {
    const separatorIndex = operand.indexOf(VALUE_SEPARATOR)
    const name = separatorIndex < 0 ? operand : operand.slice(0, separatorIndex)
    if (isAbbreviation({ name, option: SED_FILE_OPTION })) {
      return { kind: SedOptionKind.file }
    }
    if (isAbbreviation({ name, option: SED_EXPRESSION_OPTION })) {
      return { kind: SedOptionKind.script, isAttached: separatorIndex >= 0 }
    }
    return { kind: SedOptionKind.flags }
  }
  const letters = Array.from(operand.slice(OPTION_PREFIX.length))
  for (const [letterIndex, letter] of letters.entries()) {
    const isAttached = letterIndex < letters.length - 1
    if (letter === 'e') {
      return { kind: SedOptionKind.script, isAttached }
    }
    if (letter === 'l') {
      return { kind: SedOptionKind.valued, isAttached }
    }
    if (letter === 'i') {
      return { kind: SedOptionKind.flags }
    }
    if (letter === 'f') {
      return { kind: SedOptionKind.file }
    }
    if (!sedFlagLetters.includes(letter)) {
      return { kind: SedOptionKind.unknown }
    }
  }
  return { kind: SedOptionKind.flags }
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
