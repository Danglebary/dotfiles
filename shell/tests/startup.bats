#!/usr/bin/env bats

HISTORY_LINES_MAX=10000

setup() {
  : "${SHELL_HOME_FILES:?names the home directory the module builds}"
  : "${SHELL_HOME_DIRECTORY:?names the path the module was told the home directory stands at}"
  export HOME="$SHELL_HOME_DIRECTORY"
  [ ! -e "$HOME" ]
  cp --recursive --dereference "$SHELL_HOME_FILES" "$HOME"
  chmod --recursive u+w "$HOME"
  project="$BATS_TEST_TMPDIR/project"
  mkdir "$project"
  cd "$BATS_TEST_TMPDIR"
}

teardown() {
  rm --recursive --force "$SHELL_HOME_DIRECTORY"
}

type_into() {
  local shell="$1"
  shift
  printf '%s\n' "$@" | "$shell" -i 2>&1
}

history_file_of() {
  case "$1" in
    bash) printf '%s\n' "$HOME/.bash_history" ;;
    zsh) printf '%s\n' "$HOME/.zsh_history" ;;
    *) printf 'no history file is known for %s\n' "$1" >&2; return 1 ;;
  esac
}

seed_history() {
  local shell="$1" count="$2"
  seq --format='true %.0f' "$count" > "$(history_file_of "$shell")"
}

assert_lists_files_through_the_aliases() {
  local shell="$1"
  touch "$project/.hidden" "$project/plain"
  local listing
  listing="$(type_into "$shell" "cd $project" l)"
  [[ "$listing" == *.hidden* ]]
  local aliases
  aliases="$(type_into "$shell" 'alias ls' 'alias ll')"
  [[ "$aliases" == *"ls --color=auto"* ]]
  [[ "$aliases" == *"ls -l"* ]]
}

assert_saves_a_repeated_command_once() {
  local shell="$1"
  type_into "$shell" 'true repeated' 'true repeated' 'true repeated'
  [ "$(grep --count --line-regexp 'true repeated' "$(history_file_of "$shell")")" -eq 1 ]
}

assert_saves_a_command_opening_on_a_space() {
  local shell="$1"
  type_into "$shell" ' true spaced'
  grep --quiet 'true spaced' "$(history_file_of "$shell")"
}

assert_keeps_a_full_history_and_drops_the_oldest_past_it() {
  local shell="$1"
  seed_history "$shell" "$HISTORY_LINES_MAX"
  type_into "$shell" 'true newest'
  local history_file
  history_file="$(history_file_of "$shell")"
  [ "$(wc --lines < "$history_file")" -eq "$HISTORY_LINES_MAX" ]
  grep --quiet --line-regexp 'true newest' "$history_file"
  grep --quiet --line-regexp "true $HISTORY_LINES_MAX" "$history_file"
  ! grep --quiet --line-regexp 'true 1' "$history_file"
}

assert_recalls_the_oldest_command_of_a_full_history() {
  local shell="$1"
  seed_history "$shell" "$((HISTORY_LINES_MAX - 1))"
  sed --in-place '1s/.*/true oldest/' "$(history_file_of "$shell")"
  local recalled
  recalled="$(type_into "$shell" 'fc -l 1 1')"
  [[ "$recalled" == *"true oldest"* ]]
}

assert_two_sessions_both_save_their_history() {
  local shell="$1"
  type_into "$shell" "printf 'true inner\\n' | $shell -i" 'true outer'
  local history_file
  history_file="$(history_file_of "$shell")"
  grep --quiet --line-regexp 'true inner' "$history_file"
  grep --quiet --line-regexp 'true outer' "$history_file"
}

assert_direnv_loads_an_allowed_project() {
  local shell="$1"
  printf 'nix_direnv_version 3.0.0 && export PROJECT_LOADED=yes\n' > "$project/.envrc"
  direnv allow "$project"
  local output
  output="$(type_into "$shell" "cd $project" 'echo "loaded: $PROJECT_LOADED"')"
  [[ "$output" == *"loaded: yes"* ]]
}

assert_login_loads_session_variables() {
  local shell="$1"
  [ "$("$shell" -l -c 'echo "$SHELL_CHECK_VARIABLE"')" = "set once" ]
}

@test "bash lists files through l, ll, and a colored ls" {
  assert_lists_files_through_the_aliases bash
}

@test "zsh lists files through l, ll, and a colored ls" {
  assert_lists_files_through_the_aliases zsh
}

@test "bash saves a command repeated in a row once" {
  assert_saves_a_repeated_command_once bash
}

@test "zsh saves a command repeated in a row once" {
  assert_saves_a_repeated_command_once zsh
}

@test "bash saves a command opening on a space" {
  assert_saves_a_command_opening_on_a_space bash
}

@test "zsh saves a command opening on a space" {
  assert_saves_a_command_opening_on_a_space zsh
}

@test "bash keeps a full history and drops the oldest line past it" {
  assert_keeps_a_full_history_and_drops_the_oldest_past_it bash
}

@test "zsh keeps a full history and drops the oldest line past it" {
  assert_keeps_a_full_history_and_drops_the_oldest_past_it zsh
}

@test "bash recalls the oldest command of a full history" {
  assert_recalls_the_oldest_command_of_a_full_history bash
}

@test "zsh recalls the oldest command of a full history" {
  assert_recalls_the_oldest_command_of_a_full_history zsh
}

@test "two bash sessions open at once both save their history" {
  assert_two_sessions_both_save_their_history bash
}

@test "a bash session outgrowing its history limit leaves the saved history in place" {
  printf 'true saved\n' > "$HOME/.bash_history"
  type_into bash 'HISTSIZE=2' 'true first' 'true second' 'true third' 'true fourth'
  grep --quiet --line-regexp 'true saved' "$HOME/.bash_history"
}

@test "two zsh sessions open at once both save their history" {
  assert_two_sessions_both_save_their_history zsh
}

@test "bash loads an allowed project's environment with nix-direnv present" {
  assert_direnv_loads_an_allowed_project bash
}

@test "zsh loads an allowed project's environment with nix-direnv present" {
  assert_direnv_loads_an_allowed_project zsh
}

@test "a bash login loads the machine's session variables" {
  assert_login_loads_session_variables bash
}

@test "a zsh login loads the machine's session variables" {
  assert_login_loads_session_variables zsh
}
