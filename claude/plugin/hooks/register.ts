import type { Register } from 'claude-code'

import { unreachable } from './assert'
import { CommitLineKind, commitLineRewrite } from './commit-line'
import { SteerKind, steerRewrite } from './steer'

const STEER_TOAST_OPENING = 'dotfiles: the auto-mode reminder reached the model unchanged, because'
const COMMIT_LINE_TOAST_OPENING = "dotfiles: the Bash tool's commit-or-push line reached the model unchanged, because"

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
}
