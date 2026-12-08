// Each word set in backticks below names an instrument, and every one of them
// must stand, in backticks, in the guide's Working from Bash topic.

/** What the model reads where Claude Code's auto-mode reminder steers it toward Bash. */
export const STEER_REPLACEMENT =
  'Bash is open for running commands, and the Working from Bash topic in your instructions names the instrument for each job: read code through `excerpt` or the Read tool, change an existing file through `splice` or the Edit tool, and run a one-off computation in `jq`, `rg`, or `awk`.'

export const COMMIT_LINE_REPLACEMENT =
  'Repository upkeep, committing and pushing included, follows the Git topic in your instructions.'
