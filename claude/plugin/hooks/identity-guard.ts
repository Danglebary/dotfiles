import { assertCondition } from './assert'

const ADDRESS_COUNT_MAX = 16
const ADDRESS_SEPARATOR = '@'
const ADDRESS_SEPARATOR_ENCODED = '%40'
const connectorServers = ['claude_ai_Gmail', 'claude_ai_Google_Calendar', 'claude_ai_Google_Drive'] as const
const CONTEXT_BLOCK_NAME = 'userEmail'
const DOMAIN_LABEL_SEPARATOR = '.'
const ENCLOSING_PUNCTUATION = '<>()[]{}"\'`.,;:!?'
const GIT_CONFIG_EXIT_CODE_UNSET = 1
const localTools = ['Edit', 'Glob', 'Grep', 'NotebookEdit', 'Read', 'TodoWrite', 'Write'] as const
const MCP_NAME_SEPARATOR = '__'
const MCP_TOOL_PREFIX = 'mcp'
const WHITESPACE_PATTERN = /\s/
const WORD_SEPARATOR_PATTERN = /\s+/

export const AddressSource = {
  context: 'context',
  git: 'git',
} as const
export type AddressSource = (typeof AddressSource)[keyof typeof AddressSource]

export const ContextAddressKind = {
  found: 'found',
  absent: 'absent',
  unrecognized: 'unrecognized',
} as const
export type ContextAddressKind = (typeof ContextAddressKind)[keyof typeof ContextAddressKind]

type ContextAddressPayloads = {
  [ContextAddressKind.found]: { readonly addresses: readonly string[] }
  [ContextAddressKind.absent]: Record<never, never>
  [ContextAddressKind.unrecognized]: Record<never, never>
}

type ContextAddressMember<K extends ContextAddressKind> = { readonly kind: K } & ContextAddressPayloads[K]

export type ContextAddressOutcome = { [K in ContextAddressKind]: ContextAddressMember<K> }[ContextAddressKind]

export const GitAddressKind = {
  found: 'found',
  unset: 'unset',
  unrecognized: 'unrecognized',
} as const
export type GitAddressKind = (typeof GitAddressKind)[keyof typeof GitAddressKind]

type GitAddressPayloads = {
  [GitAddressKind.found]: { readonly addresses: readonly string[] }
  [GitAddressKind.unset]: Record<never, never>
  [GitAddressKind.unrecognized]: { readonly reason: string }
}

type GitAddressMember<K extends GitAddressKind> = { readonly kind: K } & GitAddressPayloads[K]

export type GitAddressOutcome = { [K in GitAddressKind]: GitAddressMember<K> }[GitAddressKind]

export const IdentityVerdictKind = {
  clear: 'clear',
  refused: 'refused',
} as const
export type IdentityVerdictKind = (typeof IdentityVerdictKind)[keyof typeof IdentityVerdictKind]

type IdentityVerdictPayloads = {
  [IdentityVerdictKind.clear]: Record<never, never>
  [IdentityVerdictKind.refused]: { readonly source: AddressSource }
}

type IdentityVerdictMember<K extends IdentityVerdictKind> = { readonly kind: K } & IdentityVerdictPayloads[K]

export type IdentityVerdict = { [K in IdentityVerdictKind]: IdentityVerdictMember<K> }[IdentityVerdictKind]

export const LearnKind = {
  learned: 'learned',
  full: 'full',
} as const
export type LearnKind = (typeof LearnKind)[keyof typeof LearnKind]

type LearnPayloads = {
  [LearnKind.learned]: Record<never, never>
  [LearnKind.full]: { readonly count: number }
}

type LearnMember<K extends LearnKind> = { readonly kind: K } & LearnPayloads[K]

export type LearnOutcome = { [K in LearnKind]: LearnMember<K> }[LearnKind]

export class AddressRegistry {
  readonly #addresses = new Map<string, AddressSource>()

  get addresses(): ReadonlyMap<string, AddressSource> {
    return this.#addresses
  }

