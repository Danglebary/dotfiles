import { assertCondition, unreachable } from './assert'
import type { ShellSegment, ShellWord } from './shell-words'
import { ShellReadingKind, shellReading } from './shell-words'

const PUSH_WORD = 'push'
const CONFIG_WORD = 'config'
const GIT_PROGRAM = 'git'
const NIX_PROGRAM = 'nix'
const GIT_DASHED_PREFIX = 'git-'
const GIT_ENVIRONMENT_PREFIX = 'GIT_'
const GIT_WORD_PATTERN = /\bgit\b/
const QUOTING_PATTERN = /['"\\]/g
const ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*=/
const WHITESPACE_PATTERN = /\s+/
const PATH_SEPARATOR = '/'
const OPTION_PREFIX = '-'
const LONG_OPTION_PREFIX = '--'
const OPTION_END = '--'
const VALUE_SEPARATOR = '='
const PATTERN_CHARACTER = '*'
const FORCE_PREFIX = '+'
const REFSPEC_SEPARATOR = ':'
const MIRROR_OPTION = '--mirror'
const PRUNE_OPTION = '--prune'
const GIT_BUILTINS = `
add am annotate apply archive backfill bisect blame branch bugreport bundle cat-file check-attr check-ignore
check-mailmap check-ref-format checkout checkout--worker checkout-index cherry cherry-pick clean clone column commit
commit-graph commit-tree config count-objects credential credential-cache credential-cache--daemon credential-store
describe diagnose diff diff-files diff-index diff-pairs diff-tree difftool fast-export fast-import fetch fetch-pack
fmt-merge-msg for-each-ref format-patch fsck fsck-objects fsmonitor--daemon gc get-tar-commit-id grep hash-object help
history index-pack init init-db interpret-trailers last-modified log ls-files ls-remote ls-tree mailinfo mailsplit
maintenance merge merge-base merge-file merge-index merge-ours merge-recursive merge-recursive-ours
merge-recursive-theirs merge-subtree merge-tree mktag mktree multi-pack-index mv name-rev notes pack-objects
pack-redundant pack-refs patch-id pickaxe prune prune-packed pull range-diff read-tree rebase receive-pack reflog refs
remote repack replace replay repo rerere reset restore rev-list rev-parse revert rm shortlog show show-branch
show-index show-ref sparse-checkout stage stash status stripspace switch symbolic-ref tag unpack-file unpack-objects
update-index update-ref update-server-info upload-archive upload-archive--writer upload-pack var verify-commit
verify-pack verify-tag version whatchanged worktree write-tree
`

const gitBuiltins: ReadonlySet<string> = new Set(GIT_BUILTINS.trim().split(WHITESPACE_PATTERN))
const protectedBranches: readonly string[] = ['main', 'master']
const branchPrefixes: readonly string[] = ['refs/heads/', 'heads/']
const currentBranchNames: readonly string[] = ['HEAD', '@']
const prefixWords: readonly string[] = ['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']
const interpreters: readonly string[] = [
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'fish',
  'eval',
  'exec',
  'source',
  '.',
  'ssh',
  'sudo',
  'doas',
  'xargs',
  'find',
  'watch',
  'parallel',
]
const nixShellVerbs: readonly string[] = ['develop', 'shell']
const nixCommandOptions: readonly string[] = ['--command', '-c']
const configOptions: readonly string[] = ['-c', '--config-env']
const forcingOptions: readonly string[] = ['-f', '--force', '--force-with-lease']
const deletingOptions: readonly string[] = ['-d', '--delete']
const everyBranchOptions: readonly string[] = ['--all', '--branches']

type OptionGrammar = {
  readonly flags: readonly string[]
  readonly valued: readonly string[]
  readonly isInterleaved: boolean
  readonly isAssigning: boolean
}

type Runner = { readonly grammar: OptionGrammar; readonly operandCount: number }

const runnerGrammar: OptionGrammar = { flags: [], valued: [], isInterleaved: false, isAssigning: false }
const runners: ReadonlyMap<string, Runner> = new Map([
  ['nohup', { grammar: runnerGrammar, operandCount: 0 }],
  ['command', { grammar: { ...runnerGrammar, flags: ['-p', '-v', '-V'] }, operandCount: 0 }],
  ['nice', { grammar: { ...runnerGrammar, valued: ['-n', '--adjustment'] }, operandCount: 0 }],
  [
    'timeout',
    {
      grammar: {
        ...runnerGrammar,
        flags: ['-v', '--verbose', '--foreground', '--preserve-status'],
        valued: ['-s', '--signal', '-k', '--kill-after'],
      },
      operandCount: 1,
    },
  ],
  [
    'env',
    {
      grammar: {
        ...runnerGrammar,
        flags: ['-i', '--ignore-environment'],
        valued: ['-u', '--unset', '-C', '--chdir'],
        isAssigning: true,
      },
      operandCount: 0,
    },
  ],
])
const gitGlobalGrammar: OptionGrammar = {
  flags: [
    '-p',
    '-P',
    '--paginate',
    '--no-pager',
    '--bare',
    '--no-optional-locks',
    '--no-replace-objects',
    '--no-advice',
    '--literal-pathspecs',
    '--glob-pathspecs',
    '--noglob-pathspecs',
    '--icase-pathspecs',
  ],
  valued: ['-C', '--git-dir', '--work-tree', '--attr-source', ...configOptions],
  isInterleaved: false,
  isAssigning: false,
}
const pushGrammar: OptionGrammar = {
  flags: [
    ...forcingOptions,
    ...deletingOptions,
    ...everyBranchOptions,
    MIRROR_OPTION,
    PRUNE_OPTION,
    '--no-force-with-lease',
    '--force-if-includes',
    '--no-force-if-includes',
    '-u',
    '--set-upstream',
    '-n',
    '--dry-run',
    '-v',
    '--verbose',
    '-q',
    '--quiet',
    '--porcelain',
    '--progress',
    '--no-progress',
    '--verify',
    '--no-verify',
    '--tags',
    '--follow-tags',
    '--no-follow-tags',
    '--atomic',
    '--no-atomic',
    '--signed',
    '--no-signed',
    '--thin',
    '--no-thin',
    '-4',
    '--ipv4',
    '-6',
    '--ipv6',
  ],
  valued: ['-o', '--push-option', '--recurse-submodules'],
  isInterleaved: true,
  isAssigning: false,
}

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

/**
 * Judges a Bash command: one that cannot push is clear, and one that can is clear only where every push in it
 * is read in literal words and neither force-updates nor deletes `main` or `master`.
 */
export function pushVerdict(command: string): PushVerdict {
  const reading = shellReading(command)
  if (reading.kind === ShellReadingKind.unreadable) {
    if (isPushPossible(command)) {
      return refusal(`it may push, and ${reading.reason}`)
    }
    return clearVerdict()
  }
  if (!isPushNamed(command)) {
    if (!reading.segments.some(isPushReachable)) {
      return clearVerdict()
    }
  }
  if (command.includes(GIT_ENVIRONMENT_PREFIX)) {
    return refusal(`it names a \`${GIT_ENVIRONMENT_PREFIX}\` environment variable, which can change what a push does`)
  }
  for (const segment of reading.segments) {
    assertCondition(segment.words.length > 0, 'a segment holds a word')
    const verdict = segmentVerdict(segment)
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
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
  if (isPushNamed(command)) {
    return true
  }
  return GIT_WORD_PATTERN.test(command)
}

function isPushNamed(text: string) {
  const unquoted = text.replace(QUOTING_PATTERN, '')
  return unquoted.includes(PUSH_WORD)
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

function expandedWordVerdict(words: readonly ShellWord[]) {
  for (const word of words) {
    if (!word.isLiteral) {
      return refusal(`its word \`${word.text}\` is expanded by the shell, so what it runs cannot be read`)
    }
  }
  return clearVerdict()
}

function indirectionRefusal(name: string) {
  return refusal(`\`${name}\` runs commands this guard does not read`)
}

function isPushReachable(segment: ShellSegment) {
  const start = commandStart(segment.words)
  switch (start.kind) {
    case StartKind.none:
      return false
    case StartKind.refused:
      return true
    case StartKind.found:
      break
    default:
      start satisfies never
      return unreachable(start)
  }
  const call = gitCall({ words: segment.words, index: start.index })
  switch (call.kind) {
    case GitCallKind.other:
    case GitCallKind.bare:
      return false
    case GitCallKind.refused:
      return true
    case GitCallKind.subcommand:
      if (!call.subcommand.isLiteral) {
        return true
      }
      return !gitBuiltins.has(call.subcommand.text)
    default:
      call satisfies never
      return unreachable(call)
  }
}

function segmentVerdict(segment: ShellSegment): PushVerdict {
  const words = segment.words
  const start = commandStart(words)
  switch (start.kind) {
    case StartKind.none:
      return clearVerdict()
    case StartKind.refused:
      return refusal(start.reason)
    case StartKind.found:
      break
    default:
      start satisfies never
      return unreachable(start)
  }
  const word = words[start.index]
  assertCondition(word !== undefined, 'a command word stands where the reading found it')
  assertCondition(word.isLiteral, 'a found command word is literal')
  const name = programName(word.text)
  if (interpreters.includes(name)) {
    return indirectionRefusal(name)
  }
  if (isPushNamed(fedText(segment))) {
    return refusal(`\`${name}\` is fed text naming push`)
  }
  const call = gitCall({ words, index: start.index })
  switch (call.kind) {
    case GitCallKind.other:
      return hiddenGitVerdict({ name, words: words.slice(start.index + 1) })
    case GitCallKind.bare:
      return clearVerdict()
    case GitCallKind.refused:
      return refusal(call.reason)
    case GitCallKind.subcommand:
      return gitVerdict(call)
    default:
      call satisfies never
      return unreachable(call)
  }
}

function fedText(segment: ShellSegment) {
  const texts: string[] = []
  for (const input of segment.inputs) {
    texts.push(input)
  }
  for (const source of segment.pipeSources) {
    texts.push(joinedText(source.words))
  }
  return texts.join('\n')
}

function joinedText(words: readonly ShellWord[]) {
  const texts = Array.from(words, wordText)
  return texts.join(' ')
}

function wordText(word: ShellWord) {
  return word.text
}

function programName(text: string) {
  const separatorIndex = text.lastIndexOf(PATH_SEPARATOR)
  return text.slice(separatorIndex + 1)
}

function hiddenGitVerdict(options: { readonly name: string; readonly words: readonly ShellWord[] }) {
  for (const word of options.words) {
    if (word.isLiteral) {
      const name = programName(word.text)
      if (name === GIT_PROGRAM || name.startsWith(GIT_DASHED_PREFIX)) {
        return indirectionRefusal(options.name)
      }
    }
  }
  return clearVerdict()
}

const StartKind = {
  found: 'found',
  none: 'none',
  refused: 'refused',
} as const

type Start =
  | { readonly kind: typeof StartKind.found; readonly index: number }
  | { readonly kind: typeof StartKind.none }
  | { readonly kind: typeof StartKind.refused; readonly reason: string }

function commandStart(words: readonly ShellWord[]): Start {
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    const expanded = expandedWordVerdict([word])
    if (expanded.kind === PushVerdictKind.refused) {
      return { kind: StartKind.refused, reason: expanded.reason }
    }
    if (prefixWords.includes(word.text)) {
      index += 1
      continue
    }
    if (ASSIGNMENT_PATTERN.test(word.text)) {
      index += 1
      continue
    }
    const name = programName(word.text)
    let commandIndex = index
    const runner = runners.get(name)
    if (runner !== undefined) {
      const reading = optionReading({ words, start: index + 1, grammar: runner.grammar, owner: name })
      if (reading.kind === OptionReadingKind.refused) {
        return { kind: StartKind.refused, reason: reading.reason }
      }
      commandIndex = reading.end + runner.operandCount
    }
    if (name === NIX_PROGRAM) {
      commandIndex = nixCommandIndex({ words, index })
    }
    if (commandIndex === index) {
      return { kind: StartKind.found, index }
    }
    assertCondition(commandIndex > index, 'a runner moves the reading forward')
    const skipped = expandedWordVerdict(words.slice(index + 1, commandIndex))
    if (skipped.kind === PushVerdictKind.refused) {
      return { kind: StartKind.refused, reason: skipped.reason }
    }
    index = commandIndex
  }
  return { kind: StartKind.none }
}

function nixCommandIndex(options: { readonly words: readonly ShellWord[]; readonly index: number }) {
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
        return position + 1
      }
    }
  }
  return options.index
}

