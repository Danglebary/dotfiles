import type { EngineInterface, PromptContextBlock, Register, ToolCallInput } from 'claude-code'

import {
  AncestorGuardFailureVerdictKind,
  AncestorOptionKind,
  AncestorVerdictKind,
  ancestorGuardFailureVerdict,
  ancestorOption,
  ancestorVerdict,
} from './ancestor-guard'
import type { AncestorOption } from './ancestor-guard'
import { assertCondition, unreachable } from './assert'
import { CommitLineKind, commitLineRewrite } from './commit-line'
import {
  AddressRegistry,
  AddressSource,
  ContextAddressKind,
  contextAddresses,
  GitAddressKind,
  gitAddresses,
  IdentityVerdictKind,
  identityVerdict,
  isExemptTool,
  LearnKind,
} from './identity-guard'
import { GuardFailureVerdictKind, guardFailureVerdict, PushVerdictKind, pushVerdict } from './push-guard'
import { SteerKind, steerRewrite } from './steer'

const STEER_TOAST_OPENING = 'dotfiles: the auto-mode reminder reached the model unchanged, because'
const COMMIT_LINE_TOAST_OPENING = "dotfiles: the Bash tool's commit-or-push line reached the model unchanged, because"
const COMMAND_REFUSAL_OPENING = 'dotfiles refused this command, because'
const PUSH_FAILURE_OPENING =
  'dotfiles did not run this command, because its guard on pushes failed'
const gitEmailArgv = ['git', 'config', '--get-all', 'user.email'] as const
const GIT_LOOKUP_ATTEMPT_COUNT_MAX = 3
const GIT_TIMEOUT_MS = 5_000
const IDENTITY_TOAST_OPENING = 'dotfiles: the identity guard guards fewer addresses than it should, because'
const IDENTITY_REFUSAL_OPENING = 'dotfiles refused this call, because its input holds'
const IDENTITY_FAILURE_OPENING = 'dotfiles did not run this call, because its identity guard failed while judging it'
const IDENTITY_RULE =
  'Send nothing that identifies the user to an outside service: remove the address, and where a service asks for contact details, such as in a User-Agent, name the project alone.'
const PUSH_RULE =
  'A command that can push runs only where each push in it is a `git push` in literal words that names its branch wherever it forces, deletes, or prunes, run directly or through `timeout`, `nice`, `nohup`, `env`, `command`, `exec`, `nix develop --command`, or `nix shell --command`, no shell or interpreter in it runs text naming push, none force-updates or deletes main or master, and none carries `--no-verify`, which skips the checks git runs before a push. History pushed to main or master is fixed: correct it with a new commit on top and push that without force.'
const ANCESTOR_FAILURE_OPENING =
  'dotfiles did not run this command, because its guard on process lookups matching their own shells failed'
const ANCESTOR_TOAST_OPENING = 'dotfiles: the ancestor guard refuses process lookups without knowing pgrep offers -A, because'
const pgrepHelpArgv = ['pgrep', '--help'] as const
const PGREP_LOOKUP_ATTEMPT_COUNT_MAX = 3
const PGREP_TIMEOUT_MS = 5_000
const ANCESTOR_GUARDED_TOOL_PATTERN = /^(?:Bash|Monitor)$/
const JudgedCommandKind = {
  judged: 'judged',
  unjudged: 'unjudged',
} as const
type JudgedCommandKind = (typeof JudgedCommandKind)[keyof typeof JudgedCommandKind]
type JudgedCommandPayloads = {
  [JudgedCommandKind.judged]: { readonly command: string }
  [JudgedCommandKind.unjudged]: Record<never, never>
}
type JudgedCommandMember<K extends JudgedCommandKind> = { readonly kind: K } & JudgedCommandPayloads[K]
type JudgedCommand = { [K in JudgedCommandKind]: JudgedCommandMember<K> }[JudgedCommandKind]
const ANCESTOR_RULE =
  'Claude Code runs each command through a shell whose arguments hold the whole command, so a `pgrep`, `pkill`, or `pidwait` without `-A` (`--ignore-ancestors`) matches that shell and the processes above it: a wait on it never ends, and a kill ends the command itself. Add `-A` to each. To wait on a background task you started, wait for its completion notice or stop it with TaskStop; to wait on a process whose PID you hold, run `timeout <seconds> tail --pid=<PID> -f /dev/null`.'

