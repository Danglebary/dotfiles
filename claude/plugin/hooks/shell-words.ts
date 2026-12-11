import { assertCondition, unreachable } from './assert'

const SUBSTITUTION_DEPTH_MAX = 8
const BLANK_CHARACTERS = ' \t'
const SEPARATOR_CHARACTERS = ';&|'
const REDIRECTION_CHARACTERS = '<>'
const REDIRECTION_SUFFIX_CHARACTERS = '>&|'
const DESCRIPTOR_PATTERN = /^[0-9]+$/
const DESCRIPTOR_CHARACTER_PATTERN = /[0-9-]/
const LEADING_TABS_PATTERN = /^\t+/

export type ShellWord = { readonly text: string; readonly isLiteral: boolean }

export const ShellReadingKind = {
  read: 'read',
  unreadable: 'unreadable',
} as const
export type ShellReadingKind = (typeof ShellReadingKind)[keyof typeof ShellReadingKind]

type ShellReadingPayloads = {
  [ShellReadingKind.read]: { readonly segments: readonly (readonly ShellWord[])[] }
  [ShellReadingKind.unreadable]: { readonly reason: string }
}

type ShellReadingMember<K extends ShellReadingKind> = { readonly kind: K } & ShellReadingPayloads[K]

export type ShellReading = { [K in ShellReadingKind]: ShellReadingMember<K> }[ShellReadingKind]

/**
 * Splits a shell command into its simple commands' words, one segment per command between separators,
 * subshell parentheses, and newlines, with each command substitution's commands as segments of their own.
 * Heredoc bodies, comments, and redirection targets carry no words, and a word holding an expansion is
 * marked as not literal.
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

const LexOutcomeKind = {
  read: 'read',
  unreadable: 'unreadable',
} as const
type LexOutcomeKind = (typeof LexOutcomeKind)[keyof typeof LexOutcomeKind]

type LexOutcomePayloads = {
  [LexOutcomeKind.read]: { readonly segments: readonly (readonly ShellWord[])[]; readonly end: number }
  [LexOutcomeKind.unreadable]: { readonly reason: string }
}

type LexOutcome = { [K in LexOutcomeKind]: { readonly kind: K } & LexOutcomePayloads[K] }[LexOutcomeKind]

const WordRole = {
  argument: 'argument',
  redirectionTarget: 'redirectionTarget',
  heredocDelimiter: 'heredocDelimiter',
  heredocDelimiterTabStripped: 'heredocDelimiterTabStripped',
} as const
type WordRole = (typeof WordRole)[keyof typeof WordRole]

type Heredoc = { readonly delimiter: string; readonly isTabStripped: boolean }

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
  readonly #segments: ShellWord[][] = []
  readonly #heredocs: Heredoc[] = []
  #index: number
  #words: ShellWord[] = []
  #word = ''
  #isWordStarted = false
  #isWordLiteral = true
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
      this.#skipHeredocBodies()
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
      this.#dropDescriptorWord()
      this.#finishWord()
      this.#readRedirection()
      return stepContinued()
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
        this.#word += character
        this.#index += 1
        return stepContinued()
    }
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
    while (this.#index < this.#text.length) {
      const character = this.#character(0)
      if (character === '"') {
        this.#index += 1
        return stepContinued()
      }
      const step = this.#readDoubleQuotedPart(character)
      if (step.kind === StepKind.failed) {
        return step
      }
    }
    return stepFailed('a double quote in it is never closed')
  }

  #readDoubleQuotedPart(character: string) {
    switch (character) {
      case '\\':
        this.#readEscape()
        return stepContinued()
      case '$':
        return this.#readDollar()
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
    this.#isWordLiteral = false
    if (this.#character(1) !== '(') {
      this.#word += '$'
      this.#index += 1
      return stepContinued()
    }
    return this.#readSubstitution()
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

  #adoptSegments(segments: readonly (readonly ShellWord[])[]) {
    for (const segment of segments) {
      assertCondition(segment.length > 0, 'a read segment holds a word')
      this.#segments.push(Array.from(segment))
    }
  }

  #readRedirection() {
    if (this.#text.startsWith('<<<', this.#index)) {
      this.#index += 3
      this.#role = WordRole.redirectionTarget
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

  #skipHeredocBodies() {
    for (const heredoc of this.#heredocs) {
      this.#skipHeredocBody(heredoc)
    }
    this.#heredocs.length = 0
  }

  #skipHeredocBody(heredoc: Heredoc) {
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
        return
      }
    }
  }

  #finishWord() {
    if (!this.#isWordStarted) {
      return
    }
    const word: ShellWord = { text: this.#word, isLiteral: this.#isWordLiteral }
    switch (this.#role) {
      case WordRole.argument:
        this.#words.push(word)
        break
      case WordRole.redirectionTarget:
        break
      case WordRole.heredocDelimiter:
        this.#heredocs.push({ delimiter: word.text, isTabStripped: false })
        break
      case WordRole.heredocDelimiterTabStripped:
        this.#heredocs.push({ delimiter: word.text, isTabStripped: true })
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
  }

  #finishSegment() {
    assertCondition(!this.#isWordStarted, 'a segment ends after its last word')
    this.#role = WordRole.argument
    if (this.#words.length === 0) {
      return
    }
    this.#segments.push(this.#words)
    this.#words = []
  }
}