const OptionReadingKind = {
  read: 'read',
  refused: 'refused',
} as const

type OptionReading =
  | {
      readonly kind: typeof OptionReadingKind.read
      readonly names: readonly string[]
      readonly operands: readonly ShellWord[]
      readonly end: number
    }
  | { readonly kind: typeof OptionReadingKind.refused; readonly reason: string }

function isOptionWord(text: string) {
  if (!text.startsWith(OPTION_PREFIX)) {
    return false
  }
  return text.length > OPTION_PREFIX.length
}

function optionReading(options: {
  readonly words: readonly ShellWord[]
  readonly start: number
  readonly grammar: OptionGrammar
  readonly owner: string
}): OptionReading {
  const words = options.words
  const grammar = options.grammar
  const names: string[] = []
  const operands: ShellWord[] = []
  let isOptionEnded = false
  let index = options.start
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (isOptionEnded || !isOptionWord(word.text)) {
      if (grammar.isAssigning) {
        if (ASSIGNMENT_PATTERN.test(word.text)) {
          index += 1
          continue
        }
      }
      if (!grammar.isInterleaved) {
        break
      }
      operands.push(word)
      index += 1
      continue
    }
    index += 1
    if (word.text === OPTION_END) {
      if (!grammar.isInterleaved) {
        break
      }
      isOptionEnded = true
      continue
    }
    const parsed = parsedOption({ text: word.text, grammar })
    if (parsed.kind === ParsedOptionKind.unknown) {
      return { kind: OptionReadingKind.refused, reason: `\`${options.owner} ${parsed.name}\` is an option this guard does not read` }
    }
    for (const name of parsed.names) {
      names.push(name)
    }
    if (parsed.isValueNext) {
      index += 1
    }
  }
  return { kind: OptionReadingKind.read, names, operands, end: Math.min(index, words.length) }
}

