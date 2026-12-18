import { assertCondition, unreachable } from './assert'

const SUBSTITUTION_DEPTH_MAX = 8
const BLANK_CHARACTERS = ' \t'
const SEPARATOR_CHARACTERS = ';&'
const REDIRECTION_CHARACTERS = '<>'
const INPUT_REDIRECTION = '<'
const REDIRECTION_SUFFIX_CHARACTERS = '>&|'
const DESCRIPTOR_PATTERN = /^[0-9]+$/
const DESCRIPTOR_CHARACTER_PATTERN = /[0-9-]/
const LEADING_TABS_PATTERN = /^\t+/
export const GLOB_CHARACTERS = '*?['
export const BRACE_CHARACTERS = '{}'
const BRACE_EXPANSION_PATTERN = /\{[^{}]*(,|\.\.)[^{}]*\}/
const ALL_POSITIONAL_PARAMETERS = '$@'
const ARRAY_ALL_ELEMENTS = '[@]'
const PATH_SEPARATOR = '/'
const ansiEscapes: ReadonlyMap<string, string> = new Map([
  ['n', '\n'],
  ['t', '\t'],
  ['r', '\r'],
  ['a', '\u0007'],
  ['b', '\b'],
  ['e', '\u001b'],
  ['E', '\u001b'],
  ['f', '\f'],
  ['v', '\v'],
  ['\\', '\\'],
  ["'", "'"],
  ['"', '"'],
  ['?', '?'],
])

export type ShellWord = { readonly text: string; readonly isLiteral: boolean; readonly isOneField: boolean }

export type ShellSegment = {
  readonly words: readonly ShellWord[]
  readonly inputs: readonly string[]
  readonly pipeSources: readonly ShellSegment[]
}

export const ShellReadingKind = {
  read: 'read',
  unreadable: 'unreadable',
} as const
export type ShellReadingKind = (typeof ShellReadingKind)[keyof typeof ShellReadingKind]

type ShellReadingPayloads = {
  [ShellReadingKind.read]: { readonly segments: readonly ShellSegment[] }
  [ShellReadingKind.unreadable]: { readonly reason: string }
}

type ShellReadingMember<K extends ShellReadingKind> = { readonly kind: K } & ShellReadingPayloads[K]

export type ShellReading = { [K in ShellReadingKind]: ShellReadingMember<K> }[ShellReadingKind]

/**
 * Splits a shell command into its simple commands, one segment per command between separators, subshell
 * parentheses, and newlines, with each command substitution's commands as segments of their own. A segment
 * carries its words, the here-strings, heredoc bodies, and input process substitutions redirected into it as
 * its inputs, with each process substitution's commands as segments of their own, and the segment
 * a pipe feeds it from as its pipe source. Comments and redirection targets carry no words, and a word
 * holding an expansion, a glob, or a brace is marked as not literal.
 */
export function shellReading(command: string) {
  const lexer = new ShellLexer({ text: command, start: 0, depth: 0, isSubstitution: false })
  const outcome = lexer.read()
  if (outcome.kind === LexOutcomeKind.unreadable) {
    const unreadable: ShellReading = { kind: ShellReadingKind.unreadable, reason: outcome.reason }
    return unreadable
  }
  assertCondition(outcome.end === command.length, 'the outermost reading ends at the end of the command')
  const read: ShellReading = { kind: ShellReadingKind.read, segments: outcome.segments }
  return read
}

export function programName(text: string) {
  const separatorIndex = text.lastIndexOf(PATH_SEPARATOR)
  return text.slice(separatorIndex + 1)
}

const LexOutcomeKind = {
  read: 'read',
  unreadable: 'unreadable',
} as const
type LexOutcomeKind = (typeof LexOutcomeKind)[keyof typeof LexOutcomeKind]

type LexOutcomePayloads = {
  [LexOutcomeKind.read]: { readonly segments: readonly ShellSegment[]; readonly end: number }
  [LexOutcomeKind.unreadable]: { readonly reason: string }
}

