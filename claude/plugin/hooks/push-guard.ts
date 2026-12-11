import { assertCondition, unreachable } from './assert'
import type { ShellSegment, ShellWord } from './shell-words'
import { ShellReadingKind, shellReading } from './shell-words'

const WRAPPER_DEPTH_MAX = 8
const PUSH_WORD = 'push'
const GIT_WORD_PATTERN = /\bgit\b/
const ASSIGNMENT_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/
const WHITESPACE_PATTERN = /\s+/
const PATH_SEPARATOR = '/'
const OPTION_PREFIX = '-'
const LONG_OPTION_PREFIX = '--'
const OPTION_END = '--'
const VALUE_SEPARATOR = '='
const IMPLIED_CONFIG_VALUE = 'true'
const ALIAS_SECTION = 'alias.'
const PUSH_SECTION = 'push.'
const REMOTE_SECTION = 'remote.'
const MIRROR_VARIABLE = '.mirror'
const PUSH_VARIABLE = '.push'
const CONFIG_ENVIRONMENT_PREFIX = 'GIT_CONFIG'
const ALIAS_SHELL_PREFIX = '!'
const PATTERN_CHARACTER = '*'
const FORCE_PREFIX = '+'
const REFSPEC_SEPARATOR = ':'
const EXPANSION_CHARACTERS = '$`{*?['
const SHORT_FORCE_FLAG = 'f'
const SHORT_DELETE_FLAG = 'd'
const SHORT_VALUE_FLAG = 'o'
const SHELL_COMMAND_FLAG = 'c'
const SHELL_STANDARD_INPUT_FLAG = 's'
const SHELL_VALUE_FLAGS = 'oO'
const SSH_VALUE_FLAGS = 'BbcDEeFIiJLlmOoPpQRSWw'

const protectedBranches: readonly string[] = ['main', 'master']
const branchPrefixes: readonly string[] = ['refs/heads/', 'heads/']
const currentBranchNames: readonly string[] = ['HEAD', '@']
const prefixWords: readonly string[] = ['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']
const shellPrograms: readonly string[] = ['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']
const shellLongOptionsWithValue: readonly string[] = ['--rcfile', '--init-file']
const nixShellVerbs: readonly string[] = ['develop', 'shell']
const nixCommandOptions: readonly string[] = ['--command', '-c']
const configOptions: readonly string[] = ['-c', '--config-env']
const gitOptionsWithValue: readonly string[] = [
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--attr-source',
]
const pushOptionsWithValue: readonly string[] = ['repo', 'receive-pack', 'exec', 'push-option', 'recurse-submodules']
const forcingLongOptions: readonly string[] = ['force', 'force-with-lease', 'mirror', 'delete']
const pushLongOptions: readonly string[] = [
  'all',
  'atomic',
  'branches',
  'delete',
  'dry-run',
  'exec',
  'follow-tags',
  'force',
  'force-if-includes',
  'force-with-lease',
  'ipv4',
  'ipv6',
  'mirror',
  'no-force-with-lease',
  'no-verify',
  'porcelain',
  'progress',
  'prune',
  'push-option',
  'quiet',
  'receive-pack',
  'recurse-submodules',
  'repo',
  'set-upstream',
  'signed',
  'tags',
  'thin',
  'verbose',
  'verify',
]

type OptionGrammar = {
  readonly shortValueFlags: string
  readonly longValueOptions: readonly string[]
  readonly shortCommandFlag: string
  readonly longCommandOption: string
  readonly isAssigning: boolean
}

type Runner = { readonly grammar: OptionGrammar; readonly operandCount: number }

const plainGrammar: OptionGrammar = {
  shortValueFlags: '',
  longValueOptions: [],
  shortCommandFlag: '',
  longCommandOption: '',
  isAssigning: false,
}
const sshGrammar: OptionGrammar = { ...plainGrammar, shortValueFlags: SSH_VALUE_FLAGS }
const runners: ReadonlyMap<string, Runner> = new Map([
  ['command', { grammar: plainGrammar, operandCount: 0 }],
  ['nohup', { grammar: plainGrammar, operandCount: 0 }],
  ['exec', { grammar: { ...plainGrammar, shortValueFlags: 'a' }, operandCount: 0 }],
  ['nice', { grammar: { ...plainGrammar, shortValueFlags: 'n', longValueOptions: ['adjustment'] }, operandCount: 0 }],
  ['time', { grammar: { ...plainGrammar, shortValueFlags: 'fo', longValueOptions: ['format', 'output'] }, operandCount: 0 }],
  [
    'timeout',
    { grammar: { ...plainGrammar, shortValueFlags: 'ks', longValueOptions: ['kill-after', 'signal'] }, operandCount: 1 },
  ],
  [
    'stdbuf',
    { grammar: { ...plainGrammar, shortValueFlags: 'ioe', longValueOptions: ['input', 'output', 'error'] }, operandCount: 0 },
  ],
  [
    'ionice',
    {
      grammar: { ...plainGrammar, shortValueFlags: 'cnpPu', longValueOptions: ['class', 'classdata', 'pid', 'pgid', 'uid'] },
      operandCount: 0,
    },
  ],
  [
    'env',
    {
      grammar: {
        shortValueFlags: 'uC',
        longValueOptions: ['unset', 'chdir'],
        shortCommandFlag: 'S',
        longCommandOption: 'split-string',
        isAssigning: true,
      },
      operandCount: 0,
    },
  ],
])

