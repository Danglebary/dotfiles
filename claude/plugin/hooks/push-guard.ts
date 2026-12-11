import { assertCondition, unreachable } from './assert'
import type { ShellWord } from './shell-words'
import { ShellReadingKind, shellReading } from './shell-words'

const BRANCH_QUERY_COUNT_MAX = 8
const PUSH_MENTION_PATTERN = /\bpush\b/
const ASSIGNMENT_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/
const BRANCH_REFERENCE_PREFIX = 'refs/heads/'
const PATTERN_CHARACTER = '*'
const FORCE_PREFIX = '+'
const REFSPEC_SEPARATOR = ':'
const SHORT_FORCE_FLAG = 'f'
const SHORT_DELETE_FLAG = 'd'
const SHORT_VALUE_FLAG = 'o'

const protectedBranches: readonly string[] = ['main', 'master']
const currentBranchNames: readonly string[] = ['HEAD', '@']
const directoryCommands: readonly string[] = ['cd', 'pushd', 'popd']
const prefixWords: readonly string[] = ['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', 'time', 'command', 'exec', 'nohup']
const gitOptionsWithValue: readonly string[] = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']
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
const branchQueryArguments: readonly string[] = ['symbolic-ref', '--quiet', '--short', 'HEAD']

export type BranchQuery = {
  readonly argv: readonly string[]
  readonly environment: Readonly<Record<string, string>>
}

export const PushVerdictKind = {
  clear: 'clear',
  refused: 'refused',
  branchNeeded: 'branchNeeded',
} as const
export type PushVerdictKind = (typeof PushVerdictKind)[keyof typeof PushVerdictKind]

type PushVerdictPayloads = {
  [PushVerdictKind.clear]: Record<never, never>
  [PushVerdictKind.refused]: { readonly reason: string }
  [PushVerdictKind.branchNeeded]: { readonly queries: readonly BranchQuery[] }
}

type PushVerdictMember<K extends PushVerdictKind> = { readonly kind: K } & PushVerdictPayloads[K]

export type PushVerdict = { [K in PushVerdictKind]: PushVerdictMember<K> }[PushVerdictKind]

export const BranchVerdictKind = {
  clear: 'clear',
  refused: 'refused',
} as const
export type BranchVerdictKind = (typeof BranchVerdictKind)[keyof typeof BranchVerdictKind]

type BranchVerdictPayloads = {
  [BranchVerdictKind.clear]: Record<never, never>
  [BranchVerdictKind.refused]: { readonly reason: string }
}

type BranchVerdictMember<K extends BranchVerdictKind> = { readonly kind: K } & BranchVerdictPayloads[K]

export type BranchVerdict = { [K in BranchVerdictKind]: BranchVerdictMember<K> }[BranchVerdictKind]

/** Says whether a Bash command holds the word push. */
export function isPushMentioned(command: string) {
  return PUSH_MENTION_PATTERN.test(command)
}

/**
 * Judges whether a Bash command holds a `git push` that would force-update or delete `main` or `master`.
 * A forcing push whose target is the current branch returns the process arguments and environment that
 * read that branch in the push's own repository.
 */
export function pushVerdict(command: string) {
  const reading = shellReading(command)
  if (reading.kind === ShellReadingKind.unreadable) {
    if (isPushMentioned(command)) {
      return refusal(`it mentions push, and ${reading.reason}`)
    }
    const clear: PushVerdict = { kind: PushVerdictKind.clear }
    return clear
  }
  const queries: BranchQuery[] = []
  let isDirectoryMoved = false
  for (const words of reading.segments) {
    assertCondition(words.length > 0, 'a segment holds a word')
    const invocation = segmentInvocation(words)
    switch (invocation.kind) {
      case InvocationKind.directoryChange:
        isDirectoryMoved = true
        break
      case InvocationKind.other:
        if (isHiddenForcingPush(words)) {
          return refusal('a forcing `git push` stands behind a command this guard does not read')
        }
        break
      case InvocationKind.git: {
        const verdict = gitVerdict({ invocation, isDirectoryMoved })
        if (verdict.kind === PushVerdictKind.refused) {
          return verdict
        }
        if (verdict.kind === PushVerdictKind.branchNeeded) {
          for (const query of verdict.queries) {
            queries.push(query)
          }
        }
        break
      }
      default:
        invocation satisfies never
        return unreachable(invocation)
    }
  }
  if (queries.length > BRANCH_QUERY_COUNT_MAX) {
    return refusal(`it holds more than ${BRANCH_QUERY_COUNT_MAX} forcing pushes with no refspec`)
  }
  if (queries.length > 0) {
    const branchNeeded: PushVerdict = { kind: PushVerdictKind.branchNeeded, queries }
    return branchNeeded
  }
  const clear: PushVerdict = { kind: PushVerdictKind.clear }
  return clear
}

