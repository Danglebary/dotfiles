import type { Register } from 'claude-code'

import { assertCondition, unreachable } from './assert'
import { CommitLineKind, commitLineRewrite } from './commit-line'
import type { BranchQuery } from './push-guard'
import { BranchVerdictKind, branchVerdict, isPushMentioned, PushVerdictKind, pushVerdict } from './push-guard'
import { SteerKind, steerRewrite } from './steer'

const STEER_TOAST_OPENING = 'dotfiles: the auto-mode reminder reached the model unchanged, because'
const COMMIT_LINE_TOAST_OPENING = "dotfiles: the Bash tool's commit-or-push line reached the model unchanged, because"
const PUSH_REFUSAL_OPENING = 'dotfiles refused this command, because'
const PUSH_FAILURE_OPENING =
  'dotfiles did not run this command, because its guard on force pushes and deletions of main and master failed'
const PUSH_RULE =
  'History pushed to main or master is fixed: correct it with a new commit on top and push that without force. To force-push another branch, name it in the refspec, as in `git push --force-with-lease origin my-branch`.'
const BRANCH_READ_TIMEOUT_MS = 5_000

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

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const command = e.command
    assertCondition(typeof command === 'string', 'a Bash call carries its command as a string')
    const verdict = pushVerdict(command)
    switch (verdict.kind) {
      case PushVerdictKind.clear:
        return await next(e)
      case PushVerdictKind.refused:
        return { deny: pushRefusal(verdict.reason) }
      case PushVerdictKind.branchNeeded:
        break
      default:
        verdict satisfies never
        return unreachable(verdict)
    }
    for (const query of verdict.queries) {
      const reading = await $.process.run(query.argv, branchReadInit(query))
      const branch = branchVerdict(reading)
      if (branch.kind === BranchVerdictKind.refused) {
        return { deny: pushRefusal(branch.reason) }
      }
    }
    return await next(e)
  }).catch(async ($, e, next) => {
    if (next.called) {
      return await next(e)
    }
    const command = e.command
    if (typeof command === 'string') {
      if (!isPushMentioned(command)) {
        return await next(e)
      }
    }
    return { deny: `${PUSH_FAILURE_OPENING} (${next.error.kind}) while judging it. ${PUSH_RULE}` }
  })
}

function pushRefusal(reason: string) {
  assertCondition(reason.length > 0, 'a push refusal states its reason')
  return `${PUSH_REFUSAL_OPENING} ${reason}. ${PUSH_RULE}`
}

function branchReadInit(query: BranchQuery) {
  assertCondition(query.argv.length > 0, 'a branch query names its program')
  return { env: query.environment, timeoutMs: BRANCH_READ_TIMEOUT_MS }
}