const ParsedOptionKind = {
  known: 'known',
  unknown: 'unknown',
} as const

type ParsedOption =
  | { readonly kind: typeof ParsedOptionKind.known; readonly names: readonly string[]; readonly isValueNext: boolean }
  | { readonly kind: typeof ParsedOptionKind.unknown; readonly name: string }

function parsedOption(options: { readonly text: string; readonly grammar: OptionGrammar }): ParsedOption {
  const text = options.text
  const grammar = options.grammar
  if (text.startsWith(LONG_OPTION_PREFIX)) {
    const separatorIndex = text.indexOf(VALUE_SEPARATOR)
    let name = text
    if (separatorIndex >= 0) {
      name = text.slice(0, separatorIndex)
    }
    if (grammar.valued.includes(name)) {
      return { kind: ParsedOptionKind.known, names: [name], isValueNext: separatorIndex < 0 }
    }
    if (grammar.flags.includes(name)) {
      return { kind: ParsedOptionKind.known, names: [name], isValueNext: false }
    }
    return { kind: ParsedOptionKind.unknown, name }
  }
  const flags = Array.from(text.slice(OPTION_PREFIX.length))
  const names: string[] = []
  for (const [flagIndex, flag] of flags.entries()) {
    const name = `${OPTION_PREFIX}${flag}`
    names.push(name)
    if (grammar.valued.includes(name)) {
      return { kind: ParsedOptionKind.known, names, isValueNext: flagIndex === flags.length - 1 }
    }
    if (!grammar.flags.includes(name)) {
      return { kind: ParsedOptionKind.unknown, name }
    }
  }
  return { kind: ParsedOptionKind.known, names, isValueNext: false }
}

