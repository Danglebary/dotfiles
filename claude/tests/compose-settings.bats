#!/usr/bin/env bats

load helpers

COMPOSE_SETTINGS="$BATS_TEST_DIRNAME/../bin/compose-settings"

setup() {
  layers="$BATS_TEST_TMPDIR/layers"
  out="$BATS_TEST_TMPDIR/out"
  mkdir -p "$layers" "$out"
}

@test "settings merge objects recursively, combine lists base-first, and override scalars" {
  write base/settings.json '{"model": "a", "env": {"A": "1"}, "permissions": {"ask": ["x", "y"]}}'
  write work/settings.json '{"model": "b", "env": {"B": "2"}, "permissions": {"ask": ["y", "z"]}}'

  run "$COMPOSE_SETTINGS" "$out" "$layers/base" "$layers/work"

  [ "$status" -eq 0 ]
  [ "$(jq --compact-output --sort-keys . "$out/settings.json")" = '{"env":{"A":"1","B":"2"},"model":"b","permissions":{"ask":["x","y","z"]}}' ]
}

@test "a layer without settings contributes nothing to them" {
  write base/settings.json '{"model": "a"}'
  mkdir -p "$layers/work"

  run "$COMPOSE_SETTINGS" "$out" "$layers/base" "$layers/work"

  [ "$status" -eq 0 ]
  [ "$(jq --compact-output . "$out/settings.json")" = '{"model":"a"}' ]
}

@test "settings.json is the only file written, whatever else a layer holds" {
  write base/settings.json '{"model": "a"}'
  write base/guide/git.md '# Git'
  write base/rules/typescript/types.md 'Never enum.'

  run "$COMPOSE_SETTINGS" "$out" "$layers/base"

  [ "$status" -eq 0 ]
  [ "$(ls -A "$out")" = 'settings.json' ]
}

@test "a run that changes no content leaves settings.json in place" {
  write base/settings.json '{"model": "a"}'
  "$COMPOSE_SETTINGS" "$out" "$layers/base"
  touch -t 200001010000 "$out/settings.json"
  touch -t 200101010000 "$BATS_TEST_TMPDIR/marker"

  run "$COMPOSE_SETTINGS" "$out" "$layers/base"

  [ "$status" -eq 0 ]
  [ "$out/settings.json" -ot "$BATS_TEST_TMPDIR/marker" ]
}

@test "a setting changed since the last run is restored to the layers' value" {
  write base/settings.json '{"model": "a"}'
  "$COMPOSE_SETTINGS" "$out" "$layers/base"
  printf '{"model": "changed in a session"}\n' > "$out/settings.json"

  run "$COMPOSE_SETTINGS" "$out" "$layers/base"

  [ "$status" -eq 0 ]
  [ "$(jq --raw-output .model "$out/settings.json")" = 'a' ]
}

@test "a fragment that is no JSON object is refused, leaving the settings as they were" {
  write base/settings.json '{"model": "a"}'
  "$COMPOSE_SETTINGS" "$out" "$layers/base"
  write work/settings.json '["not", "an", "object"]'

  run "$COMPOSE_SETTINGS" "$out" "$layers/base" "$layers/work"

  assert_refused "work/settings.json" "JSON object"
  [ "$(jq --raw-output .model "$out/settings.json")" = 'a' ]
  [ "$(ls -A "$out")" = 'settings.json' ]
}

@test "a layer directory that does not exist is refused" {
  run "$COMPOSE_SETTINGS" "$out" "$layers/missing"

  assert_refused "missing"
}

@test "running without a layer prints usage" {
  run "$COMPOSE_SETTINGS" "$out"

  [ "$status" -eq 2 ]
  [[ "$output" == *"usage"* ]]
}