type LexOutcome = { [K in LexOutcomeKind]: { readonly kind: K } & LexOutcomePayloads[K] }[LexOutcomeKind]

const WordRole = {
  argument: 'argument',
  redirectionTarget: 'redirectionTarget',
  hereString: 'hereString',
  heredocDelimiter: 'heredocDelimiter',
  heredocDelimiterTabStripped: 'heredocDelimiterTabStripped',
} as const
type WordRole = (typeof WordRole)[keyof typeof WordRole]

type Heredoc = { readonly delimiter: string; readonly isTabStripped: boolean; readonly inputs: string[] }

const StepKind = {
  continued: 'continued',
  failed: 'failed',
} as const
type StepKind = (typeof StepKind)[keyof typeof StepKind]

type StepPayloads = {
  [StepKind.continued]: Record<never, never>
  [StepKind.failed]: { readonly reason: string }
}

type Step = { [K in StepKind]: { readonly kind: K } & StepPayloads[K] }[StepKind]

function stepContinued() {
  const continued: Step = { kind: StepKind.continued }
  return continued
}

function stepFailed(reason: string) {
  assertCondition(reason.length > 0, 'a failed step states its reason')
  const failed: Step = { kind: StepKind.failed, reason }
  return failed
}

function nestingFailure() {
  return stepFailed(`command substitutions in it nest deeper than ${SUBSTITUTION_DEPTH_MAX}`)
}

class ShellLexer {
  readonly #text: string
  readonly #depth: number
  readonly #isSubstitution: boolean
  readonly #segments: ShellSegment[] = []
  readonly #heredocs: Heredoc[] = []
  #index: number
  #words: ShellWord[] = []
  #inputs: string[] = []
  #pipeSources: readonly ShellSegment[] = []
  #word = ''
  #isWordStarted = false
  #isWordLiteral = true
  #isWordOneField = true
  #isDoubleQuoted = false
  #isWordBraced = false
  #role: WordRole = WordRole.argument
  #parenthesisDepth = 0

  constructor(options: {
    readonly text: string
    readonly start: number
    readonly depth: number
    readonly isSubstitution: boolean
  }) {
    assertCondition(options.start <= options.text.length, 'a reading starts inside the text')
    assertCondition(options.depth <= SUBSTITUTION_DEPTH_MAX, 'substitutions nest no deeper than the bound')
    this.#text = options.text
    this.#index = options.start
    this.#depth = options.depth
    this.#isSubstitution = options.isSubstitution
  }

  read(): LexOutcome {
    while (this.#index < this.#text.length) {
      const character = this.#character(0)
      if (character === ')') {
        if (this.#isSubstitutionClosing()) {
          return this.#finish()
        }
      }
      const step = this.#step(character)
      if (step.kind === StepKind.failed) {
        const unreadable: LexOutcome = { kind: LexOutcomeKind.unreadable, reason: step.reason }
        return unreadable
      }
    }
    if (this.#isSubstitution) {
      const unclosed: LexOutcome = { kind: LexOutcomeKind.unreadable, reason: 'a command substitution in it is never closed' }
      return unclosed
    }
    return this.#finish()
  }