const GitCallKind = {
  other: 'other',
  bare: 'bare',
  refused: 'refused',
  subcommand: 'subcommand',
} as const

type GitSubcommand = {
  readonly kind: typeof GitCallKind.subcommand
  readonly globals: readonly string[]
  readonly subcommand: ShellWord
  readonly rest: readonly ShellWord[]
}

type GitCall =
  | { readonly kind: typeof GitCallKind.other }
  | { readonly kind: typeof GitCallKind.bare }
  | { readonly kind: typeof GitCallKind.refused; readonly reason: string }
  | GitSubcommand

function gitCall(options: { readonly words: readonly ShellWord[]; readonly index: number }): GitCall {
  const words = options.words
  const word = words[options.index]
  assertCondition(word !== undefined, 'a command word stands at the index')
  const name = programName(word.text)
  if (name.startsWith(GIT_DASHED_PREFIX)) {
    const subcommand: ShellWord = { text: name.slice(GIT_DASHED_PREFIX.length), isLiteral: true }
    return { kind: GitCallKind.subcommand, globals: [], subcommand, rest: words.slice(options.index + 1) }
  }
  if (name !== GIT_PROGRAM) {
    return { kind: GitCallKind.other }
  }
  const reading = optionReading({ words, start: options.index + 1, grammar: gitGlobalGrammar, owner: GIT_PROGRAM })
  if (reading.kind === OptionReadingKind.refused) {
    return { kind: GitCallKind.refused, reason: reading.reason }
  }
  const expanded = expandedWordVerdict(words.slice(options.index + 1, reading.end))
  if (expanded.kind === PushVerdictKind.refused) {
    return { kind: GitCallKind.refused, reason: expanded.reason }
  }
  const subcommand = words[reading.end]
  if (subcommand === undefined) {
    return { kind: GitCallKind.bare }
  }
  return { kind: GitCallKind.subcommand, globals: reading.names, subcommand, rest: words.slice(reading.end + 1) }
}