/** Judges the current branch a `BranchQuery` read, from the exit code and standard output of its process. */
export function branchVerdict(reading: { readonly exitCode: number; readonly stdout: string }) {
  assertCondition(Number.isSafeInteger(reading.exitCode), 'an exit code is an integer')
  const opening = 'it force-pushes with no refspec, which targets the current branch, and the current branch'
  const branch = reading.stdout.trim()
  if (reading.exitCode !== 0) {
    const unread: BranchVerdict = { kind: BranchVerdictKind.refused, reason: `${opening} could not be read` }
    return unread
  }
  if (branch === '') {
    const empty: BranchVerdict = { kind: BranchVerdictKind.refused, reason: `${opening} could not be read` }
    return empty
  }
  if (protectedBranches.includes(branch)) {
    const protectedBranch: BranchVerdict = { kind: BranchVerdictKind.refused, reason: `${opening} is \`${branch}\`` }
    return protectedBranch
  }
  const clear: BranchVerdict = { kind: BranchVerdictKind.clear }
  return clear
}

function refusal(reason: string) {
  assertCondition(reason.length > 0, 'a refusal states its reason')
  const refused: PushVerdict = { kind: PushVerdictKind.refused, reason }
  return refused
}

const InvocationKind = {
  git: 'git',
  directoryChange: 'directoryChange',
  other: 'other',
} as const
type InvocationKind = (typeof InvocationKind)[keyof typeof InvocationKind]

type InvocationPayloads = {
  [InvocationKind.git]: {
    readonly environment: Readonly<Record<string, string>>
    readonly isEnvironmentLiteral: boolean
    readonly words: readonly ShellWord[]
  }
  [InvocationKind.directoryChange]: Record<never, never>
  [InvocationKind.other]: Record<never, never>
}

type InvocationMember<K extends InvocationKind> = { readonly kind: K } & InvocationPayloads[K]
type Invocation = { [K in InvocationKind]: InvocationMember<K> }[InvocationKind]
type GitInvocation = InvocationMember<typeof InvocationKind.git>

function segmentInvocation(words: readonly ShellWord[]) {
  const environment: Record<string, string> = {}
  let isEnvironmentLiteral = true
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    const assignment = ASSIGNMENT_PATTERN.exec(word.text)
    if (assignment !== null) {
      const name = assignment[1]
      const value = assignment[2]
      assertCondition(name !== undefined, 'an assignment names its variable')
      assertCondition(value !== undefined, 'an assignment carries its value')
      environment[name] = value
      if (!word.isLiteral) {
        isEnvironmentLiteral = false
      }
      index += 1
      continue
    }
    if (prefixWords.includes(word.text)) {
      index += 1
      continue
    }
    if (word.text === 'env') {
      index += 1
      continue
    }
    break
  }
  const commandWord = words[index]
  if (commandWord === undefined) {
    const empty: Invocation = { kind: InvocationKind.other }
    return empty
  }
  if (directoryCommands.includes(commandWord.text)) {
    const directoryChange: Invocation = { kind: InvocationKind.directoryChange }
    return directoryChange
  }
  if (isGitProgram(commandWord.text)) {
    const git: Invocation = { kind: InvocationKind.git, environment, isEnvironmentLiteral, words: words.slice(index + 1) }
    return git
  }
  const other: Invocation = { kind: InvocationKind.other }
  return other
}