export const PushVerdictKind = {
  clear: 'clear',
  refused: 'refused',
} as const
export type PushVerdictKind = (typeof PushVerdictKind)[keyof typeof PushVerdictKind]

type PushVerdictPayloads = {
  [PushVerdictKind.clear]: Record<never, never>
  [PushVerdictKind.refused]: { readonly reason: string }
}

type PushVerdictMember<K extends PushVerdictKind> = { readonly kind: K } & PushVerdictPayloads[K]

export type PushVerdict = { [K in PushVerdictKind]: PushVerdictMember<K> }[PushVerdictKind]

export const GuardFailureVerdictKind = {
  run: 'run',
  refused: 'refused',
} as const
export type GuardFailureVerdictKind = (typeof GuardFailureVerdictKind)[keyof typeof GuardFailureVerdictKind]

export type GuardFailureVerdict = { readonly kind: GuardFailureVerdictKind }

/** Judges whether a Bash command holds a `git push` that would force-update or delete `main` or `master`. */
export function pushVerdict(command: string) {
  return commandVerdict({ command, depth: 0 })
}

/** Judges whether a Bash command the guard failed to judge runs: only one that cannot push does. */
export function guardFailureVerdict(command: unknown) {
  if (typeof command === 'string') {
    if (!isPushPossible(command)) {
      const run: GuardFailureVerdict = { kind: GuardFailureVerdictKind.run }
      return run
    }
  }
  const refused: GuardFailureVerdict = { kind: GuardFailureVerdictKind.refused }
  return refused
}

function isPushPossible(command: string) {
  if (command.includes(PUSH_WORD)) {
    return true
  }
  return GIT_WORD_PATTERN.test(command)
}

function clearVerdict() {
  const clear: PushVerdict = { kind: PushVerdictKind.clear }
  return clear
}

function refusal(reason: string) {
  assertCondition(reason.length > 0, 'a refusal states its reason')
  const refused: PushVerdict = { kind: PushVerdictKind.refused, reason }
  return refused
}

function isWithinWrapperDepth(depth: number) {
  assertCondition(Number.isSafeInteger(depth), 'a wrapper depth is an integer')
  assertCondition(depth >= 0, 'a wrapper depth is not negative')
  assertCondition(depth <= WRAPPER_DEPTH_MAX + 1, 'a reading enters at most one level past the wrapper bound')
  return depth <= WRAPPER_DEPTH_MAX
}