  #isSubstitutionClosing() {
    if (!this.#isSubstitution) {
      return false
    }
    return this.#parenthesisDepth === 0
  }

  #finish() {
    this.#finishWord()
    this.#finishSegment()
    assertCondition(this.#index <= this.#text.length, 'the reading ends inside the text')
    const read: LexOutcome = { kind: LexOutcomeKind.read, segments: this.#segments, end: this.#index }
    return read
  }

  #character(offset: number) {
    const position = this.#index + offset
    if (position < this.#text.length) {
      return this.#text.charAt(position)
    }
    return ''
  }

  #step(character: string) {
    if (BLANK_CHARACTERS.includes(character)) {
      this.#finishWord()
      this.#index += 1
      return stepContinued()
    }
    if (character === '\n') {
      this.#finishWord()
      this.#finishSegment()
      this.#index += 1
      this.#readHeredocBodies()
      return stepContinued()
    }
    if (character === '#') {
      if (!this.#isWordStarted) {
        this.#skipComment()
        return stepContinued()
      }
    }
    if (character === '&') {
      if (this.#character(1) === '>') {
        this.#finishWord()
        this.#readRedirection()
        return stepContinued()
      }
    }
    if (REDIRECTION_CHARACTERS.includes(character)) {
      if (this.#character(1) === '(') {
        if (!this.#isWordStarted) {
          return this.#readProcessSubstitution(character)
        }
      }
      this.#dropDescriptorWord()
      this.#finishWord()
      this.#readRedirection()
      return stepContinued()
    }
    if (character === '|') {
      return this.#readBar()
    }
    if (SEPARATOR_CHARACTERS.includes(character)) {
      this.#finishWord()
      this.#finishSegment()
      this.#index += 1
      return stepContinued()
    }
    if (character === '(') {
      this.#finishWord()
      this.#finishSegment()
      this.#parenthesisDepth += 1
      this.#index += 1
      return stepContinued()
    }
    if (character === ')') {
      assertCondition(!this.#isSubstitutionClosing(), 'a substitution ends at its own parenthesis')
      this.#finishWord()
      this.#finishSegment()
      if (this.#parenthesisDepth > 0) {
        this.#parenthesisDepth -= 1
      }
      this.#index += 1
      return stepContinued()
    }
    if (character === '\\') {
      if (this.#character(1) === '\n') {
        this.#index += 2
        return stepContinued()
      }
    }
    return this.#readWordPart(character)
  }

  #readWordPart(character: string) {
    this.#isWordStarted = true
    switch (character) {
      case "'":
        return this.#readSingleQuoted()
      case '"':
        return this.#readDoubleQuoted()
      case '\\':
        this.#readEscape()
        return stepContinued()
      case '$':
        return this.#readDollar()
      case '`':
        return this.#readBackticks()
      default:
        return this.#readPlain(character)
    }
  }

  #readPlain(character: string) {
    if (GLOB_CHARACTERS.includes(character)) {
      this.#isWordLiteral = false
      this.#isWordOneField = false
    }
    if (BRACE_CHARACTERS.includes(character)) {
      this.#isWordBraced = true
    }
    this.#word += character
    this.#index += 1
    return stepContinued()
  }

  #readBar() {
    assertCondition(this.#character(0) === '|', 'a bar is read at a bar')
    this.#finishWord()
    const following = this.#character(1)
    if (following === '|') {
      this.#finishSegment()
      this.#index += 2
      return stepContinued()
    }
    this.#pipeSources = this.#finishSegment()
    this.#index += 1
    if (following === '&') {
      this.#index += 1
    }
    return stepContinued()
  }

  #readSingleQuoted() {
    const close = this.#text.indexOf("'", this.#index + 1)
    if (close < 0) {
      return stepFailed('a single quote in it is never closed')
    }
    this.#word += this.#text.slice(this.#index + 1, close)
    this.#index = close + 1
    return stepContinued()
  }

  #readDoubleQuoted() {
    this.#index += 1
    this.#isDoubleQuoted = true
    while (this.#index < this.#text.length) {
      const character = this.#character(0)
      if (character === '"') {
        this.#index += 1
        this.#isDoubleQuoted = false
        return stepContinued()
      }
      const step = this.#readDoubleQuotedPart(character)
      if (step.kind === StepKind.failed) {
        this.#isDoubleQuoted = false
        return step
      }
    }
    this.#isDoubleQuoted = false
    return stepFailed('a double quote in it is never closed')
  }

  #readDoubleQuotedPart(character: string) {
    switch (character) {
      case '\\':
        this.#readEscape()
        return stepContinued()
      case '$':
        return this.#readExpansion()
      case '`':
        return this.#readBackticks()
      default:
        this.#word += character
        this.#index += 1
        return stepContinued()
    }
  }

  #readEscape() {
    const escaped = this.#character(1)
    if (escaped !== '\n') {
      this.#word += escaped
    }
    this.#index += 2
  }

  #readDollar() {
    const following = this.#character(1)
    if (following === "'") {
      return this.#readAnsiQuoted()
    }
    if (following === '"') {
      this.#index += 1
      return this.#readDoubleQuoted()
    }
    return this.#readExpansion()
  }

  #readAnsiQuoted() {
    let position = this.#index + 2
    while (position < this.#text.length) {
      const character = this.#text.charAt(position)
      if (character === "'") {
        this.#index = position + 1
        return stepContinued()
      }
      if (character === '\\') {
        this.#readAnsiEscape(this.#text.charAt(position + 1))
        position += 2
        continue
      }
      this.#word += character
      position += 1
    }
    return stepFailed('an ANSI-C quote in it is never closed')
  }

  #readAnsiEscape(escaped: string) {
    const decoded = ansiEscapes.get(escaped)
    if (decoded === undefined) {
      this.#isWordLiteral = false
      this.#word += `\\${escaped}`
      return
    }
    this.#word += decoded
  }

  #readExpansion() {
    this.#isWordLiteral = false
    const following = this.#character(1)
    if (following === '{') {
      return this.#readEnclosedExpansion({ opening: '{', closing: '}', start: this.#index + 2 })
    }
    if (following === '(') {
      if (this.#character(2) === '(') {
        return this.#readEnclosedExpansion({ opening: '(', closing: ')', start: this.#index + 2 })
      }
      if (!this.#isDoubleQuoted) {
        this.#isWordOneField = false
      }
      return this.#readSubstitution()
    }
    if (!this.#isDoubleQuoted || this.#text.startsWith(ALL_POSITIONAL_PARAMETERS, this.#index)) {
      this.#isWordOneField = false
    }
    this.#word += '$'
    this.#index += 1
    return stepContinued()
  }

  #readEnclosedExpansion(options: { readonly opening: string; readonly closing: string; readonly start: number }) {
    const start = this.#index
    let depth = 1
    let index = options.start
    while (index < this.#text.length) {
      const character = this.#text.charAt(index)
      if (character === '\\') {
        index += 2
        continue
      }
      if (character === '`') {
        return stepFailed('a backtick inside a parameter or arithmetic expansion in it is not read')
      }
      if (this.#text.startsWith('$(', index)) {
        if (this.#text.charAt(index + 2) !== '(') {
          const end = this.#adoptedSubstitutionEnd(index)
          if (end === undefined) {
            return stepFailed('a command substitution inside an expansion in it is not read')
          }
          index = end
          continue
        }
      }
      if (character === options.opening) {
        depth += 1
      }
      if (character === options.closing) {
        depth -= 1
        if (depth === 0) {
          return this.#finishEnclosedExpansion({ start, end: index + 1 })
        }
      }
      index += 1
    }
    return stepFailed('a parameter or arithmetic expansion in it is never closed')
  }

  #finishEnclosedExpansion(options: { readonly start: number; readonly end: number }) {
    const expansion = this.#text.slice(options.start, options.end)
    if (!this.#isDoubleQuoted || expansion.includes(ARRAY_ALL_ELEMENTS)) {
      this.#isWordOneField = false
    }
    this.#word += expansion
    this.#index = options.end
    return stepContinued()
  }

  #adoptedSubstitutionEnd(index: number) {
    if (this.#depth >= SUBSTITUTION_DEPTH_MAX) {
      return undefined
    }
    const inner = new ShellLexer({ text: this.#text, start: index + 2, depth: this.#depth + 1, isSubstitution: true })
    const outcome = inner.read()
    if (outcome.kind === LexOutcomeKind.unreadable) {
      return undefined
    }
    assertCondition(this.#text.charAt(outcome.end) === ')', 'a substitution ends at its closing parenthesis')
    this.#adoptSegments(outcome.segments)
    return outcome.end + 1
  }

  #readSubstitution() {
    const start = this.#index
    if (this.#depth >= SUBSTITUTION_DEPTH_MAX) {
      return nestingFailure()
    }
    const inner = new ShellLexer({ text: this.#text, start: start + 2, depth: this.#depth + 1, isSubstitution: true })
    const outcome = inner.read()
    switch (outcome.kind) {
      case LexOutcomeKind.unreadable:
        return stepFailed(outcome.reason)
      case LexOutcomeKind.read:
        assertCondition(this.#text.charAt(outcome.end) === ')', 'a substitution ends at its closing parenthesis')
        this.#adoptSegments(outcome.segments)
        this.#index = outcome.end + 1
        this.#word += this.#text.slice(start, this.#index)
        return stepContinued()
      default:
        outcome satisfies never
        return unreachable(outcome)
    }
  }

  #readBackticks() {
    const start = this.#index
    this.#isWordLiteral = false
    if (!this.#isDoubleQuoted) {
      this.#isWordOneField = false
    }
    let close = start + 1
    while (close < this.#text.length) {
      const character = this.#text.charAt(close)
      if (character === '`') {
        break
      }
      if (character === '\\') {
        close += 1
      }
      close += 1
    }
    if (close >= this.#text.length) {
      return stepFailed('a backtick in it is never closed')
    }
    if (this.#depth >= SUBSTITUTION_DEPTH_MAX) {
      return nestingFailure()
    }
    const innerText = this.#text.slice(start + 1, close)
    const inner = new ShellLexer({ text: innerText, start: 0, depth: this.#depth + 1, isSubstitution: false })
    const outcome = inner.read()
    if (outcome.kind === LexOutcomeKind.unreadable) {
      return stepFailed(outcome.reason)
    }
    this.#adoptSegments(outcome.segments)
    this.#index = close + 1
    this.#word += this.#text.slice(start, this.#index)
    return stepContinued()
  }

  #readProcessSubstitution(direction: string) {
    const start = this.#index
    if (this.#depth >= SUBSTITUTION_DEPTH_MAX) {
      return nestingFailure()
    }
    const inner = new ShellLexer({ text: this.#text, start: start + 2, depth: this.#depth + 1, isSubstitution: true })
    const outcome = inner.read()
    switch (outcome.kind) {
      case LexOutcomeKind.unreadable:
        return stepFailed(outcome.reason)
      case LexOutcomeKind.read:
        assertCondition(this.#text.charAt(outcome.end) === ')', 'a process substitution ends at its closing parenthesis')
        this.#adoptSegments(outcome.segments)
        if (direction === INPUT_REDIRECTION) {
          this.#inputs.push(this.#text.slice(start + 2, outcome.end))
        }
        this.#role = WordRole.argument
        this.#index = outcome.end + 1
        return stepContinued()
      default:
        outcome satisfies never
        return unreachable(outcome)
    }
  }

  #adoptSegments(segments: readonly ShellSegment[]) {
    for (const segment of segments) {
      assertCondition(segment.words.length > 0, 'a read segment holds a word')
      this.#segments.push(segment)
    }
  }

  #readRedirection() {
    if (this.#text.startsWith('<<<', this.#index)) {
      this.#index += 3
      this.#role = WordRole.hereString
      return
    }
    if (this.#text.startsWith('<<-', this.#index)) {
      this.#index += 3
      this.#role = WordRole.heredocDelimiterTabStripped
      return
    }
    if (this.#text.startsWith('<<', this.#index)) {
      this.#index += 2
      this.#role = WordRole.heredocDelimiter
      return
    }
    let operator = this.#character(0)
    this.#index += 1
    if (operator === '&') {
      operator += this.#character(0)
      this.#index += 1
    }
    assertCondition(REDIRECTION_CHARACTERS.includes(operator.charAt(operator.length - 1)), 'a redirection operator ends in < or >')
    const suffix = this.#character(0)
    if (suffix !== '') {
      if (REDIRECTION_SUFFIX_CHARACTERS.includes(suffix)) {
        operator += suffix
        this.#index += 1
      }
    }
    if (operator.endsWith('&')) {
      const descriptorStart = this.#index
      while (DESCRIPTOR_CHARACTER_PATTERN.test(this.#character(0))) {
        this.#index += 1
      }
      if (this.#index > descriptorStart) {
        return
      }
    }
    this.#role = WordRole.redirectionTarget
  }

  #dropDescriptorWord() {
    if (!this.#isWordStarted) {
      return
    }
    if (!this.#isWordLiteral) {
      return
    }
    if (DESCRIPTOR_PATTERN.test(this.#word)) {
      this.#resetWord()
    }
  }

  #skipComment() {
    const lineEnd = this.#text.indexOf('\n', this.#index)
    if (lineEnd < 0) {
      this.#index = this.#text.length
      return
    }
    this.#index = lineEnd
  }

  #readHeredocBodies() {
    for (const heredoc of this.#heredocs) {
      this.#readHeredocBody(heredoc)
    }
    this.#heredocs.length = 0
  }

  #readHeredocBody(heredoc: Heredoc) {
    const lines: string[] = []
    while (this.#index < this.#text.length) {
      let lineEnd = this.#text.indexOf('\n', this.#index)
      if (lineEnd < 0) {
        lineEnd = this.#text.length
      }
      const line = this.#text.slice(this.#index, lineEnd)
      this.#index = Math.min(lineEnd + 1, this.#text.length)
      let candidate = line
      if (heredoc.isTabStripped) {
        candidate = line.replace(LEADING_TABS_PATTERN, '')
      }
      if (candidate === heredoc.delimiter) {
        break
      }
      lines.push(line)
    }
    heredoc.inputs.push(lines.join('\n'))
  }

  #finishWord() {
    if (!this.#isWordStarted) {
      return
    }
    let isLiteral = this.#isWordLiteral
    let isOneField = this.#isWordOneField
    if (this.#isWordBraced) {
      if (BRACE_EXPANSION_PATTERN.test(this.#word)) {
        isLiteral = false
        isOneField = false
      }
    }
    const word: ShellWord = { text: this.#word, isLiteral, isOneField }
    switch (this.#role) {
      case WordRole.argument:
        this.#words.push(word)
        break
      case WordRole.redirectionTarget:
        break
      case WordRole.hereString:
        this.#inputs.push(word.text)
        break
      case WordRole.heredocDelimiter:
        this.#heredocs.push({ delimiter: word.text, isTabStripped: false, inputs: this.#inputs })
        break
      case WordRole.heredocDelimiterTabStripped:
        this.#heredocs.push({ delimiter: word.text, isTabStripped: true, inputs: this.#inputs })
        break
      default:
        this.#role satisfies never
        unreachable(this.#role)
    }
    this.#role = WordRole.argument
    this.#resetWord()
  }

  #resetWord() {
    this.#word = ''
    this.#isWordStarted = false
    this.#isWordLiteral = true
    this.#isWordOneField = true
    this.#isWordBraced = false
  }

  #finishSegment() {
    assertCondition(!this.#isWordStarted, 'a segment ends after its last word')
    this.#role = WordRole.argument
    if (this.#words.length === 0) {
      this.#inputs = []
      const none: readonly ShellSegment[] = []
      return none
    }
    const segment: ShellSegment = { words: this.#words, inputs: this.#inputs, pipeSources: this.#pipeSources }
    this.#segments.push(segment)
    this.#words = []
    this.#inputs = []
    this.#pipeSources = []
    const finished: readonly ShellSegment[] = [segment]
    return finished
  }
}