  learn(addresses: readonly string[], source: AddressSource) {
    for (const address of addresses) {
      assertCondition(address === address.toLowerCase(), `a learned address is lowercased: ${source}`)
      assertCondition(address.includes(ADDRESS_SEPARATOR), `a learned address holds an address separator: ${source}`)
      if (this.#addresses.has(address)) {
        continue
      }
      if (this.#addresses.size < ADDRESS_COUNT_MAX) {
        this.#addresses.set(address, source)
      } else {
        const full: LearnOutcome = { kind: LearnKind.full, count: this.#addresses.size }
        return full
      }
    }
    assertCondition(this.#addresses.size <= ADDRESS_COUNT_MAX, `at most ${ADDRESS_COUNT_MAX} addresses are held`)
    const learned: LearnOutcome = { kind: LearnKind.learned }
    return learned
  }
}

export function contextAddresses(blocks: readonly Readonly<{ name: string; text: string }>[]) {
  const block = blocks.find(isUserEmailBlock)
  if (block === undefined) {
    const absent: ContextAddressOutcome = { kind: ContextAddressKind.absent }
    return absent
  }
  assertCondition(block.name === CONTEXT_BLOCK_NAME, `the block found is named ${CONTEXT_BLOCK_NAME}`)
  const addresses = addressesIn(block.text)
  if (addresses.length === 0) {
    const unrecognized: ContextAddressOutcome = { kind: ContextAddressKind.unrecognized }
    return unrecognized
  }
  const found: ContextAddressOutcome = { kind: ContextAddressKind.found, addresses }
  return found
}

export function gitAddresses(result: Readonly<{ exitCode: number; stdout: string; isStdoutTruncated: boolean }>) {
  assertCondition(Number.isSafeInteger(result.exitCode), `git's exit code ${result.exitCode} is an integer`)
  if (result.exitCode === GIT_CONFIG_EXIT_CODE_UNSET) {
    const unset: GitAddressOutcome = { kind: GitAddressKind.unset }
    return unset
  }
  if (result.exitCode !== 0) {
    const failed: GitAddressOutcome = {
      kind: GitAddressKind.unrecognized,
      reason: `git exited with ${result.exitCode}`,
    }
    return failed
  }
  if (result.isStdoutTruncated) {
    const truncated: GitAddressOutcome = { kind: GitAddressKind.unrecognized, reason: "git's output was cut short" }
    return truncated
  }
  const addresses = addressesIn(result.stdout)
  if (addresses.length === 0) {
    const unaddressed: GitAddressOutcome = { kind: GitAddressKind.unrecognized, reason: 'git printed no address' }
    return unaddressed
  }
  const found: GitAddressOutcome = { kind: GitAddressKind.found, addresses }
  return found
}

export function isExemptTool(tool: string) {
  if ((localTools as readonly string[]).includes(tool)) {
    return true
  }
  const nameParts = tool.split(MCP_NAME_SEPARATOR)
  assertCondition(nameParts.length > 0, 'splitting a tool name yields at least one part')
  if (nameParts[0] === MCP_TOOL_PREFIX) {
    const server = nameParts[1]
    if (server === undefined) {
      return false
    }
    return (connectorServers as readonly string[]).includes(server)
  }
  return false
}

export function identityVerdict(input: unknown, addresses: ReadonlyMap<string, AddressSource>) {
  assertCondition(addresses.size <= ADDRESS_COUNT_MAX, `at most ${ADDRESS_COUNT_MAX} addresses are judged`)
  const serialized = JSON.stringify(input)
  assertCondition(typeof serialized === 'string', 'a tool call input serializes to text')
  const text = serialized.toLowerCase()
  for (const [address, source] of addresses) {
    assertCondition(address === address.toLowerCase(), `a judged address is lowercased: ${source}`)
    assertCondition(address.includes(ADDRESS_SEPARATOR), `a judged address holds an address separator: ${source}`)
    const encoded = address.replace(ADDRESS_SEPARATOR, ADDRESS_SEPARATOR_ENCODED)
    if (text.includes(address)) {
      const refused: IdentityVerdict = { kind: IdentityVerdictKind.refused, source }
      return refused
    }
    if (text.includes(encoded)) {
      const refusedEncoded: IdentityVerdict = { kind: IdentityVerdictKind.refused, source }
      return refusedEncoded
    }
  }
  const clear: IdentityVerdict = { kind: IdentityVerdictKind.clear }
  return clear
}

function isUserEmailBlock(block: Readonly<{ name: string }>) {
  return block.name === CONTEXT_BLOCK_NAME
}

function addressesIn(text: string) {
  const words = text.split(WORD_SEPARATOR_PATTERN)
  const addresses: string[] = []
  for (const word of words) {
    const trimmed = punctuationTrimmed(word)
    if (isAddress(trimmed)) {
      addresses.push(trimmed.toLowerCase())
    }
  }
  assertCondition(addresses.length <= words.length, 'each address is one word')
  return addresses
}

function punctuationTrimmed(word: string) {
  let startIndex = 0
  let endIndex = word.length
  while (startIndex < endIndex) {
    const leading = word.charAt(startIndex)
    if (ENCLOSING_PUNCTUATION.includes(leading)) {
      startIndex += 1
    } else {
      break
    }
  }
  while (startIndex < endIndex) {
    const trailing = word.charAt(endIndex - 1)
    if (ENCLOSING_PUNCTUATION.includes(trailing)) {
      endIndex -= 1
    } else {
      break
    }
  }
  assertCondition(startIndex <= endIndex, `trimming keeps start ${startIndex} at or before end ${endIndex}`)
  return word.slice(startIndex, endIndex)
}

function isAddress(word: string) {
  assertCondition(!WHITESPACE_PATTERN.test(word), 'a word holds no whitespace')
  const separatorIndex = word.indexOf(ADDRESS_SEPARATOR)
  if (separatorIndex < 1) {
    return false
  }
  if (separatorIndex !== word.lastIndexOf(ADDRESS_SEPARATOR)) {
    return false
  }
  const domain = word.slice(separatorIndex + 1)
  const labelSeparatorIndex = domain.indexOf(DOMAIN_LABEL_SEPARATOR)
  if (labelSeparatorIndex < 1) {
    return false
  }
  if (domain.endsWith(DOMAIN_LABEL_SEPARATOR)) {
    return false
  }
  return true
}