function commandVerdict(options: { readonly command: string; readonly depth: number }): PushVerdict {
  if (!isWithinWrapperDepth(options.depth)) {
    return refusal(`shell wrappers in it nest deeper than ${WRAPPER_DEPTH_MAX}`)
  }
  const reading = shellReading(options.command)
  if (reading.kind === ShellReadingKind.unreadable) {
    if (isPushPossible(options.command)) {
      return refusal(`it may push, and ${reading.reason}`)
    }
    return clearVerdict()
  }
  for (const segment of reading.segments) {
    assertCondition(segment.words.length > 0, 'a segment holds a word')
    const verdict = segmentVerdict({ segment, depth: options.depth })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

const ProgramKind = {
  assignment: 'assignment',
  prefix: 'prefix',
  runner: 'runner',
  nix: 'nix',
  git: 'git',
  shell: 'shell',
  evaluation: 'evaluation',
  remoteShell: 'remoteShell',
  other: 'other',
} as const
type ProgramKind = (typeof ProgramKind)[keyof typeof ProgramKind]

type ProgramPayloads = {
  [ProgramKind.assignment]: { readonly name: string }
  [ProgramKind.prefix]: Record<never, never>
  [ProgramKind.runner]: { readonly runner: Runner }
  [ProgramKind.nix]: Record<never, never>
  [ProgramKind.git]: Record<never, never>
  [ProgramKind.shell]: Record<never, never>
  [ProgramKind.evaluation]: Record<never, never>
  [ProgramKind.remoteShell]: Record<never, never>
  [ProgramKind.other]: Record<never, never>
}

type ProgramMember<K extends ProgramKind> = { readonly kind: K } & ProgramPayloads[K]
type Program = { [K in ProgramKind]: ProgramMember<K> }[ProgramKind]
type WrappingProgram = ProgramMember<typeof ProgramKind.runner> | ProgramMember<typeof ProgramKind.nix>

function programOf(word: ShellWord) {
  const assignment = ASSIGNMENT_PATTERN.exec(word.text)
  if (assignment !== null) {
    const name = assignment[1]
    assertCondition(name !== undefined, 'an assignment names its variable')
    const assigning: Program = { kind: ProgramKind.assignment, name }
    return assigning
  }
  if (prefixWords.includes(word.text)) {
    const prefix: Program = { kind: ProgramKind.prefix }
    return prefix
  }
  if (!word.isLiteral) {
    const expanded: Program = { kind: ProgramKind.git }
    return expanded
  }
  const name = programName(word.text)
  const runner = runners.get(name)
  if (runner !== undefined) {
    const running: Program = { kind: ProgramKind.runner, runner }
    return running
  }
  if (shellPrograms.includes(name)) {
    const shell: Program = { kind: ProgramKind.shell }
    return shell
  }
  switch (name) {
    case 'git': {
      const git: Program = { kind: ProgramKind.git }
      return git
    }
    case 'nix': {
      const nix: Program = { kind: ProgramKind.nix }
      return nix
    }
    case 'eval': {
      const evaluation: Program = { kind: ProgramKind.evaluation }
      return evaluation
    }
    case 'ssh': {
      const remoteShell: Program = { kind: ProgramKind.remoteShell }
      return remoteShell
    }
    default: {
      const other: Program = { kind: ProgramKind.other }
      return other
    }
  }
}

function programName(text: string) {
  const separatorIndex = text.lastIndexOf(PATH_SEPARATOR)
  return text.slice(separatorIndex + 1)
}

function segmentVerdict(options: { readonly segment: ShellSegment; readonly depth: number }): PushVerdict {
  const words = options.segment.words
  const environmentNames: string[] = []
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    const program = programOf(word)
    const rest = words.slice(index + 1)
    switch (program.kind) {
      case ProgramKind.assignment:
        environmentNames.push(program.name)
        index += 1
        break
      case ProgramKind.prefix:
        index += 1
        break
      case ProgramKind.runner:
      case ProgramKind.nix: {
        const outcome = wrappedCommand({ words, index, program })
        switch (outcome.kind) {
          case WrappedKind.command:
            assertCondition(outcome.index > index, 'a runner moves the reading forward')
            collectAssignments({ words: words.slice(index + 1, outcome.index), names: environmentNames })
            index = outcome.index
            break
          case WrappedKind.text:
            return commandVerdict({ command: outcome.text, depth: options.depth + 1 })
          case WrappedKind.none:
            return clearVerdict()
          default:
            outcome satisfies never
            return unreachable(outcome)
        }
        break
      }
      case ProgramKind.git:
        return gitVerdict({ words: rest, settings: environmentSettings(environmentNames), depth: options.depth })
      case ProgramKind.shell:
        return shellVerdict({ segment: options.segment, words: rest, depth: options.depth })
      case ProgramKind.evaluation:
        return commandVerdict({ command: joinedText(rest), depth: options.depth + 1 })
      case ProgramKind.remoteShell:
        return remoteShellVerdict({ words: rest, depth: options.depth })
      case ProgramKind.other:
        return hiddenPushVerdict(words.slice(index))
      default:
        program satisfies never
        return unreachable(program)
    }
  }
  return clearVerdict()
}

function collectAssignments(options: { readonly words: readonly ShellWord[]; readonly names: string[] }) {
  for (const word of options.words) {
    const assignment = ASSIGNMENT_PATTERN.exec(word.text)
    if (assignment !== null) {
      const name = assignment[1]
      assertCondition(name !== undefined, 'an assignment names its variable')
      options.names.push(name)
    }
  }
}

function joinedText(words: readonly ShellWord[]) {
  const texts = Array.from(words, wordText)
  return texts.join(' ')
}

function wordText(word: ShellWord) {
  return word.text
}

const WrappedKind = {
  command: 'command',
  text: 'text',
  none: 'none',
} as const
type WrappedKind = (typeof WrappedKind)[keyof typeof WrappedKind]

type WrappedPayloads = {
  [WrappedKind.command]: { readonly index: number }
  [WrappedKind.text]: { readonly text: string }
  [WrappedKind.none]: Record<never, never>
}

type Wrapped = { [K in WrappedKind]: { readonly kind: K } & WrappedPayloads[K] }[WrappedKind]

function wrappedNone() {
  const none: Wrapped = { kind: WrappedKind.none }
  return none
}

function wrappedCommand(options: {
  readonly words: readonly ShellWord[]
  readonly index: number
  readonly program: WrappingProgram
}) {
  switch (options.program.kind) {
    case ProgramKind.runner:
      return runnerCommand({ words: options.words, index: options.index, runner: options.program.runner })
    case ProgramKind.nix:
      return nixCommand({ words: options.words, index: options.index })
    default:
      options.program satisfies never
      return unreachable(options.program)
  }
}

function runnerCommand(options: { readonly words: readonly ShellWord[]; readonly index: number; readonly runner: Runner }) {
  const scan = optionScan({ words: options.words, index: options.index + 1, grammar: options.runner.grammar })
  if (scan.kind === OptionScanKind.truncated) {
    return wrappedNone()
  }
  const commandIndex = scan.index + options.runner.operandCount
  if (scan.commandStrings.length > 0) {
    const rest = joinedText(options.words.slice(commandIndex))
    const texts = [...scan.commandStrings, rest]
    const text: Wrapped = { kind: WrappedKind.text, text: texts.join(' ') }
    return text
  }
  if (commandIndex < options.words.length) {
    const command: Wrapped = { kind: WrappedKind.command, index: commandIndex }
    return command
  }
  return wrappedNone()
}

function nixCommand(options: { readonly words: readonly ShellWord[]; readonly index: number }) {
  let isShellVerbSeen = false
  for (let position = options.index + 1; position < options.words.length; position += 1) {
    const word = options.words[position]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (nixShellVerbs.includes(word.text)) {
      isShellVerbSeen = true
      continue
    }
    if (isShellVerbSeen) {
      if (nixCommandOptions.includes(word.text)) {
        if (position + 1 < options.words.length) {
          const command: Wrapped = { kind: WrappedKind.command, index: position + 1 }
          return command
        }
        return wrappedNone()
      }
    }
  }
  return wrappedNone()
}

const OptionScanKind = {
  scanned: 'scanned',
  truncated: 'truncated',
} as const
type OptionScanKind = (typeof OptionScanKind)[keyof typeof OptionScanKind]

type OptionScanPayloads = {
  [OptionScanKind.scanned]: { readonly index: number; readonly commandStrings: readonly string[] }
  [OptionScanKind.truncated]: Record<never, never>
}

type OptionScan = { [K in OptionScanKind]: { readonly kind: K } & OptionScanPayloads[K] }[OptionScanKind]

function isOptionWord(text: string) {
  if (!text.startsWith(OPTION_PREFIX)) {
    return false
  }
  return text.length > OPTION_PREFIX.length
}

function optionScan(options: { readonly words: readonly ShellWord[]; readonly index: number; readonly grammar: OptionGrammar }) {
  const words = options.words
  const grammar = options.grammar
  const commandStrings: string[] = []
  const truncated: OptionScan = { kind: OptionScanKind.truncated }
  let index = options.index
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    const text = word.text
    if (text === OPTION_END) {
      index += 1
      break
    }
    if (grammar.isAssigning) {
      if (ASSIGNMENT_PATTERN.test(text)) {
        index += 1
        continue
      }
    }
    if (!isOptionWord(text)) {
      break
    }
    index += 1
    const option = optionValue({ text, grammar })
    if (option.kind === OptionValueKind.next) {
      const value = words[index]
      if (value === undefined) {
        return truncated
      }
      index += 1
      if (option.isCommand) {
        commandStrings.push(value.text)
      }
    }
    if (option.kind === OptionValueKind.attached) {
      if (option.isCommand) {
        commandStrings.push(option.value)
      }
    }
  }
  const scanned: OptionScan = { kind: OptionScanKind.scanned, index, commandStrings }
  return scanned
}

