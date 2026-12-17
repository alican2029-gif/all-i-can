#!/bin/bash
# PreToolUse (Hook 2): vor `git commit` (auch verkettet mit &&) tsc + Logik-Tests, falls Code/Test/Schema/Config betroffen.
# Reine Doku-/Markdown-Commits laufen ohne Wartezeit durch. Fehler = Exit 2.
in=$(cat)
[[ "$(printf '%s' "$in" | jq -r '.tool_name // empty')" == "Bash" ]] || exit 0
cmd=$(printf '%s' "$in" | jq -r '.tool_input.command // empty')
printf '%s' "$cmd" | grep -Eq '(^|[;&|(]|\s)git\s+([^;&|]*\s)?commit(\s|$)' || exit 0
printf '%s' "$cmd" | grep -Eq 'commit(-tree)' && exit 0
root=${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}
cd "$root" || exit 0
files=$(git diff --cached --name-only)
# Verkettetes `git add … && git commit` oder `commit -a`: noch nichts gestaged -> Arbeitsbaum mitprüfen
if printf '%s' "$cmd" | grep -Eq 'git\s+([^;&|]*\s)?add\b|commit\s+([^;&|]*\s)?(-[a-zA-Z]*a[a-zA-Z]*|--all)(\s|$)'; then
  files=$(printf '%s\n%s\n%s' "$files" "$(git diff --name-only HEAD 2>/dev/null)" "$(git ls-files -o --exclude-standard)")
fi
if ! printf '%s\n' "$files" | grep -Eiq '\.(ts|tsx|js|jsx|mjs|cjs|sql|sh|json|css|html|ya?ml|toml)$|(^|/)(Dockerfile|\.gitignore)$'; then
  exit 0   # nur Doku/Markdown o. Ä.
fi
log=$(mktemp)
if ! npx tsc --noEmit >"$log" 2>&1; then
  echo "COMMIT-GATE: npx tsc --noEmit fehlgeschlagen (Commit abgebrochen):" >&2; tail -n 25 "$log" >&2; rm -f "$log"; exit 2
fi
if ! npm run test:logic >"$log" 2>&1; then
  echo "COMMIT-GATE: npm run test:logic fehlgeschlagen (Commit abgebrochen):" >&2; grep -E '^not ok|ℹ (pass|fail)|✖|Error' "$log" | head -n 25 >&2; rm -f "$log"; exit 2
fi
rm -f "$log"
exit 0
