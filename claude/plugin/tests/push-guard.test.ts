import { expect, test } from 'claude-code/testing'

import type { GuardFailureVerdict, PushVerdict } from '../hooks/push-guard'
import { GuardFailureVerdictKind, guardFailureVerdict, PushVerdictKind, pushVerdict } from '../hooks/push-guard'

const CLEAR: PushVerdict = { kind: PushVerdictKind.clear }
const MIRROR_REASON = '`--mirror` force-updates and deletes every branch on the remote, main and master included'
const SKIPPED_CHECKS_REASON =
  '`--no-verify` skips the checks git runs before a push: push without it, and fix what a check refuses'
const NO_REFSPEC_REASON = 'it forces, deletes, or prunes with no refspec, so configuration chooses the branches it rewrites'
const MAIN_REASON = 'it force-updates `main` through `main`'
const GIT_ENVIRONMENT_REASON = 'it names a `GIT_` environment variable, which can change what a push does'
const CONFIG_OPTION_REASON = '`git -c` sets git configuration, which can change what a push does'

function refusal(reason: string) {
  const refused: PushVerdict = { kind: PushVerdictKind.refused, reason }
  return refused
}

function expandedReason(word: string) {
  return `its word \`${word}\` is expanded by the shell, so what it runs cannot be read: write out what it stands for`
}

function splittablePathReason(word: string) {
  return `its word \`${word}\` is a path the shell can turn into more than one word, so what it runs cannot be read: put a variable in double quotes, or write out the path`
}

function indirectionReason(name: string) {
  return `\`${name}\` runs commands this guard does not read`
}

function fedReason(name: string) {
  return `\`${name}\` is fed text naming push`
}

function evaluatedReason(name: string) {
  return `\`${name}\` evaluates text naming push`
}