const OptionValueKind = {
  none: 'none',
  attached: 'attached',
  next: 'next',
} as const
type OptionValueKind = (typeof OptionValueKind)[keyof typeof OptionValueKind]

type OptionValuePayloads = {
  [OptionValueKind.none]: Record<never, never>
  [OptionValueKind.attached]: { readonly value: string; readonly isCommand: boolean }
  [OptionValueKind.next]: { readonly isCommand: boolean }
}

type OptionValue = { [K in OptionValueKind]: { readonly kind: K } & OptionValuePayloads[K] }[OptionValueKind]

function optionValue(options: { readonly text: string; readonly grammar: OptionGrammar }) {
  const text = options.text
  const grammar = options.grammar
  if (text.startsWith(LONG_OPTION_PREFIX)) {
    const name = longOptionName(text)
    const isCommand = name === grammar.longCommandOption
    const separatorIndex = text.indexOf(VALUE_SEPARATOR)
    if (separatorIndex >= 0) {
      const attached: OptionValue = { kind: OptionValueKind.attached, value: text.slice(separatorIndex + 1), isCommand }
      return attached
    }
    if (grammar.longValueOptions.includes(name) || isCommand) {
      const next: OptionValue = { kind: OptionValueKind.next, isCommand }
      return next
    }
    const none: OptionValue = { kind: OptionValueKind.none }
    return none
  }
  const flags = text.slice(OPTION_PREFIX.length)
  for (const [flagIndex, flag] of Array.from(flags).entries()) {
    const isCommand = flag === grammar.shortCommandFlag
    if (grammar.shortValueFlags.includes(flag) || isCommand) {
      const value = flags.slice(flagIndex + 1)
      if (value === '') {
        const next: OptionValue = { kind: OptionValueKind.next, isCommand }
        return next
      }
      const attached: OptionValue = { kind: OptionValueKind.attached, value, isCommand }
      return attached
    }
  }
  const none: OptionValue = { kind: OptionValueKind.none }
  return none
}

