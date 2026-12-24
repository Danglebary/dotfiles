#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

STARTUP_FILES=(.bashrc .zshrc)

setup() {
  local home_files
  for home_files in "$UNSET_HOME_FILES" "$PLATFORM_HOME_FILES" "$SWITCHED_HOME_FILES" "$OWN_SETTINGS_HOME_FILES" "$DIRENV_OFF_HOME_FILES"; do
    [ -d "$home_files" ]
  done
}

startup_files_in() {
  local home_files="$1" name
  for name in "${STARTUP_FILES[@]}"; do
    if [ -e "$home_files/$name" ]; then
      printf '%s\n' "$name"
    fi
  done
}

@test "a machine that leaves the shell setup unset is given no startup file" {
  [ -z "$(startup_files_in "$UNSET_HOME_FILES")" ]
}

@test "a machine that turns the shell setup on is given its platform's shell alone" {
  [ "$(startup_files_in "$PLATFORM_HOME_FILES")" = ".${PLATFORM_SHELL}rc" ]
}

@test "a machine that switches the platform's shell for the other is given the other alone" {
  [ "$(startup_files_in "$SWITCHED_HOME_FILES")" = ".${SWITCHED_SHELL}rc" ]
}

@test "a machine's own bash settings win over the shell setup's" {
  local output
  output="$(printf 'echo "size: $HISTSIZE; control: $HISTCONTROL"\nalias ls\nshopt histappend || true\n' | bash --noprofile --rcfile "$OWN_SETTINGS_HOME_FILES/.bashrc" -i 2>&1)"
  [[ "$output" == *"size: 50000; control: erasedups"$'\n'* ]]
  [[ "$output" == *"ls --color=never"* ]]
  [[ "$output" =~ histappend[[:space:]]+off ]]
}

@test "a machine's own zsh settings win over the shell setup's" {
  local output
  output="$(printf 'echo "size: $HISTSIZE"\nalias ls\n' | HOME="$BATS_TEST_TMPDIR" ZDOTDIR="$OWN_SETTINGS_HOME_FILES" zsh -i 2>&1)"
  [[ "$output" == *"size: 50000"* ]]
  [[ "$output" == *"ls --color=never"* ]]
}

@test "a machine that turns off direnv's hooks and nix-direnv is given neither" {
  run ! grep --quiet 'direnv hook' "$OWN_SETTINGS_HOME_FILES/.bashrc" "$OWN_SETTINGS_HOME_FILES/.zshrc"
  [ ! -e "$OWN_SETTINGS_HOME_FILES/.config/direnv/lib/hm-nix-direnv.sh" ]
}

@test "a machine that turns direnv off keeps the rest of the shell setup" {
  [ -e "$DIRENV_OFF_HOME_FILES/.${PLATFORM_SHELL}rc" ]
  run ! grep --quiet 'direnv hook' "$DIRENV_OFF_HOME_FILES/.${PLATFORM_SHELL}rc"
}
