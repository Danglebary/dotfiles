import type { Register } from 'claude-code'

import { assertCondition, unreachable } from './assert'
import { CommitLineKind, commitLineRewrite } from './commit-line'
import { GuardFailureVerdictKind, guardFailureVerdict, PushVerdictKind, pushVerdict } from './push-guard'
import { SteerKind, steerRewrite } from './steer'

const STEER_TOAST_OPENING = 'dotfiles: the auto-mode reminder reached the model unchanged, because'
const COMMIT_LINE_TOAST_OPENING = "dotfiles: the Bash tool's commit-or-push line reached the model unchanged, because"
const PUSH_REFUSAL_OPENING = 'dotfiles refused this command, because'
const PUSH_FAILURE_OPENING =
  'dotfiles did not run this command, because its guard on force pushes and deletions of main and master failed'
const PUSH_RULE =
  'A command that can push runs only where each push in it is a `git push` in literal words that names its branch wherever it forces, deletes, or prunes, run directly or through `timeout`, `nice`, `nohup`, `env`, `command`, or `nix develop --command`, no shell or interpreter in it runs text naming push, and none force-updates or deletes main or master. History pushed to main or master is fixed: correct it with a new commit on top and push that without force.'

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
}

function pushRefusal(reason: string) {
  assertCondition(reason.length > 0, 'a push refusal states its reason')
  return `${PUSH_REFUSAL_OPENING} ${reason}. ${PUSH_RULE}`
}