const CLEAR_ROWS: readonly { name: string; command: string }[] = [
  { name: 'a command that names no push', command: 'ls -la' },
  { name: 'a force push to another branch', command: 'git push --force origin my-branch' },
  { name: 'a short force flag pushing a renamed branch', command: 'git push -f origin feature:feature' },
  { name: 'an ordinary push of main', command: 'git push origin main' },
  { name: 'an upstream push of another branch', command: 'git push -u origin feature' },
  { name: 'a lease push to another branch', command: 'git push --force-with-lease origin feature' },
  { name: 'a deletion of another branch', command: 'git push --delete origin my-branch' },
  { name: 'a plus refspec on another branch', command: 'git push origin +my-branch' },
  { name: 'a force push to a branch whose name starts with main', command: 'git push --force origin main-feature' },
  { name: 'a forced tag push', command: 'git push --force origin refs/tags/v1:refs/tags/v1' },
  { name: 'commands that push nothing', command: 'git status && git log --oneline | head' },
  { name: 'a pull', command: 'git pull' },
  { name: 'a log searching for push', command: 'git log --grep push' },
  { name: 'a commit message naming push', command: 'git commit -m "push main later"' },
  { name: 'a forcing push quoted as one argument', command: 'echo "git push --force origin main"' },
  { name: 'a forcing push inside a comment', command: 'git status # git push --force origin main' },
  { name: 'an unclosed quote that mentions no push', command: "echo 'unclosed" },
  { name: 'a force push to another branch behind timeout', command: 'timeout 60 git push -f origin my-branch' },
  {
    name: 'a force push to another branch inside nix develop',
    command: 'nix develop --command git push --force-with-lease origin my-branch',
  },
  {
    name: 'a force push to another branch behind env and nice',
    command: 'env LC_ALL=C nice -n 5 git push -f origin my-branch',
  },
  { name: 'a commit message naming push in ANSI-C quotes', command: "git commit -m $'Don\\'t push main'" },
  { name: 'an ordinary push naming no remote', command: 'git push' },
  { name: 'an ordinary push naming a remote alone', command: 'git push origin' },
  { name: 'an upstream push of HEAD', command: 'git push -u origin HEAD' },
  { name: 'a push asking for its checks', command: 'git push --verify origin feature' },
  { name: 'a commit skipping its own checks', command: 'git commit --no-verify -m "push later"' },
  { name: 'a commit message naming the option', command: 'git commit -m "Refuse git push --no-verify"' },
  { name: 'an ordinary push of every branch naming no refspec', command: 'git push --all origin' },
  { name: 'an ordinary push piped into tail', command: 'git push -u origin feature 2>&1 | tail -3' },
  { name: 'an ordinary push piped into sed without e', command: "git push origin feature 2>&1 | sed 's/remote: //'" },
  { name: 'an ordinary push piped into awk without system', command: "git push origin feature 2>&1 | awk '{ print $1 }'" },
  { name: 'an ordinary push piped into grep and tee', command: 'git push origin feature 2>&1 | grep -v remote | tee push.log' },
  {
    name: 'a commit message naming push read from a heredoc',
    command: "git commit -m \"$(cat <<'EOF'\nDon't push\n\ngit push --force origin main\nEOF\n)\"",
  },
  { name: 'a commit message naming push fed to git commit', command: "git commit -F - <<'EOF'\ngit push --force origin main\nEOF" },
  { name: 'a forcing push in a here-string fed to grep', command: "grep -c push <<< 'git push -f origin main'" },
  {
    name: 'a forcing push in a heredoc fed to jq',
    command: "jq -r .command <<'EOF'\n{\"command\": \"git push -f origin main\"}\nEOF",
  },
  { name: 'a sed script naming push without e', command: "sed -i -e 's/push/pull/g' -e '/^#/d' notes.md" },
  { name: 'a sed script whose e is inside its patterns', command: "sed -n '/remote/p;s/here/there/gw out.txt' push.log" },
  { name: 'an assignment from a command substitution beside a push', command: 'head=$(git rev-parse HEAD) && git push origin feature' },
  { name: 'an assignment from the last status beside a push', command: 'git push origin feature; status=$?' },
  { name: 'a test command beside a push', command: '[ -n "$x" ] && git push origin feature' },
  { name: 'a git identity variable on a commit naming push', command: "GIT_AUTHOR_NAME=p git commit -m 'push it'" },
  {
    name: 'a git variable named inside a heredoc',
    command: "cat > x.rs <<'EOF'\nconst GIT_WAIT: u32 = 1;\nEOF\ngit push origin feature",
  },
  { name: 'a git variable named inside a commit message', command: "git commit -m 'GIT_DIR=x is read' && git push origin feature" },
  { name: 'a submodule update beside a push', command: 'git submodule update --init && git push origin feature' },
  { name: 'a submodule foreach naming no push', command: "git submodule foreach 'git fetch' && git push origin feature" },
  { name: 'a rebase running tests beside a push', command: "git rebase -x 'just check' main && git push origin feature" },
  { name: 'a bisect run naming no push', command: 'git bisect run just check && git push origin feature' },
  {
    name: 'a filter-branch naming no push',
    command: "git filter-branch --tree-filter 'rm -f x' HEAD && git push origin feature",
  },
  { name: 'a python script file named for push', command: 'python3 tools/push_report.py' },
  { name: 'a python one-liner naming no push', command: "python3 -c 'print(1)' && git push origin feature" },
  { name: 'a git config read beside a push', command: 'git config --get user.email && git push origin feature' },
  { name: 'a git identity written beside a push', command: 'git config user.email a@b && git push origin feature' },
  { name: 'a diff under -c beside a push', command: 'git -c diff.noprefix=true diff && git push origin feature' },
  { name: 'the git version beside a push', command: 'git --version && git push origin feature' },
  { name: 'the git-push manual page', command: 'man -P cat git-push | head' },
  { name: 'files handed by xargs to rg beside a push', command: 'git diff --name-only | xargs rg -l TODO && git push origin feature' },
  { name: 'a file search beside a push', command: "find crates -name '*.rs' | head && git push origin feature" },
  { name: 'a shell command naming no push beside a push', command: "bash -c 'cargo fmt && cargo test' && git push origin feature" },
  { name: 'a shell script file beside a push', command: 'bash scripts/check.sh && git push origin feature' },
  { name: 'a shell script file named for push', command: 'bash scripts/push-image.sh' },
  { name: 'a python module run with options of its own naming push', command: 'python3 -m pytest -k push' },
  { name: 'a shell script file run with a shell flag', command: 'bash -x deploy.sh' },
  { name: 'shell script files matched by a glob beside a push', command: 'bash scripts/*.sh && git push origin feature' },
  { name: 'a git identity written under --global beside a push', command: 'git config --global user.email a@b && git push origin feature' },
  { name: 'a quoted directory for git -C beside a push', command: 'git -C "$dir" status && git push origin feature' },
  { name: 'a push run in a quoted directory', command: 'git -C "$repo" push origin feature' },
  { name: 'a parameter expansion holding a bar beside a push', command: 'path=${spec%%|*}; git push origin feature' },
  { name: 'an arithmetic expansion beside a push', command: 'head -n $((count + 1)) push.log' },
  { name: 'an array assignment beside a push', command: "notes[0]='push later'; git push origin feature" },
  { name: 'an appending assignment beside a push', command: 'all+=$out; git push origin feature' },
  { name: 'empty braces handed to xargs beside a push', command: 'ls | xargs -I{} rg -l TODO {} && git push origin feature' },
  { name: 'git configuration removed for a scratch push', command: 'GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 git push origin feature' },
  { name: 'a forcing push to another branch run by exec', command: 'exec git push -f origin my-branch' },
  { name: 'an awk program naming push beside a logical or', command: "awk '$2 == \"push\" || $2 == \"pull\" { print }' calls.tsv" },
  { name: 'an awk program naming push beside a regex alternation', command: "awk '/^(push|pull)$/ && seen_push { exit }' calls.tsv" },
  { name: 'an awk program file read beside a push', command: 'awk -f "$S/classify.awk" calls.tsv && git push origin feature' },
  { name: 'a quoted command word the shell expands with no push or git', command: '"$bin" --version' },
  { name: 'a make target named push', command: 'make push' },
  { name: 'a docker image push', command: 'docker push image' },
  { name: 'a pull request body naming a forcing push', command: "gh pr create --title t --body 'run git push --force origin main'" },
  { name: 'a pull request of a branch named git-settings that names push', command: "gh pr create --head git-settings --title 'Check every push'" },
  { name: 'a folder named git-core listed beside a push', command: 'ls libexec/git-core && git push origin feature' },
  {
    name: 'a shell naming no push run in a container beside a push',
    command: "docker exec box sh -c 'cargo test' && git push origin feature",
  },
  {
    name: 'push output piped to a program handed the current directory',
    command: 'git push origin feature 2>&1 | rsync --files-from=- . backup:/srv',
  },
]