export const register: Register = on => {
  on('prompt.attachment', { type: 'auto_mode' }, async ($, e, next) => {
    const outcome = steerRewrite(e.text)
    switch (outcome.kind) {
      case SteerKind.rewritten:
        return await next({ ...e, text: outcome.text })
      case SteerKind.absent:
        return await next(e)
      case SteerKind.unrecognized:
        $.ui.toast(`${STEER_TOAST_OPENING} ${outcome.reason}.`)
        return await next(e)
      default:
        outcome satisfies never
        return unreachable(outcome)
    }
  })

  on('tool.describe', { tool: 'Bash' }, async ($, e, next) => {
    const answer = await next(e)
    const outcome = commitLineRewrite(answer.description)
    switch (outcome.kind) {
      case CommitLineKind.rewritten:
        return { ...answer, description: outcome.description }
      case CommitLineKind.absent:
        return answer
      case CommitLineKind.unrecognized:
        $.ui.toast(`${COMMIT_LINE_TOAST_OPENING} ${outcome.reason}.`)
        return answer
      default:
        outcome satisfies never
        return unreachable(outcome)
    }
  })

  on('tool.call', { tool: 'Bash' }, async (_$, e, next) => {
    const command = e.command
    assertCondition(typeof command === 'string', 'a Bash call carries its command as a string')
    const verdict = pushVerdict(command)
    switch (verdict.kind) {
      case PushVerdictKind.clear:
        return await next(e)
      case PushVerdictKind.refused:
        return { deny: pushRefusal(verdict.reason) }
      default:
        verdict satisfies never
        return unreachable(verdict)
    }
  }).catch(async (_$, e, next) => {
    if (next.called) {
      return await next(e)
    }
    const failure = guardFailureVerdict(e.command)
    switch (failure.kind) {
      case GuardFailureVerdictKind.run:
        return await next(e)
      case GuardFailureVerdictKind.refused:
        return { deny: `${PUSH_FAILURE_OPENING} (${next.error.kind}) while judging it. ${PUSH_RULE}` }
      default:
        failure.kind satisfies never
        return unreachable(failure.kind)
    }
  })

  let ancestorLookup: Promise<AncestorOption> | undefined
  let ancestorLookupAttemptCount = 0

  on('tool.call', { tool: ANCESTOR_GUARDED_TOOL_PATTERN }, async ($, e, next) => {
    const judged = judgedCommand(e)
    if (judged.kind === JudgedCommandKind.unjudged) {
      return await next(e)
    }
    const verdict = ancestorVerdict(judged.command)
    if (verdict.kind === AncestorVerdictKind.clear) {
      return await next(e)
    }
    if (ancestorLookup === undefined) {
      ancestorLookupAttemptCount += 1
      ancestorLookup = ancestorOptionLookedUp($)
    }
    const option = await ancestorLookup
    assertCondition(ancestorLookupAttemptCount > 0, 'an answered pgrep lookup was attempted')
    assertCondition(
      ancestorLookupAttemptCount <= PGREP_LOOKUP_ATTEMPT_COUNT_MAX,
      'pgrep is looked up a bounded number of times',
    )
    switch (option.kind) {
      case AncestorOptionKind.offered:
        return { deny: ancestorRefusal(verdict.reason) }
      case AncestorOptionKind.absent:
        return await next(e)
      case AncestorOptionKind.unknown:
        if (ancestorLookupAttemptCount < PGREP_LOOKUP_ATTEMPT_COUNT_MAX) {
          ancestorLookup = undefined
        }
        return { deny: ancestorRefusal(verdict.reason) }
      default:
        option.kind satisfies never
        return unreachable(option.kind)
    }
  }).catch(async (_$, e, next) => {
    if (next.called) {
      return await next(e)
    }
    const judged = judgedCommand(e)
    if (judged.kind === JudgedCommandKind.unjudged) {
      return await next(e)
    }
    const failure = ancestorGuardFailureVerdict(judged.command)
    switch (failure.kind) {
      case AncestorGuardFailureVerdictKind.run:
        return await next(e)
      case AncestorGuardFailureVerdictKind.refused:
        return { deny: ancestorFailureRefusal(next.error.kind) }
      default:
        failure.kind satisfies never
        return unreachable(failure.kind)
    }
  })

  const addressRegistry = new AddressRegistry()
  let gitLookup: Promise<boolean> | undefined
  let gitLookupAttemptCount = 0

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    $.ui.invalidate('prompt.context')
    return started
  })

  on('prompt.context', async ($, e, next) => {
    const answer = await next(e)
    contextAddressesLearned($, addressRegistry, answer.blocks)
    return answer
  })

  on('tool.call', async ($, e, next) => {
    if (isExemptTool(e.tool)) {
      return await next(e)
    }
    if (gitLookup === undefined) {
      gitLookupAttemptCount += 1
      gitLookup = gitLookupAnswered($, addressRegistry)
    }
    const isGitAnswered = await gitLookup
    if (isGitAnswered) {
      assertCondition(gitLookupAttemptCount > 0, 'an answered git lookup was attempted')
    } else {
      if (gitLookupAttemptCount < GIT_LOOKUP_ATTEMPT_COUNT_MAX) {
        gitLookup = undefined
      }
    }
    assertCondition(gitLookupAttemptCount <= GIT_LOOKUP_ATTEMPT_COUNT_MAX, 'git is looked up a bounded number of times')
    const verdict = identityVerdict(e, addressRegistry.addresses)
    switch (verdict.kind) {
      case IdentityVerdictKind.clear:
        return await next(e)
      case IdentityVerdictKind.refused:
        return { deny: identityRefusal(verdict.source) }
      default:
        verdict satisfies never
        return unreachable(verdict)
    }
  }).catch(async (_$, e, next) => {
    if (next.called) {
      return await next(e)
    }
    if (isExemptTool(e.tool)) {
      return await next(e)
    }
    let verdict
    try {
      verdict = identityVerdict(e, addressRegistry.addresses)
    } catch (error) {
      return { deny: `${IDENTITY_FAILURE_OPENING} (${String(error)}). ${IDENTITY_RULE}` }
    }
    switch (verdict.kind) {
      case IdentityVerdictKind.clear:
        return await next(e)
      case IdentityVerdictKind.refused:
        return { deny: identityRefusal(verdict.source) }
      default:
        verdict satisfies never
        return unreachable(verdict)
    }
  })
}

