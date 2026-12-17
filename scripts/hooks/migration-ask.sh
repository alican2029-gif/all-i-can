#!/bin/bash
# PreToolUse (Hook 3): fragt nach, wenn eine bereits committete Migration geändert werden soll.
in=$(cat)
tool=$(printf '%s' "$in" | jq -r '.tool_name // empty')
root=${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}
ask() {
  jq -n --arg r "$1" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"ask",permissionDecisionReason:$r}}'
  exit 0
}
committed() { git -C "$root" cat-file -e "HEAD:$1" 2>/dev/null; }
msg="Bereits committete (meist schon eingespielte) Migration – Änderung riskiert Schema-Drift. Nur für bewusste, idempotente Nachträge (z. B. Constraint-Zeile) freigeben; sonst eine neue Migration anlegen."
case "$tool" in
  Edit|Write|MultiEdit)
    p=$(printf '%s' "$in" | jq -r '.tool_input.file_path // empty')
    rel=${p#"$root"/}
    if [[ "$rel" == supabase/migrations/* ]] && committed "$rel"; then ask "$rel: $msg"; fi
    ;;
  Bash)
    cmd=$(printf '%s' "$in" | jq -r '.tool_input.command // empty')
    if [[ "$cmd" == *supabase/migrations/* ]] && printf '%s' "$cmd" | grep -Eq 'sed\s+(-[a-zA-Z]*i|--in-place)|perl\s+-[a-zA-Z]*i|\btee\b|>>?\s*\S*supabase/migrations/|\brm\b|\bmv\b|git\s+(checkout|restore|rm)\b|python3?\b.*(write|open)'; then
      ask "Bash-Befehl ändert Dateien unter supabase/migrations/. $msg"
    fi
    ;;
esac
exit 0
