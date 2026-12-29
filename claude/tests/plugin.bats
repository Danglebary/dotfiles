#!/usr/bin/env bats

REPLACEMENT="$BATS_TEST_DIRNAME/../plugin/hooks/replacement.ts"
GIT_TOPIC="$BATS_TEST_DIRNAME/../base/guide/git.md"

@test "the replacements defer to the user's instructions, naming no program and no guide topic" {
  run grep --extended-regexp '`|topic' "$REPLACEMENT"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
}

@test "the Git topic holds the repository upkeep bullet" {
  run grep --count --extended-regexp '^- \*\*Repository upkeep is yours, done without asking\.\*\*' "$GIT_TOPIC"

  [ "$status" -eq 0 ]
  [ "$output" = '1' ]
}