function isGitProgram(text: string) {
  if (text === 'git') {
    return true
  }
  return text.endsWith('/git')
}

function isHiddenForcingPush(words: readonly ShellWord[]) {
  let gitIndex = -1
  let pushIndex = -1
  for (const [index, word] of words.entries()) {
    if (gitIndex < 0) {
      if (isGitProgram(word.text)) {
        gitIndex = index
      }
      continue
    }
    if (pushIndex < 0) {
      if (word.text === 'push') {
        pushIndex = index
      }
      continue
    }
    if (isForcingSignal(word.text)) {
      return true
    }
  }
  return false
}

function isForcingSignal(text: string) {
  if (text.startsWith(FORCE_PREFIX)) {
    return true
  }
  if (text.startsWith(REFSPEC_SEPARATOR)) {
    return true
  }
  if (text.startsWith('--')) {
    const option = resolvePushOption(longOptionName(text))
    return forcingLongOptions.includes(option)
  }
  if (text.startsWith('-')) {
    return text.includes(SHORT_FORCE_FLAG) || text.includes(SHORT_DELETE_FLAG)
  }
  return false
}

function gitVerdict(options: { readonly invocation: GitInvocation; readonly isDirectoryMoved: boolean }) {
  const words = options.invocation.words
  const gitOptions: string[] = []
  let isContextLiteral = options.invocation.isEnvironmentLiteral
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (!word.text.startsWith('-')) {
      break
    }
    gitOptions.push(word.text)
    if (!word.isLiteral) {
      isContextLiteral = false
    }
    index += 1
    if (gitOptionsWithValue.includes(word.text)) {
      const value = words[index]
      if (value === undefined) {
        const clear: PushVerdict = { kind: PushVerdictKind.clear }
        return clear
      }
      gitOptions.push(value.text)
      if (!value.isLiteral) {
        isContextLiteral = false
      }
      index += 1
    }
  }
  const subcommand = words[index]
  if (subcommand === undefined) {
    const clear: PushVerdict = { kind: PushVerdictKind.clear }
    return clear
  }
  if (subcommand.text !== 'push') {
    const clear: PushVerdict = { kind: PushVerdictKind.clear }
    return clear
  }
  const push = pushReading(words.slice(index + 1))
  const target = pushTargetVerdict(push)
  switch (target.kind) {
    case TargetVerdictKind.clear: {
      const clear: PushVerdict = { kind: PushVerdictKind.clear }
      return clear
    }
    case TargetVerdictKind.refused:
      return refusal(target.reason)
    case TargetVerdictKind.currentBranch:
      break
    default:
      target satisfies never
      return unreachable(target)
  }
  if (options.isDirectoryMoved) {
    return refusal('it changes directory before a forcing push with no refspec, so the branch it targets cannot be read')
  }
  if (!isContextLiteral) {
    return refusal('the shell expands where a forcing push with no refspec runs, so the branch it targets cannot be read')
  }
  const query: BranchQuery = {
    argv: ['git', ...gitOptions, ...branchQueryArguments],
    environment: options.invocation.environment,
  }
  const branchNeeded: PushVerdict = { kind: PushVerdictKind.branchNeeded, queries: [query] }
  return branchNeeded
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
    if (isOptionEnded || !word.text.startsWith('-') || word.text === '-') {
      positionals.push(word)
      continue
    }
    if (word.text === '--') {
      isOptionEnded = true
      continue
    }
    if (word.text.startsWith('--')) {
      const option = resolvePushOption(longOptionName(word.text))
      const isValueAttached = word.text.includes('=')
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
    const flags = word.text.slice(1)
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
  assertCondition(text.startsWith('--'), 'a long option opens with two dashes')
  const [name] = text.slice(2).split('=')
  assertCondition(name !== undefined, 'a split string holds a first piece')
  return name
}