function shellVerdict(options: {
  readonly segment: ShellSegment
  readonly words: readonly ShellWord[]
  readonly depth: number
}): PushVerdict {
  const words = options.words
  let isCommandString = false
  let isStandardInput = false
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    const text = word.text
    if (text === OPTION_END) {
      index += 1
      break
    }
    if (text.startsWith(LONG_OPTION_PREFIX)) {
      index += 1
      if (shellLongOptionsWithValue.includes(text)) {
        index += 1
      }
      continue
    }
    if (!isShellOptionWord(text)) {
      break
    }
    index += 1
    for (const flag of text.slice(1)) {
      if (flag === SHELL_COMMAND_FLAG) {
        isCommandString = true
      }
      if (flag === SHELL_STANDARD_INPUT_FLAG) {
        isStandardInput = true
      }
      if (SHELL_VALUE_FLAGS.includes(flag)) {
        index += 1
      }
    }
  }
  const operand = words[index]
  if (isCommandString) {
    if (operand === undefined) {
      return clearVerdict()
    }
    return commandVerdict({ command: operand.text, depth: options.depth + 1 })
  }
  if (operand !== undefined) {
    if (!isStandardInput) {
      return clearVerdict()
    }
  }
  return inputsVerdict({ texts: shellInputs(options.segment), depth: options.depth })
}

function isShellOptionWord(text: string) {
  if (text.length < 2) {
    return false
  }
  if (text.startsWith(OPTION_PREFIX)) {
    return true
  }
  return text.startsWith(FORCE_PREFIX)
}

function shellInputs(segment: ShellSegment) {
  const texts: string[] = []
  for (const input of segment.inputs) {
    texts.push(input)
  }
  for (const source of segment.pipeSources) {
    const sourceArguments = source.words.slice(1)
    texts.push(joinedText(sourceArguments))
    for (const input of source.inputs) {
      texts.push(input)
    }
  }
  return texts
}

