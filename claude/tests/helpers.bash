write() {
  mkdir -p "$(dirname "$layers/$1")"
  printf '%s\n' "$2" > "$layers/$1"
}

assert_refused() {
  local fragment
  if [ "$#" -eq 0 ]; then
    printf 'assert_refused was given no fragment to find\n'
    return 1
  fi
  if [ "$status" -eq 0 ]; then
    printf 'the run exited 0 where a refusal was expected\n'
    return 1
  fi
  for fragment in "$@"; do
    if [[ "$output" != *"$fragment"* ]]; then
      printf 'the output lacks %s\n' "$fragment"
      return 1
    fi
  done
}