function resolvePushOption(name: string) {
  if (pushLongOptions.includes(name)) {
    return name
  }
  const candidates = pushLongOptions.filter(function isAbbreviatedBy(option) {
    return option.startsWith(name)
  })
  if (name === '') {
    return name
  }
  if (candidates.length === 1) {
    const [candidate] = candidates
    assertCondition(candidate !== undefined, 'a single candidate stands at index zero')
    return candidate
  }
  return name
}

const TargetVerdictKind = {
  clear: 'clear',
  refused: 'refused',
  currentBranch: 'currentBranch',
} as const
type TargetVerdictKind = (typeof TargetVerdictKind)[keyof typeof TargetVerdictKind]

type TargetVerdictPayloads = {
  [TargetVerdictKind.clear]: Record<never, never>
  [TargetVerdictKind.refused]: { readonly reason: string }
  [TargetVerdictKind.currentBranch]: Record<never, never>
}

type TargetVerdict = { [K in TargetVerdictKind]: { readonly kind: K } & TargetVerdictPayloads[K] }[TargetVerdictKind]

function targetRefusal(reason: string) {
  assertCondition(reason.length > 0, 'a refusal states its reason')
  const refused: TargetVerdict = { kind: TargetVerdictKind.refused, reason }
  return refused
}

function targetClear() {
  const clear: TargetVerdict = { kind: TargetVerdictKind.clear }
  return clear
}

function pushTargetVerdict(push: PushReading) {
  if (push.isMirror) {
    return targetRefusal('`--mirror` force-updates and deletes every branch on the remote, main and master included')
  }
  if (push.isEveryBranch) {
    if (push.isForced) {
      return targetRefusal('it forces every branch on the remote, main and master included')
    }
    if (push.isPruning) {
      return targetRefusal('it prunes every branch on the remote, main and master included')
    }
  }
  if (push.refspecs.length === 0) {
    return noRefspecVerdict(push)
  }
  let isCurrentBranchTargeted = false
  for (const refspec of push.refspecs) {
    const verdict = refspecVerdict({ refspec, push })
    switch (verdict.kind) {
      case TargetVerdictKind.refused:
        return verdict
      case TargetVerdictKind.currentBranch:
        isCurrentBranchTargeted = true
        break
      case TargetVerdictKind.clear:
        break
      default:
        verdict satisfies never
        return unreachable(verdict)
    }
  }
  if (isCurrentBranchTargeted) {
    return currentBranchTargeted()
  }
  return targetClear()
}

function noRefspecVerdict(push: PushReading) {
  assertCondition(push.refspecs.length === 0, 'the push names no refspec')
  if (push.isForced) {
    return currentBranchTargeted()
  }
  if (push.isPruning) {
    return targetRefusal('`--prune` with no refspec deletes branches its configuration selects, which the command does not show')
  }
  return targetClear()
}

function currentBranchTargeted() {
  const currentBranch: TargetVerdict = { kind: TargetVerdictKind.currentBranch }
  return currentBranch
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
  if (!isTargetRewritten) {
    return targetClear()
  }
  if (!options.refspec.isLiteral) {
    return targetRefusal(`its refspec \`${text}\` is expanded by the shell, so the branch it reaches cannot be read`)
  }
  if (isPattern) {
    return targetRefusal(`its refspec \`${text}\` is a pattern that reaches main and master`)
  }
  if (!isSeparated) {
    if (currentBranchNames.includes(source)) {
      return currentBranchTargeted()
    }
  }
  const branch = branchName(destination)
  if (!protectedBranches.includes(branch)) {
    return targetClear()
  }
  if (isDeleting) {
    return targetRefusal(`it deletes \`${branch}\` through \`${text}\``)
  }
  return targetRefusal(`it force-updates \`${branch}\` through \`${text}\``)
}

function branchName(destination: string) {
  if (destination.startsWith(BRANCH_REFERENCE_PREFIX)) {
    return destination.slice(BRANCH_REFERENCE_PREFIX.length)
  }
  return destination
}