function inputsVerdict(options: { readonly texts: readonly string[]; readonly depth: number }): PushVerdict {
  for (const text of options.texts) {
    const verdict = commandVerdict({ command: text, depth: options.depth + 1 })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

function remoteShellVerdict(options: { readonly words: readonly ShellWord[]; readonly depth: number }): PushVerdict {
  const scan = optionScan({ words: options.words, index: 0, grammar: sshGrammar })
  if (scan.kind === OptionScanKind.truncated) {
    return clearVerdict()
  }
  const remoteWords = options.words.slice(scan.index + 1)
  if (remoteWords.length === 0) {
    return clearVerdict()
  }
  return commandVerdict({ command: joinedText(remoteWords), depth: options.depth + 1 })
}

function hiddenPushVerdict(words: readonly ShellWord[]) {
  let gitIndex = -1
  let pushIndex = -1
  for (const [index, word] of words.entries()) {
    if (gitIndex < 0) {
      if (isGitWord(word)) {
        gitIndex = index
      }
      continue
    }
    if (pushIndex < 0) {
      if (word.text === PUSH_WORD) {
        pushIndex = index
      }
      continue
    }
    if (isForcingSignal(word.text)) {
      return refusal('a forcing `git push` stands behind a command this guard does not read')
    }
  }
  return clearVerdict()
}

function isGitWord(word: ShellWord) {
  if (!word.isLiteral) {
    return true
  }
  return programName(word.text) === 'git'
}

function isForcingSignal(text: string) {
  if (text.startsWith(FORCE_PREFIX)) {
    return true
  }
  if (text.startsWith(REFSPEC_SEPARATOR)) {
    return true
  }
  if (text.startsWith(LONG_OPTION_PREFIX)) {
    const option = resolvePushOption(longOptionName(text))
    return forcingLongOptions.includes(option)
  }
  if (text.startsWith(OPTION_PREFIX)) {
    return text.includes(SHORT_FORCE_FLAG) || text.includes(SHORT_DELETE_FLAG)
  }
  return false
}

const ConfigSettingKind = {
  valued: 'valued',
  named: 'named',
  unnamed: 'unnamed',
} as const
type ConfigSettingKind = (typeof ConfigSettingKind)[keyof typeof ConfigSettingKind]

type ConfigSettingPayloads = {
  [ConfigSettingKind.valued]: { readonly key: string; readonly value: string; readonly label: string }
  [ConfigSettingKind.named]: { readonly key: string; readonly label: string }
  [ConfigSettingKind.unnamed]: { readonly label: string }
}

type ConfigSetting = { [K in ConfigSettingKind]: { readonly kind: K } & ConfigSettingPayloads[K] }[ConfigSettingKind]

function environmentSettings(names: readonly string[]) {
  const settings: ConfigSetting[] = []
  for (const name of names) {
    if (name.startsWith(CONFIG_ENVIRONMENT_PREFIX)) {
      settings.push({ kind: ConfigSettingKind.unnamed, label: name })
    }
  }
  return settings
}

function commandLineSetting(options: { readonly option: string; readonly value: string }) {
  const separatorIndex = options.value.indexOf(VALUE_SEPARATOR)
  let key = options.value
  let value = IMPLIED_CONFIG_VALUE
  if (separatorIndex >= 0) {
    key = options.value.slice(0, separatorIndex)
    value = options.value.slice(separatorIndex + 1)
  }
  const label = `${options.option} ${key}`
  if (options.option === '--config-env') {
    const named: ConfigSetting = { kind: ConfigSettingKind.named, key: key.toLowerCase(), label }
    return named
  }
  const valued: ConfigSetting = { kind: ConfigSettingKind.valued, key: key.toLowerCase(), value, label }
  return valued
}

function gitVerdict(options: {
  readonly words: readonly ShellWord[]
  readonly settings: readonly ConfigSetting[]
  readonly depth: number
}): PushVerdict {
  if (!isWithinWrapperDepth(options.depth)) {
    return refusal(`shell wrappers in it nest deeper than ${WRAPPER_DEPTH_MAX}`)
  }
  const words = options.words
  const commandLineSettings: ConfigSetting[] = []
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (!word.text.startsWith(OPTION_PREFIX)) {
      break
    }
    index += 1
    const separatorIndex = word.text.indexOf(VALUE_SEPARATOR)
    let option = word.text
    let value = ''
    if (separatorIndex >= 0) {
      option = word.text.slice(0, separatorIndex)
      value = word.text.slice(separatorIndex + 1)
    }
    if (!gitOptionsWithValue.includes(option)) {
      continue
    }
    if (separatorIndex < 0) {
      const valueWord = words[index]
      if (valueWord === undefined) {
        return clearVerdict()
      }
      value = valueWord.text
      index += 1
    }
    if (configOptions.includes(option)) {
      commandLineSettings.push(commandLineSetting({ option, value }))
    }
  }
  const settings = options.settings.concat(commandLineSettings)
  const subcommand = words[index]
  if (subcommand === undefined) {
    return clearVerdict()
  }
  const rest = words.slice(index + 1)
  if (subcommand.text !== PUSH_WORD) {
    const alias = aliasVerdict({ name: subcommand.text, rest, settings, depth: options.depth })
    if (alias.kind !== AliasKind.absent) {
      return alias.verdict
    }
    if (subcommand.isLiteral) {
      return clearVerdict()
    }
  }
  return configuredPushVerdict({ push: pushReading(rest), settings })
}

const AliasKind = {
  absent: 'absent',
  judged: 'judged',
} as const
type AliasKind = (typeof AliasKind)[keyof typeof AliasKind]

type AliasPayloads = {
  [AliasKind.absent]: Record<never, never>
  [AliasKind.judged]: { readonly verdict: PushVerdict }
}

type Alias = { [K in AliasKind]: { readonly kind: K } & AliasPayloads[K] }[AliasKind]

function aliasVerdict(options: {
  readonly name: string
  readonly rest: readonly ShellWord[]
  readonly settings: readonly ConfigSetting[]
  readonly depth: number
}): Alias {
  const key = `${ALIAS_SECTION}${options.name.toLowerCase()}`
  for (const setting of options.settings) {
    switch (setting.kind) {
      case ConfigSettingKind.valued:
        if (setting.key === key) {
          return { kind: AliasKind.judged, verdict: aliasExpansionVerdict({ ...options, value: setting.value }) }
        }
        break
      case ConfigSettingKind.named:
        if (setting.key === key) {
          const verdict = refusal(`it runs an alias \`${setting.label}\` sets from the environment, which this guard does not read`)
          return { kind: AliasKind.judged, verdict }
        }
        break
      case ConfigSettingKind.unnamed:
        break
      default:
        setting satisfies never
        return unreachable(setting)
    }
  }
  return { kind: AliasKind.absent }
}

function aliasExpansionVerdict(options: {
  readonly value: string
  readonly rest: readonly ShellWord[]
  readonly settings: readonly ConfigSetting[]
  readonly depth: number
}): PushVerdict {
  if (options.value.startsWith(ALIAS_SHELL_PREFIX)) {
    const shellCommand = options.value.slice(ALIAS_SHELL_PREFIX.length)
    const command = `${shellCommand} ${joinedText(options.rest)}`
    return commandVerdict({ command, depth: options.depth + 1 })
  }
  const expansion = options.value.split(WHITESPACE_PATTERN)
  const words: ShellWord[] = []
  for (const text of expansion) {
    if (text !== '') {
      words.push({ text, isLiteral: true })
    }
  }
  for (const word of options.rest) {
    words.push(word)
  }
  return gitVerdict({ words, settings: options.settings, depth: options.depth + 1 })
}

function configuredPushVerdict(options: { readonly push: PushReading; readonly settings: readonly ConfigSetting[] }) {
  const target = pushTargetVerdict(options.push)
  if (target.kind === PushVerdictKind.refused) {
    return target
  }
  for (const setting of options.settings) {
    if (isPushSourceSetting(setting)) {
      return refusal(`it pushes under \`${setting.label}\`, which sets what a push sends`)
    }
  }
  if (!isRewriting(options.push)) {
    return target
  }
  for (const setting of options.settings) {
    if (isGuardedSetting(setting)) {
      return refusal(`it forces or deletes under \`${setting.label}\`, which can change what a push sends`)
    }
  }
  return target
}

function settingKeys(setting: ConfigSetting) {
  switch (setting.kind) {
    case ConfigSettingKind.valued:
    case ConfigSettingKind.named:
      return [setting.key]
    case ConfigSettingKind.unnamed:
      return []
    default:
      setting satisfies never
      return unreachable(setting)
  }
}

function isPushSourceSetting(setting: ConfigSetting) {
  for (const key of settingKeys(setting)) {
    if (key.startsWith(REMOTE_SECTION)) {
      if (key.endsWith(MIRROR_VARIABLE)) {
        return true
      }
      if (key.endsWith(PUSH_VARIABLE)) {
        return true
      }
    }
  }
  return false
}

function isGuardedSetting(setting: ConfigSetting) {
  if (setting.kind === ConfigSettingKind.unnamed) {
    return true
  }
  if (setting.key.startsWith(ALIAS_SECTION)) {
    return true
  }
  if (setting.key.startsWith(PUSH_SECTION)) {
    return true
  }
  return isPushSourceSetting(setting)
}

function isRewriting(push: PushReading) {
  if (push.isForced) {
    return true
  }
  if (push.isDeleting) {
    return true
  }
  if (push.isMirror) {
    return true
  }
  if (push.isPruning) {
    return true
  }
  for (const refspec of push.refspecs) {
    if (refspec.text.startsWith(FORCE_PREFIX)) {
      return true
    }
    if (refspec.text.startsWith(REFSPEC_SEPARATOR)) {
      return true
    }
  }
  return false
}

type PushReading = {
  readonly isForced: boolean
  readonly isDeleting: boolean
  readonly isMirror: boolean
  readonly isEveryBranch: boolean
  readonly isPruning: boolean
  readonly refspecs: readonly ShellWord[]
}

function pushReading(words: readonly ShellWord[]) {
  let isForced = false
  let isDeleting = false
  let isMirror = false
  let isEveryBranch = false
  let isPruning = false
  let isOptionEnded = false
  const positionals: ShellWord[] = []
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    index += 1
    if (isOptionEnded || !word.text.startsWith(OPTION_PREFIX) || word.text === OPTION_PREFIX) {
      positionals.push(word)
      continue
    }
    if (word.text === OPTION_END) {
      isOptionEnded = true
      continue
    }
    if (word.text.startsWith(LONG_OPTION_PREFIX)) {
      const option = resolvePushOption(longOptionName(word.text))
      const isValueAttached = word.text.includes(VALUE_SEPARATOR)
      switch (option) {
        case 'force':
        case 'force-with-lease':
          isForced = true
          break
        case 'delete':
          isDeleting = true
          break
        case 'mirror':
          isMirror = true
          break
        case 'all':
        case 'branches':
          isEveryBranch = true
          break
        case 'prune':
          isPruning = true
          break
        default:
          break
      }
      if (!isValueAttached) {
        if (pushOptionsWithValue.includes(option)) {
          index += 1
        }
      }
      continue
    }
    const flags = word.text.slice(OPTION_PREFIX.length)
    for (const [flagIndex, flag] of Array.from(flags).entries()) {
      if (flag === SHORT_FORCE_FLAG) {
        isForced = true
      }
      if (flag === SHORT_DELETE_FLAG) {
        isDeleting = true
      }
      if (flag === SHORT_VALUE_FLAG) {
        if (flagIndex === flags.length - 1) {
          index += 1
        }
        break
      }
    }
  }
  const reading: PushReading = {
    isForced,
    isDeleting,
    isMirror,
    isEveryBranch,
    isPruning,
    refspecs: positionals.slice(1),
  }
  return reading
}