function gitVerdict(call: GitSubcommand) {
  for (const name of call.globals) {
    if (configOptions.includes(name)) {
      return refusal(`\`git ${name}\` sets git configuration, which can change what a push does`)
    }
  }
  const expanded = expandedWordVerdict([call.subcommand])
  if (expanded.kind === PushVerdictKind.refused) {
    return expanded
  }
  const subcommand = call.subcommand.text
  if (subcommand === PUSH_WORD) {
    return gitPushVerdict(call.rest)
  }
  if (subcommand === CONFIG_WORD) {
    return refusal('`git config` sets git configuration, which can change what a push does')
  }
  if (gitBuiltins.has(subcommand)) {
    return clearVerdict()
  }
  return refusal(`\`git ${subcommand}\` is not a git builtin, so what it runs cannot be read`)
}

type PushReading = {
  readonly isForced: boolean
  readonly isDeleting: boolean
  readonly isMirror: boolean
  readonly isEveryBranch: boolean
  readonly isPruning: boolean
  readonly refspecs: readonly string[]
}

function gitPushVerdict(words: readonly ShellWord[]) {
  const expanded = expandedWordVerdict(words)
  if (expanded.kind === PushVerdictKind.refused) {
    return expanded
  }
  const reading = optionReading({ words, start: 0, grammar: pushGrammar, owner: 'git push' })
  if (reading.kind === OptionReadingKind.refused) {
    return refusal(reading.reason)
  }
  const names = reading.names
  const refspecWords = reading.operands.slice(1)
  const push: PushReading = {
    isForced: isAnyNamed({ names, candidates: forcingOptions }),
    isDeleting: isAnyNamed({ names, candidates: deletingOptions }),
    isMirror: names.includes(MIRROR_OPTION),
    isEveryBranch: isAnyNamed({ names, candidates: everyBranchOptions }),
    isPruning: names.includes(PRUNE_OPTION),
    refspecs: Array.from(refspecWords, wordText),
  }
  return pushTargetVerdict(push)
}

function isAnyNamed(options: { readonly names: readonly string[]; readonly candidates: readonly string[] }) {
  for (const name of options.names) {
    if (options.candidates.includes(name)) {
      return true
    }
  }
  return false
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
    return refusal('its push names no refspec, so configuration chooses what it sends')
  }
  for (const refspec of push.refspecs) {
    const verdict = refspecVerdict({ refspec, push })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

function refspecVerdict(options: { readonly refspec: string; readonly push: PushReading }) {
  const text = options.refspec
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

function branchName(destination: string) {
  for (const prefix of branchPrefixes) {
    if (destination.startsWith(prefix)) {
      return destination.slice(prefix.length)
    }
  }
  return destination
}