function contextAddressesLearned(
  $: EngineInterface,
  registry: AddressRegistry,
  blocks: readonly Readonly<PromptContextBlock>[],
) {
  const outcome = contextAddresses(blocks)
  switch (outcome.kind) {
    case ContextAddressKind.found:
      addressesLearned($, registry, outcome.addresses, AddressSource.context)
      return
    case ContextAddressKind.absent:
      return
    case ContextAddressKind.unrecognized:
      $.ui.toast(`${IDENTITY_TOAST_OPENING} Claude Code's userEmail context block holds no address it recognizes.`)
      return
    default:
      outcome satisfies never
      return unreachable(outcome)
  }
}

async function gitLookupAnswered($: EngineInterface, registry: AddressRegistry) {
  let result
  try {
    result = await $.process.run(gitEmailArgv, { timeoutMs: GIT_TIMEOUT_MS })
  } catch (error) {
    $.ui.toast(`${IDENTITY_TOAST_OPENING} git did not run: ${String(error)}.`)
    return false
  }
  const outcome = gitAddresses(result)
  switch (outcome.kind) {
    case GitAddressKind.found:
      addressesLearned($, registry, outcome.addresses, AddressSource.git)
      return true
    case GitAddressKind.unset:
      return true
    case GitAddressKind.unrecognized:
      $.ui.toast(`${IDENTITY_TOAST_OPENING} ${outcome.reason}.`)
      return false
    default:
      outcome satisfies never
      return unreachable(outcome)
  }
}

function addressesLearned(
  $: EngineInterface,
  registry: AddressRegistry,
  addresses: readonly string[],
  source: AddressSource,
) {
  assertCondition(addresses.length > 0, `addresses learned from ${source} are at least one`)
  const outcome = registry.learn(addresses, source)
  switch (outcome.kind) {
    case LearnKind.learned:
      return
    case LearnKind.full:
      $.ui.toast(`${IDENTITY_TOAST_OPENING} it already guards ${outcome.count} addresses.`)
      return
    default:
      outcome satisfies never
      return unreachable(outcome)
  }
}

function identityRefusal(source: AddressSource) {
  switch (source) {
    case AddressSource.context:
      return `${IDENTITY_REFUSAL_OPENING} the email address Claude Code gives as the user's. ${IDENTITY_RULE}`
    case AddressSource.git:
      return `${IDENTITY_REFUSAL_OPENING} the address git's user.email holds. ${IDENTITY_RULE}`
    default:
      source satisfies never
      return unreachable(source)
  }
}

function pushRefusal(reason: string) {
  assertCondition(reason.length > 0, 'a push refusal states its reason')
  return `${COMMAND_REFUSAL_OPENING} ${reason}. ${PUSH_RULE}`
}

function ancestorRefusal(reason: string) {
  assertCondition(reason.length > 0, 'an ancestor refusal states its reason')
  return `${COMMAND_REFUSAL_OPENING} ${reason}. ${ANCESTOR_RULE}`
}

function ancestorFailureRefusal(errorKind: string) {
  return `${ANCESTOR_FAILURE_OPENING} (${errorKind}) while judging it. ${ANCESTOR_RULE}`
}

function judgedCommand(e: Readonly<ToolCallInput>) {
  if (e.tool === 'Bash') {
    assertCondition(typeof e.command === 'string', 'a Bash call carries its command as a string')
    const bash: JudgedCommand = { kind: JudgedCommandKind.judged, command: e.command }
    return bash
  }
  if (e.tool === 'Monitor') {
    if (e.command !== undefined) {
      assertCondition(typeof e.command === 'string', 'a Monitor call carries its command as a string')
      const monitor: JudgedCommand = { kind: JudgedCommandKind.judged, command: e.command }
      return monitor
    }
  }
  const unjudged: JudgedCommand = { kind: JudgedCommandKind.unjudged }
  return unjudged
}

async function ancestorOptionLookedUp($: EngineInterface) {
  let help
  try {
    help = await $.process.run(pgrepHelpArgv, { timeoutMs: PGREP_TIMEOUT_MS })
  } catch (error) {
    $.ui.toast(`${ANCESTOR_TOAST_OPENING} pgrep did not run: ${String(error)}.`)
    const unknown: AncestorOption = { kind: AncestorOptionKind.unknown }
    return unknown
  }
  return ancestorOption(help)
}
