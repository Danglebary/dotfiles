#!/usr/bin/env bats

load helpers

COMPOSE="$BATS_TEST_DIRNAME/../bin/compose"
REMOVE_JOINED_GUIDE="$BATS_TEST_DIRNAME/../bin/remove-joined-guide"

setup() {
  layers="$BATS_TEST_TMPDIR/layers"
  claude_home="$BATS_TEST_TMPDIR/claude-home"
  mkdir -p "$layers" "$claude_home"
}

join_guide() {
  write base/guide/git.md '# Git'
  write base/rules/typescript/types.md 'Never enum.'
  write base/settings.json '{"model": "a"}'
  write overlay/guide/git.md '- Every merge is a squash.'
  write overlay/rules/rust/types.md 'Newtypes.'
  "$COMPOSE" "$claude_home" "$layers/base" "$layers/overlay"
}

@test "a joined guide is removed, and the settings beside it stay" {
  join_guide

  run "$REMOVE_JOINED_GUIDE" "$claude_home"

  [ "$status" -eq 0 ]
  [ "$(cd "$claude_home" && find . -type f)" = './settings.json' ]
}

@test "rules files the joining script did not write stay" {
  join_guide
  mkdir -p "$claude_home/rules/dotfiles/guide"
  printf '# Git\n' > "$claude_home/rules/dotfiles/guide/git.md"
  printf 'My own.\n' > "$claude_home/rules/own.md"

  run "$REMOVE_JOINED_GUIDE" "$claude_home"

  [ "$status" -eq 0 ]
  [ "$(cat "$claude_home/rules/dotfiles/guide/git.md")" = '# Git' ]
  [ "$(cat "$claude_home/rules/own.md")" = 'My own.' ]
  [ ! -e "$claude_home/rules/base" ]
  [ ! -e "$claude_home/rules/overlay" ]
}

@test "a CLAUDE.md the joining script did not write stays" {
  printf '# My own\n' > "$claude_home/CLAUDE.md"

  run "$REMOVE_JOINED_GUIDE" "$claude_home"

  [ "$status" -eq 0 ]
  [ "$(cat "$claude_home/CLAUDE.md")" = '# My own' ]
}

@test "a removal cut short is finished by the next run" {
  join_guide
  rm "$claude_home/CLAUDE.md"
  rm -r "$claude_home/topics"

  run "$REMOVE_JOINED_GUIDE" "$claude_home"

  [ "$status" -eq 0 ]
  [ "$(cd "$claude_home" && find . -type f)" = './settings.json' ]
}

@test "a home that does not exist yet needs no removal" {
  run "$REMOVE_JOINED_GUIDE" "$BATS_TEST_TMPDIR/missing"

  [ "$status" -eq 0 ]
}

@test "a CLAUDE.md that is a link stays, since the joining script only writes plain files" {
  join_guide
  printf '# My own\n' > "$BATS_TEST_TMPDIR/own.md"
  ln -sf "$BATS_TEST_TMPDIR/own.md" "$claude_home/CLAUDE.md"

  run "$REMOVE_JOINED_GUIDE" "$claude_home"

  [ "$status" -eq 0 ]
  [ "$(cat "$claude_home/CLAUDE.md")" = '# My own' ]
  [ ! -e "$claude_home/topics" ]
  [ ! -e "$claude_home/manifest.json" ]
}

@test "running without a home prints usage" {
  run "$REMOVE_JOINED_GUIDE"

  [ "$status" -eq 2 ]
  [[ "$output" == *"usage"* ]]
}
