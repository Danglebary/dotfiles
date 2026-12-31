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

@test "a base holding settings alone composes the settings and leaves the guide's files alone" {
  rm -r "$HOME/.claude/base/guide"
  write base/settings.json '{"model": "a"}'
  write overlay/settings.json '{"model": "b"}'
  write rules/dotfiles/guide/git.md '# Git'
  write CLAUDE.md '# My own'

  run "$COMPOSE_HOME"

  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ "$(jq --raw-output .model "$HOME/.claude/settings.json")" = 'b' ]
  [ "$(cat "$HOME/.claude/rules/dotfiles/guide/git.md")" = '# Git' ]
  [ "$(cat "$HOME/.claude/CLAUDE.md")" = '# My own' ]
  [ ! -e "$HOME/.claude/manifest.json" ]
}