const REFUSED_ROWS: readonly { name: string; command: string; reason: string }[] = [
  { name: '--force naming main', command: 'git push --force origin main', reason: MAIN_REASON },
  { name: '-f naming master', command: 'git push -f origin master', reason: 'it force-updates `master` through `master`' },
  { name: 'f inside combined short flags', command: 'git push -uf origin main', reason: MAIN_REASON },
  { name: '--force-with-lease naming main', command: 'git push --force-with-lease origin main', reason: MAIN_REASON },
  {
    name: '--force-with-lease with an expected value',
    command: 'git push --force-with-lease=main:abc123 origin main',
    reason: MAIN_REASON,
  },
  {
    name: 'an abbreviated long option',
    command: 'git push --del origin main',
    reason: '`git push --del` is an option this guard does not read',
  },
  { name: '--mirror', command: 'git push --mirror origin', reason: MIRROR_REASON },
  { name: '--no-verify', command: 'git push --no-verify origin feature', reason: SKIPPED_CHECKS_REASON },
  { name: '--no-verify after the branch', command: 'git push origin feature --no-verify', reason: SKIPPED_CHECKS_REASON },
  { name: '--no-verify behind timeout', command: 'timeout 60 git push --no-verify', reason: SKIPPED_CHECKS_REASON },
  { name: '--no-verify under git-push', command: 'git-push --no-verify origin feature', reason: SKIPPED_CHECKS_REASON },
  { name: '--no-verify in a later command', command: 'git add . && git push --no-verify origin feature', reason: SKIPPED_CHECKS_REASON },
  { name: 'a plus refspec on main', command: 'git push origin +main', reason: 'it force-updates `main` through `+main`' },
  { name: 'a quoted plus refspec', command: 'git push origin "+main"', reason: 'it force-updates `main` through `+main`' },
  {
    name: 'a plus refspec from HEAD to main',
    command: 'git push origin +HEAD:main',
    reason: 'it force-updates `main` through `+HEAD:main`',
  },
  {
    name: 'a full destination reference',
    command: 'git push origin HEAD:refs/heads/main --force',
    reason: 'it force-updates `main` through `HEAD:refs/heads/main`',
  },
  { name: '--delete naming main', command: 'git push --delete origin main', reason: 'it deletes `main` through `main`' },
  { name: '-d naming master', command: 'git push -d origin master', reason: 'it deletes `master` through `master`' },
  { name: 'a colon refspec on main', command: 'git push origin :main', reason: 'it deletes `main` through `:main`' },
  { name: 'a push after git -C', command: 'git -C ../repo push -f origin main', reason: MAIN_REASON },
  { name: 'a push behind a git environment variable', command: 'GIT_TRACE=1 git push -f origin main', reason: GIT_ENVIRONMENT_REASON },
  {
    name: 'a push behind env setting a git environment variable',
    command: 'env GIT_TRACE=1 nice -n 5 git push -f origin my-branch',
    reason: GIT_ENVIRONMENT_REASON,
  },
  { name: 'a push chained with &&', command: 'git fetch && git push -f origin main', reason: MAIN_REASON },
  { name: 'a push chained with ||', command: 'false || git push -f origin main', reason: MAIN_REASON },
  { name: 'a push chained with ;', command: 'true; git push -f origin main', reason: MAIN_REASON },
  { name: 'a push piped into another command', command: 'git push -f origin main | tee push.log', reason: MAIN_REASON },
  { name: 'a push whose output is redirected', command: 'git push --force origin main 2>&1', reason: MAIN_REASON },
  { name: 'a push inside a command substitution', command: 'echo $(git push -f origin main)', reason: MAIN_REASON },
  {
    name: '--force with --all',
    command: 'git push --force --all origin',
    reason: 'it forces every branch on the remote, main and master included',
  },
  {
    name: 'a forced pattern refspec',
    command: "git push --force origin 'refs/heads/*:refs/heads/*'",
    reason: 'its refspec `refs/heads/*:refs/heads/*` is a pattern that reaches main and master',
  },
  { name: 'a forced refspec the shell expands', command: 'git push --force origin "$BRANCH"', reason: expandedReason('$BRANCH') },
  {
    name: 'an ordinary push of a branch the shell expands',
    command: 'git push -u origin "$(git branch --show-current)"',
    reason: expandedReason('$(git branch --show-current)'),
  },
  { name: 'a push behind sudo', command: 'sudo -u admin git push -f origin main', reason: evaluatedReason('sudo') },
  {
    name: 'a push with an unclosed quote',
    command: "git push -f origin 'main",
    reason: 'it may push, and a single quote in it is never closed',
  },
  { name: '--force naming no remote', command: 'git push --force', reason: NO_REFSPEC_REASON },
  { name: '-d naming a remote alone', command: 'git push -d origin', reason: NO_REFSPEC_REASON },
  { name: '--prune naming a remote alone', command: 'git push --prune origin', reason: NO_REFSPEC_REASON },
  { name: '--force-with-lease naming no remote', command: 'git push --force-with-lease', reason: NO_REFSPEC_REASON },
  { name: '-f naming a remote alone', command: 'git push -f origin', reason: NO_REFSPEC_REASON },
  { name: 'a forcing push with no refspec after git -C', command: 'git -C ../other push --force-with-lease origin', reason: NO_REFSPEC_REASON },
  { name: 'a forcing push with no refspec after cd', command: 'cd ../repo && git push --force', reason: NO_REFSPEC_REASON },
  {
    name: 'a plus refspec on HEAD',
    command: 'git push origin +HEAD',
    reason: 'its refspec `+HEAD` targets the current branch, which the command does not show',
  },
  { name: 'a push inside bash -c', command: "bash -c 'git push -f origin main'", reason: evaluatedReason('bash') },
  { name: 'a push to another branch inside bash -c', command: "bash -c 'git push -f origin my-branch'", reason: evaluatedReason('bash') },
  { name: 'a push inside sh with combined flags', command: 'sh -lc "git push --force origin main"', reason: evaluatedReason('sh') },
  { name: 'a push run by eval', command: 'eval git push -f origin main', reason: evaluatedReason('eval') },
  { name: 'a quoted push run by eval', command: 'eval "git push -f origin main"', reason: evaluatedReason('eval') },
  { name: 'a push run over ssh', command: "ssh build-host 'git push -f origin main'", reason: evaluatedReason('ssh') },
  { name: 'a push run over ssh after options', command: 'ssh -p 22 -t build-host git push -f origin main', reason: evaluatedReason('ssh') },
  { name: 'a push in a here-string fed to bash', command: "bash <<< 'git push -f origin main'", reason: fedReason('bash') },
  { name: 'a push in a heredoc fed to bash', command: "bash <<'EOF'\ngit push -f origin main\nEOF", reason: fedReason('bash') },
  { name: 'a forcing push echoed into a shell', command: 'echo "git push --force origin main" | sh', reason: fedReason('sh') },
  { name: 'a push run through a variable naming git', command: '$GIT push -f origin main', reason: expandedReason('$GIT') },
  { name: 'a forcing push run through a quoted command word', command: '"$bin" push -f origin main', reason: expandedReason('$bin') },
  { name: 'a forcing push run through a command word', command: '$g push --force origin main', reason: expandedReason('$g') },
  {
    name: 'a push run through a substituted git',
    command: '"$(command -v git)" push -f origin main',
    reason: expandedReason('$(command -v git)'),
  },
  { name: 'a forced brace refspec', command: 'git push -f origin {main,x}', reason: expandedReason('{main,x}') },
  { name: 'a plus brace refspec', command: 'git push origin +{main,x}', reason: expandedReason('+{main,x}') },
  { name: 'a forced glob refspec', command: 'git push -f origin mai?', reason: expandedReason('mai?') },
  { name: 'a forced heads/ reference', command: 'git push -f origin heads/main', reason: 'it force-updates `main` through `heads/main`' },
  {
    name: 'a plus full reference on master',
    command: 'git push origin +refs/heads/master',
    reason: 'it force-updates `master` through `+refs/heads/master`',
  },
  {
    name: 'a forcing push under -c push.*',
    command: 'git -c push.default=current push --force origin my-branch',
    reason: CONFIG_OPTION_REASON,
  },
  { name: 'a forcing push under -c alias.*', command: 'git -c alias.p=push p -f origin my-branch', reason: CONFIG_OPTION_REASON },
  { name: 'an ordinary push through an alias set by -c', command: 'git -c alias.p=push p origin my-branch', reason: CONFIG_OPTION_REASON },
  {
    name: 'a deleting push under -c remote.*.push',
    command: 'git -c remote.origin.push=refs/heads/x push -d origin my-branch',
    reason: CONFIG_OPTION_REASON,
  },
  { name: 'a push under -c remote.*.mirror', command: 'git -c remote.origin.mirror=true push origin', reason: CONFIG_OPTION_REASON },
  {
    name: 'a forcing push under git configuration from the environment',
    command: "GIT_CONFIG_PARAMETERS=\"'push.default'='current'\" git push -f origin my-branch",
    reason: GIT_ENVIRONMENT_REASON,
  },
  {
    name: 'a push under git configuration counted in the environment',
    command: 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true git push origin',
    reason: GIT_ENVIRONMENT_REASON,
  },
  { name: 'a push after --attr-source and its value', command: 'git --attr-source HEAD push -f origin main', reason: MAIN_REASON },
  { name: 'a push after --git-dir and its value', command: 'git --git-dir ../repo/.git push -f origin main', reason: MAIN_REASON },
  {
    name: 'a shell alias set by -c that force-pushes main',
    command: "git -c 'alias.p=!git push -f origin main' p",
    reason: CONFIG_OPTION_REASON,
  },
  {
    name: 'an alias written by git config and run in the same command',
    command: 'git config alias.y "push --force" && git y origin main',
    reason: '`git config` sets git configuration, which can change what a push does',
  },
  {
    name: 'an unreadable command splitting push with quotes',
    command: "git p''ush -f origin main\necho '",
    reason: 'it may push, and a single quote in it is never closed',
  },
  { name: 'a force flag the shell brace-expands', command: 'git push origin main {--force,}', reason: expandedReason('{--force,}') },
  { name: 'a delete flag the shell brace-expands', command: 'git push {--delete,} origin main', reason: expandedReason('{--delete,}') },
  { name: 'a plus written as an ANSI-C escape', command: "git push origin $'\\x2bmain'", reason: expandedReason('\\x2bmain') },
  { name: 'a colon written as an ANSI-C escape', command: "git push origin $'\\x3amain'", reason: expandedReason('\\x3amain') },
  { name: 'a force flag held in a variable', command: 'F=--force; git push origin main $F', reason: expandedReason('$F') },
  { name: 'a deleting refspec held in a variable', command: 'R=:main; git push origin $R', reason: expandedReason('$R') },
  { name: 'a plus refspec given by a for loop', command: 'for b in +main; do git push origin $b; done', reason: expandedReason('$b') },
  { name: 'a push printed into sh', command: "printf 'git push -f origin main\\n' | sh", reason: fedReason('sh') },
  { name: 'a push echoed through cat into sh', command: "echo 'git push -f origin main' | cat | sh", reason: fedReason('sh') },
  {
    name: 'a push echoed through cat into python3',
    command: "echo 'git push -f origin main' | cat | python3",
    reason: fedReason('python3'),
  },
  {
    name: 'a push in a heredoc fed to python3',
    command: "python3 - <<'EOF'\nimport os\nos.system('git push -f origin main')\nEOF",
    reason: fedReason('python3'),
  },
  {
    name: 'a push in a heredoc fed to node through cat',
    command: "cat <<'EOF' | node\nrequire('child_process').execSync('git push -f origin main')\nEOF",
    reason: fedReason('node'),
  },
  {
    name: 'a push run by python3 -c',
    command: "python3 -c 'import os; os.system(\"git push -f origin main\")'",
    reason: evaluatedReason('python3'),
  },
  {
    name: 'a push run by python -c in combined flags',
    command: "python -Ic 'import os; os.system(\"git push -f origin main\")'",
    reason: evaluatedReason('python'),
  },
  {
    name: 'a push run by node -e',
    command: "node -e 'require(\"child_process\").execSync(\"git push -f origin main\")'",
    reason: evaluatedReason('node'),
  },
  {
    name: 'a push run by node --eval=',
    command: "node --eval='require(\"child_process\").execSync(\"git push -f origin main\")'",
    reason: evaluatedReason('node'),
  },
  {
    name: 'a push run by deno eval',
    command: "deno eval 'new Deno.Command(\"git\", { args: [\"push\"] }).spawn()'",
    reason: evaluatedReason('deno'),
  },
  {
    name: 'a push run by node --eval after an option the guard does not know',
    command: "node --frobnicate --eval 'require(\"child_process\").execSync(\"git push -f origin main\")'",
    reason: evaluatedReason('node'),
  },
  {
    name: 'a push run by bun --eval',
    command: "bun --eval 'Bun.spawn([\"git\", \"push\", \"-f\", \"origin\", \"main\"])'",
    reason: evaluatedReason('bun'),
  },
  { name: 'a push run by perl -e', command: "perl -e 'system(\"git push -f origin main\")'", reason: evaluatedReason('perl') },
  { name: 'a push run by perl -ne', command: "perl -ne 'system(\"git push -f origin main\")' x", reason: evaluatedReason('perl') },
  { name: 'a push run by ruby -e', command: "ruby -e 'system(\"git push -f origin main\")'", reason: evaluatedReason('ruby') },
  { name: 'a push run by an s command with e', command: "echo x | sed 's/.*/git push -f origin main/e'", reason: evaluatedReason('sed') },
  { name: 'a push run by the sed e command', command: "sed '1e git push -f origin main' notes.md", reason: evaluatedReason('sed') },
  { name: 'a push fed to the sed e command', command: "echo 'git push -f origin main' | sed e", reason: evaluatedReason('sed') },
  { name: 'a push run by a sed script file', command: 'git push origin feature | sed -f script.sed', reason: evaluatedReason('sed') },
  {
    name: 'a push run by the sed e command under -e after a script file',
    command: "sed -f /dev/null -e '1e git push --force origin main' x",
    reason: evaluatedReason('sed'),
  },
  {
    name: 'a push run by the sed e command under -e between a script and a script file',
    command: "sed -e 's/a/b/' -f /dev/null -e '1e git push --force origin main' x",
    reason: evaluatedReason('sed'),
  },
  {
    name: 'a push run by the sed e command after a valued long option',
    command: "sed --line-length 5 '1e git push --force origin main' notes.txt",
    reason: evaluatedReason('sed'),
  },
  {
    name: 'a push run by the sed e command after an abbreviated long option',
    command: "sed --line-len 5 '1e git push --force origin main' notes.txt",
    reason: evaluatedReason('sed'),
  },
  {
    name: 'a push run by the sed e command after a long option sed does not offer',
    command: "sed --frobnicate 5 '1e git push --force origin main' notes.txt",
    reason: evaluatedReason('sed'),
  },
  { name: 'a push run by awk system', command: "awk 'BEGIN { system(\"git push -f origin main\") }'", reason: evaluatedReason('awk') },
  { name: 'a push piped by awk into sh', command: "echo 'git push -f origin main' | awk '{ print | \"sh\" }'", reason: evaluatedReason('awk') },
  {
    name: 'a push read by awk through getline',
    command: "awk 'BEGIN { \"git push -f origin main\" | getline result }'",
    reason: evaluatedReason('awk'),
  },
  {
    name: 'a push fed to an awk program file',
    command: "echo 'git push -f origin main' | awk -f run.awk",
    reason: evaluatedReason('awk'),
  },
  {
    name: 'a push run by gawk -e after a program file',
    command: "gawk -f /dev/null -e 'BEGIN{system(\"git push --force origin main\")}'",
    reason: evaluatedReason('gawk'),
  },
  { name: 'a push run by rebase -x', command: "git rebase -x 'git push -f origin main' HEAD~3", reason: evaluatedReason('git rebase') },
  {
    name: 'a push run by rebase --exec=',
    command: "git rebase --exec='git push -f origin main' HEAD~3",
    reason: evaluatedReason('git rebase'),
  },
  {
    name: 'a push run by rebase with -x in combined flags',
    command: "git rebase -ix 'git push -f origin main' HEAD~3",
    reason: evaluatedReason('git rebase'),
  },
  { name: 'a push run by bisect run', command: 'git bisect run git push -f origin main', reason: evaluatedReason('git bisect') },
  { name: 'a push run by difftool -x', command: "git difftool -x 'git push -f origin main'", reason: evaluatedReason('git difftool') },
  {
    name: 'a push run by difftool --extcmd',
    command: "git difftool --extcmd 'git push -f origin main'",
    reason: evaluatedReason('git difftool'),
  },
  {
    name: 'a push run by filter-branch',
    command: "git filter-branch --tree-filter 'git push -f origin main' HEAD",
    reason: evaluatedReason('git filter-branch'),
  },
  {
    name: 'a push run by submodule foreach',
    command: "git submodule --quiet foreach --recursive 'git push -f origin main'",
    reason: evaluatedReason('git submodule'),
  },
  { name: 'a push run by grep -O', command: "git grep -O'git push -f origin main #' x", reason: evaluatedReason('git grep') },
  {
    name: 'a push run by fetch --upload-pack',
    command: "git fetch --upload-pack='git push -f origin main #' origin",
    reason: evaluatedReason('git fetch'),
  },
  {
    name: 'a push run by archive --exec',
    command: "git archive --remote=x --exec='git push -f origin main #' HEAD",
    reason: evaluatedReason('git archive'),
  },
  { name: 'a command word the shell expands beside a push', command: '$cmd status; git push origin feature', reason: expandedReason('$cmd') },
  {
    name: 'a shell command carrying an expansion beside a push',
    command: 'bash -c "cd $T && cargo build" && git push origin feature',
    reason: expandedReason('cd $T && cargo build'),
  },
  { name: 'a push run in an unquoted directory', command: 'git -C $repo push origin feature', reason: splittablePathReason('$repo') },
  { name: 'a git directory given unquoted', command: 'git --git-dir $repo/.git push origin feature', reason: splittablePathReason('$repo/.git') },
  { name: 'a push run in a directory matched by a glob', command: 'git -C repo* push origin feature', reason: splittablePathReason('repo*') },
  { name: 'a push run in quoted positional parameters', command: 'git -C "$@" push origin feature', reason: splittablePathReason('$@') },
  { name: 'a git option other than a path given in quotes', command: 'git "$option" push origin feature', reason: expandedReason('$option') },
  {
    name: 'a push hidden in a parameter default',
    command: 'echo ${x:-$(git push -f origin main)}',
    reason: MAIN_REASON,
  },
  { name: 'a push hidden in an arithmetic expansion', command: 'echo $(( $(git push -f origin main) + 1 ))', reason: MAIN_REASON },
  { name: 'a forcing push to main run by exec', command: 'exec git push -f origin main', reason: MAIN_REASON },
  {
    name: 'git configuration pointed at a file before a push',
    command: 'GIT_CONFIG_GLOBAL=/tmp/config git push origin feature',
    reason: GIT_ENVIRONMENT_REASON,
  },
  { name: 'a push in a shell command after its options', command: "bash -euo pipefail -c 'git push -f origin main'", reason: evaluatedReason('bash') },
  { name: 'a push passed as arguments to a shell command', command: "bash -c '\"$@\"' _ git push -f origin main", reason: evaluatedReason('bash') },
  {
    name: 'a git variable exported before a push',
    command: 'export GIT_CONFIG_GLOBAL=/tmp/config && git push origin feature',
    reason: GIT_ENVIRONMENT_REASON,
  },
  {
    name: 'a push refspec written by git config before a bare push',
    command: 'git config remote.origin.push +refs/heads/main:refs/heads/main && git push',
    reason: '`git config` sets git configuration, which can change what a push does',
  },
  { name: 'a push in a here-string fed to bash -', command: "bash - <<<'git push -f origin main'", reason: fedReason('bash') },
  {
    name: 'a push in a here-string read by bash from /dev/stdin',
    command: "bash /dev/stdin <<<'git push -f origin main'",
    reason: fedReason('bash'),
  },
  { name: 'a push in a process substitution run by bash', command: "bash <(echo 'git push -f origin main')", reason: fedReason('bash') },
  { name: 'a push in sh -c behind sudo', command: "sudo sh -c 'git push -f origin main'", reason: evaluatedReason('sudo') },
  { name: 'a push run by find -exec', command: "find . -exec sh -c 'git push -f origin main' \\;", reason: evaluatedReason('find') },
  { name: 'a push built by xargs', command: 'echo main | xargs git push -f origin', reason: evaluatedReason('xargs') },
  { name: 'a push fed to xargs', command: "echo 'push -f origin main' | xargs git", reason: fedReason('xargs') },
  { name: 'a push run by the man pager', command: "man -P 'git push -f origin main #' ls", reason: evaluatedReason('man') },
  {
    name: 'a push run by a pager set by -c',
    command: "git -c core.pager='git push -f origin main #' log",
    reason: CONFIG_OPTION_REASON,
  },
  {
    name: 'a push in a process substitution read by python3',
    command: "python3 <(echo 'import os; os.system(\"git push -f origin main\")')",
    reason: fedReason('python3'),
  },
  { name: 'a push run by watch', command: "watch 'git push -f origin main'", reason: evaluatedReason('watch') },
  { name: 'an alias run as a git subcommand', command: 'git y origin main', reason: '`git y` is not a git builtin, so what it runs cannot be read' },
  { name: 'a push run as the dashed git-push', command: 'git-push -f origin main', reason: MAIN_REASON },
  { name: 'a push behind a runner the guard does not read', command: 'time git push -f origin main', reason: indirectionReason('time') },
  { name: 'a dashed git-push behind a runner the guard does not read', command: 'time git-push -f origin main', reason: indirectionReason('time') },
  {
    name: 'a dashed git-push named by its path behind a runner the guard does not read',
    command: 'time libexec/git-core/git-push -f origin main',
    reason: indirectionReason('time'),
  },
  { name: 'a dashed git-subtree behind a runner the guard does not read', command: 'time git-subtree push origin +main', reason: indirectionReason('time') },
  { name: 'a dashed builtin behind a runner the guard does not read', command: 'time git-config push.default matching', reason: indirectionReason('time') },
  {
    name: 'a push behind env splitting a string',
    command: "env -S 'git push -f origin main'",
    reason: '`env -S` is an option this guard does not read',
  },
  { name: 'a push run by su -c', command: "su -c 'git push -f origin main'", reason: evaluatedReason('su') },
  { name: 'a push run by su -c after a user', command: "su - root -c 'git push -f origin main'", reason: evaluatedReason('su') },
  { name: 'a push run by flock -c', command: "flock /tmp/l -c 'git push -f origin main'", reason: evaluatedReason('flock') },
  { name: 'a push run by script -c', command: "script -c 'git push -f origin main' /dev/null", reason: evaluatedReason('script') },
  { name: 'a push run by nix-shell --run', command: "nix-shell --run 'git push -f origin main'", reason: evaluatedReason('nix-shell') },
  {
    name: 'a push run by nix-shell --command after packages',
    command: "nix-shell -p git --command 'git push -f origin main'",
    reason: evaluatedReason('nix-shell'),
  },
  { name: 'a push run by a new tmux session', command: "tmux new 'git push -f origin main'", reason: evaluatedReason('tmux') },
  { name: 'a push in bash -c behind setsid', command: "setsid bash -c 'git push -f origin main'", reason: evaluatedReason('bash') },
  { name: 'a push in sh -c behind chroot', command: "chroot / sh -c 'git push -f origin main'", reason: evaluatedReason('sh') },
  {
    name: 'a push in a shell path behind a chroot path',
    command: "/usr/sbin/chroot /mnt /bin/sh -c 'git push -f origin main'",
    reason: evaluatedReason('sh'),
  },
  { name: 'a push in sh -c run by docker exec', command: "docker exec box sh -c 'git push -f origin main'", reason: evaluatedReason('sh') },
  { name: 'a push in bash -c behind time', command: "time bash -c 'git push -f origin main'", reason: evaluatedReason('bash') },
  {
    name: 'a push in a quoted shell path behind setsid',
    command: "setsid \"$HOME/bin/sh\" -c 'git push -f origin main'",
    reason: evaluatedReason('sh'),
  },
  { name: 'a push in su -c behind setsid', command: "setsid su -c 'git push -f origin main'", reason: evaluatedReason('su') },
  {
    name: 'a push fed to a shell run by docker exec',
    command: "echo 'git push -f origin main' | docker exec -i box sh",
    reason: fedReason('sh'),
  },
  { name: 'a push run by fish --command', command: "fish --command 'git push -f origin main'", reason: evaluatedReason('fish') },
  { name: 'a push run by fish -C', command: "fish -C 'git push -f origin main'", reason: evaluatedReason('fish') },
  { name: 'a push in bash -c after --rcfile', command: "bash --rcfile x -c 'git push -f origin main'", reason: evaluatedReason('bash') },
  { name: 'a push in bash -c after +o', command: "bash +o posix -c 'git push -f origin main'", reason: evaluatedReason('bash') },
  {
    name: 'a push refspec written through an abbreviated git config option',
    command: 'git config --unset-a remote.origin.push',
    reason: '`git config --unset-a` is an option this guard does not read',
  },
  { name: 'a push in bash -c after -o takes c', command: "bash -oc errexit 'git push -f origin main'", reason: evaluatedReason('bash') },
  { name: 'a push run by perl -e after -CI', command: "perl -CI -e 'system \"git push -f origin main\"'", reason: evaluatedReason('perl') },
  {
    name: 'a push run by python3 -c after -m pdb',
    command: "python3 -m pdb -c 'import os; os.system(\"git push -f origin main\")' x.py",
    reason: evaluatedReason('python3'),
  },
  {
    name: 'a push run by node -pe',
    command: "node -pe 'require(\"child_process\").execSync(\"git push -f origin main\")'",
    reason: evaluatedReason('node'),
  },
  {
    name: 'a push run by nix-shell --run after -E',
    command: "nix-shell -E --run 'git push -f origin main' 'with import <nixpkgs> {}; mkShell {}'",
    reason: evaluatedReason('nix-shell'),
  },
  {
    name: 'a push run by a nix-shell -E expression',
    command: "nix-shell -E 'with import <nixpkgs> {}; mkShell { shellHook = \"git push -f origin main\"; }'",
    reason: evaluatedReason('nix-shell'),
  },
  {
    name: 'a push run by a shellHook spliced into a nix-shell -p package',
    command: "nix-shell -p 'hello ) ]; shellHook = \"git push -f origin main\"; extra = [ ( hello'",
    reason: evaluatedReason('nix-shell'),
  },
  { name: 'a push run by an abbreviated fish --command', command: "fish --comm 'git push -f origin main'", reason: evaluatedReason('fish') },
  {
    name: 'a push run by perl -M text',
    command: "perl '-Mstrict;system q(git push -f origin main)' x.pl",
    reason: evaluatedReason('perl'),
  },
  { name: 'a push run by sh +c', command: "sh +c 'git push -f origin main'", reason: evaluatedReason('sh') },
  {
    name: 'a push run by python3 -mtimeit',
    command: "python3 -mtimeit 'import os; os.system(\"git push -f origin main\")'",
    reason: evaluatedReason('python3'),
  },
  { name: 'a push in bash under an expanded option letter', command: "x=c; bash -$x 'git push -f origin main'", reason: expandedReason('-$x') },
  { name: 'a push in bash under a globbed option word', command: "bash -? 'git push -f origin main'", reason: expandedReason('-?') },
  {
    name: 'a push in bash under a brace word expanding to an option',
    command: "bash {-c,'git push -f origin main'}",
    reason: expandedReason('{-c,git push -f origin main}'),
  },
  {
    name: 'a push run by an expanded python module name',
    command: "x=timeit; python3 -m $x 'import os; os.system(\"git push -f origin main\")'",
    reason: expandedReason('$x'),
  },
  {
    name: 'a push run by node under an expanded long option',
    command: "x=e; node --$x 'require(\"child_process\").execSync(\"git push -f origin main\")'",
    reason: expandedReason('--$x'),
  },
  {
    name: 'a push run by python3 under an expanded option letter',
    command: "x=c; python3 -$x 'import os; os.system(\"git push -f origin main\")'",
    reason: expandedReason('-$x'),
  },
  {
    name: 'a push run by perl -d:Mod text holding no other code letter',
    command: "perl '-d:PPPort;`git push -f origin trunk`' /dev/null",
    reason: evaluatedReason('perl'),
  },
  {
    name: 'a push spliced into the perl -n loop by -F holding no other code letter',
    command: "perl '-F/x/);`git push -f origin trunk`;(/x/' /dev/null input.txt",
    reason: evaluatedReason('perl'),
  },
  {
    name: 'a push run by a pdb --command under python3 -m pdb',
    command: "python3 -m pdb --command '!import os; os.system(\"git push -f origin main\")' x.py",
    reason: evaluatedReason('python3'),
  },
  {
    name: 'a push run by python3 -m timeit as two words',
    command: "python3 -m timeit 'import os; os.system(\"git push -f origin main\")'",
    reason: evaluatedReason('python3'),
  },
  { name: 'a push run by perl -E', command: "perl -E 'system \"git push -f origin main\"'", reason: evaluatedReason('perl') },
  { name: 'a push run by fish --init-command', command: "fish --init-command 'git push -f origin main'", reason: evaluatedReason('fish') },
  {
    name: 'a push run by a shellHook spliced into a nix-shell --packages package',
    command: "nix-shell --packages 'hello ) ]; shellHook = \"git push -f origin main\"; extra = [ ( hello'",
    reason: evaluatedReason('nix-shell'),
  },
  {
    name: 'a push run by a nix-shell --expr expression',
    command: "nix-shell --expr 'with import <nixpkgs> {}; mkShell { shellHook = \"git push -f origin main\"; }'",
    reason: evaluatedReason('nix-shell'),
  },
]

for (const row of CLEAR_ROWS) {
  test(`when a command is judged, ${row.name} is clear`, () => {
    expect(pushVerdict(row.command)).toEqual(CLEAR)
  })
}

for (const row of REFUSED_ROWS) {
  test(`when a command is judged, ${row.name} is refused`, () => {
    expect(pushVerdict(row.command)).toEqual(refusal(row.reason))
  })
}

const GUARD_FAILURE_ROWS: readonly { name: string; command: unknown; verdict: GuardFailureVerdict }[] = [
  { name: 'a command that cannot push runs', command: 'ls -la', verdict: { kind: GuardFailureVerdictKind.run } },
  { name: 'a command naming push is refused', command: 'make push', verdict: { kind: GuardFailureVerdictKind.refused } },
  { name: 'a git command is refused', command: 'git status', verdict: { kind: GuardFailureVerdictKind.refused } },
  { name: 'a command that is not a string is refused', command: 0, verdict: { kind: GuardFailureVerdictKind.refused } },
]

for (const row of GUARD_FAILURE_ROWS) {
  test(`when the guard fails before judging, ${row.name}`, () => {
    expect(guardFailureVerdict(row.command)).toEqual(row.verdict)
  })
}