function longOptionName(text: string) {
  assertCondition(text.startsWith(LONG_OPTION_PREFIX), 'a long option opens with two dashes')
  const [name] = text.slice(LONG_OPTION_PREFIX.length).split(VALUE_SEPARATOR)
  assertCondition(name !== undefined, 'a split string holds a first piece')
  return name
}

function resolvePushOption(name: string) {
  if (pushLongOptions.includes(name)) {
    return name
  }
  if (name === '') {
    return name
  }
  const candidates = pushLongOptions.filter(function isAbbreviatedBy(option) {
    return option.startsWith(name)
  })
  if (candidates.length === 1) {
    const [candidate] = candidates
    assertCondition(candidate !== undefined, 'a single candidate stands at index zero')
    return candidate
  }
  return name
}

function pushTargetVerdict(push: PushReading) {
  if (push.isMirror) {
    return refusal('`--mirror` force-updates and deletes every branch on the remote, main and master included')
  }
  if (push.isEveryBranch) {
    if (push.isForced) {
      return refusal('it forces every branch on the remote, main and master included')
    }
    if (push.isPruning) {
      return refusal('it prunes every branch on the remote, main and master included')
    }
  }
  if (push.refspecs.length === 0) {
    return noRefspecVerdict(push)
  }
  for (const refspec of push.refspecs) {
    const verdict = refspecVerdict({ refspec, push })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

function noRefspecVerdict(push: PushReading) {
  assertCondition(push.refspecs.length === 0, 'the push names no refspec')
  if (push.isForced) {
    return refusal(
      'it force-pushes with no refspec, so `push.default` and the upstream choose its target, which the command does not show',
    )
  }
  if (push.isPruning) {
    return refusal('`--prune` with no refspec deletes branches its configuration selects, which the command does not show')
  }
  return clearVerdict()
}

function refspecVerdict(options: { readonly refspec: ShellWord; readonly push: PushReading }) {
  const text = options.refspec.text
  const isPlusForced = text.startsWith(FORCE_PREFIX)
  let body = text
  if (isPlusForced) {
    body = text.slice(FORCE_PREFIX.length)
  }
  const separatorIndex = body.indexOf(REFSPEC_SEPARATOR)
  const isSeparated = separatorIndex >= 0
  let source = body
  let destination = body
  if (isSeparated) {
    source = body.slice(0, separatorIndex)
    destination = body.slice(separatorIndex + REFSPEC_SEPARATOR.length)
  }
  if (destination === '') {
    destination = source
  }
  let isDeleting = options.push.isDeleting
  if (isSeparated) {
    if (source === '') {
      isDeleting = true
    }
  }
  const isPattern = destination.includes(PATTERN_CHARACTER)
  let isPrunedPattern = false
  if (options.push.isPruning) {
    isPrunedPattern = isPattern
  }
  const isTargetRewritten = options.push.isForced || isPlusForced || isDeleting || isPrunedPattern
  if (!options.refspec.isLiteral) {
    return expandedRefspecVerdict({ text, source, isSeparated, isTargetRewritten })
  }
  if (!isTargetRewritten) {
    return clearVerdict()
  }
  if (isPattern) {
    return refusal(`its refspec \`${text}\` is a pattern that reaches main and master`)
  }
  if (!isSeparated) {
    if (currentBranchNames.includes(source)) {
      return refusal(`its refspec \`${text}\` targets the current branch, which the command does not show`)
    }
  }
  const branch = branchName(destination)
  if (!protectedBranches.includes(branch)) {
    return clearVerdict()
  }
  if (isDeleting) {
    return refusal(`it deletes \`${branch}\` through \`${text}\``)
  }
  return refusal(`it force-updates \`${branch}\` through \`${text}\``)
}

function expandedRefspecVerdict(options: {
  readonly text: string
  readonly source: string
  readonly isSeparated: boolean
  readonly isTargetRewritten: boolean
}) {
  const reason = `its refspec \`${options.text}\` is expanded by the shell, so the branch it reaches cannot be read`
  if (options.isTargetRewritten) {
    return refusal(reason)
  }
  if (options.text.includes(FORCE_PREFIX)) {
    return refusal(reason)
  }
  if (options.isSeparated) {
    if (isExpandable(options.source)) {
      return refusal(reason)
    }
  }
  return clearVerdict()
}

function isExpandable(text: string) {
  for (const character of text) {
    if (EXPANSION_CHARACTERS.includes(character)) {
      return true
    }
  }
  return false
}

function branchName(destination: string) {
  for (const prefix of branchPrefixes) {
    if (destination.startsWith(prefix)) {
      return destination.slice(prefix.length)
    }
  }
  return destination
}
