#!/usr/bin/env bats

load helpers

COMPOSE_HOME="$BATS_TEST_DIRNAME/../bin/compose-home"

setup() {
  export HOME="$BATS_TEST_TMPDIR/home"
  layers="$HOME/.claude"
  write base/guide/git.md '# Git'
}

@test "without an overlay, the base composes alone" {
  run "$COMPOSE_HOME"

  [ "$status" -eq 0 ]
  [ "$(cat "$HOME/.claude/CLAUDE.md")" = '# Git' ]
}

@test "an overlay at ~/.claude/overlay composes on top of the base" {
  write overlay/guide/git.md '- Every merge is a squash.'

  run "$COMPOSE_HOME"

  [ "$status" -eq 0 ]
  [ "$(cat "$HOME/.claude/CLAUDE.md")" = $'# Git\n\n- Every merge is a squash.' ]
}

@test "a successful run prints nothing, since hook output reaches the session" {
  run "$COMPOSE_HOME"

  [ "$status" -eq 0 ]
  [ -z "$output" ]
}
