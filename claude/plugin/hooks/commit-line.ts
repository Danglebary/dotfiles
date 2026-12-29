import { assertCondition } from './assert'
import { COMMIT_LINE_REPLACEMENT } from './replacement'

const COMMIT_LINE_ANCHOR = 'Commit or push only when the user asks.'
const COMMIT_LINE_MARK = 'only when the user asks'

export const CommitLineKind = {
  rewritten: 'rewritten',
  absent: 'absent',
  unrecognized: 'unrecognized',
} as const
export type CommitLineKind = (typeof CommitLineKind)[keyof typeof CommitLineKind]

type CommitLinePayloads = {
  [CommitLineKind.rewritten]: { readonly description: string }
  [CommitLineKind.absent]: Record<never, never>
  [CommitLineKind.unrecognized]: { readonly reason: string }
}

type CommitLineMember<K extends CommitLineKind> = { readonly kind: K } & CommitLinePayloads[K]

export type CommitLineOutcome = { [K in CommitLineKind]: CommitLineMember<K> }[CommitLineKind]

export function commitLineRewrite(description: string) {
  assertCondition(!COMMIT_LINE_REPLACEMENT.includes(COMMIT_LINE_ANCHOR), 'the replacement carries no anchor')
  assertCondition(!COMMIT_LINE_REPLACEMENT.includes(COMMIT_LINE_MARK), 'the replacement carries no mark')
  const pieces = description.split(COMMIT_LINE_ANCHOR)
  const anchorCount = pieces.length - 1
  if (anchorCount === 0) {
    return unanchoredOutcome(description)
  }
  if (anchorCount > 1) {
    const repeated: CommitLineOutcome = {
      kind: CommitLineKind.unrecognized,
      reason: `its anchor sentence stands ${anchorCount} times in the description`,
    }
    return repeated
  }
  const rewrittenDescription = pieces.join(COMMIT_LINE_REPLACEMENT)
  const lengthExpected = description.length - COMMIT_LINE_ANCHOR.length + COMMIT_LINE_REPLACEMENT.length
  assertCondition(rewrittenDescription.length === lengthExpected, 'the rewrite changes the anchor sentence alone')
  assertCondition(!rewrittenDescription.includes(COMMIT_LINE_ANCHOR), 'the rewrite leaves no anchor behind')
  const rewritten: CommitLineOutcome = { kind: CommitLineKind.rewritten, description: rewrittenDescription }
  return rewritten
}

function unanchoredOutcome(description: string) {
  assertCondition(!description.includes(COMMIT_LINE_ANCHOR), 'an unanchored description carries no anchor')
  if (description.includes(COMMIT_LINE_MARK)) {
    const reworded: CommitLineOutcome = {
      kind: CommitLineKind.unrecognized,
      reason: `it says ${COMMIT_LINE_MARK} but carries no commit-or-push sentence this mod recognizes`,
    }
    return reworded
  }
  const absent: CommitLineOutcome = { kind: CommitLineKind.absent }
  return absent
}
