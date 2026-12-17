#!/bin/bash
# PreToolUse-Schutz (Hook 1): sperrt .env* (außer .env.example) für Datei-Tools und Bash,
# dazu `ollama pull`, `git push --force`, `git reset --hard`, `git clean -f`.
# Eingabe: Hook-JSON auf stdin. Sperre = Exit 2 + Meldung auf stderr.
in=$(cat)
tool=$(printf '%s' "$in" | jq -r '.tool_name // empty')
deny() { echo "GESPERRT (Projekt-Hook): $1" >&2; exit 2; }

is_env_path() { # $1 = Pfad
  local b; b=$(basename -- "$1")
  [[ "$b" == ".env.example" ]] && return 1
  [[ "$b" == ".env" || "$b" == .env.* ]]
}

case "$tool" in
  Read|Edit|Write|MultiEdit|NotebookEdit)
    p=$(printf '%s' "$in" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')
    [[ -n "$p" ]] && is_env_path "$p" && deny "Zugriff auf $(basename -- "$p") ist nicht erlaubt (Secrets)."
    ;;
  Grep|Glob)
    s=$(printf '%s' "$in" | jq -r '[.tool_input.path // "", .tool_input.glob // "", .tool_input.pattern // ""] | join(" ")')
    for w in $s; do is_env_path "$w" && deny "Suche in .env-Dateien ist nicht erlaubt."; done
    ;;
  Bash)
    cmd=$(printf '%s' "$in" | jq -r '.tool_input.command // empty')
    chk=${cmd//.env.example/}
    # Nach `git commit` den Nachrichtentext (in Anführungszeichen) ignorieren
    if [[ "$chk" == *"git commit"* ]]; then
      head=${chk%%git commit*}; tail=${chk#*git commit}
      tail=$(printf '%s' "$tail" | sed -E "s/'[^']*'//g; s/\"[^\"]*\"//g")
      chk="$head git commit $tail"
    fi
    if printf '%s' "$chk" | grep -Eq '(^|[^A-Za-z0-9_])\.env(\.[A-Za-z0-9_.*-]*|\*)?($|[^A-Za-z0-9_.-])'; then
      deny ".env-Dateien nicht anfassen (lesen, kopieren, committen, auflisten per Muster)."
    fi
    printf '%s' "$cmd" | grep -Eq '(^|[;&|(]|\s)ollama\s+pull(\s|$)' && deny "ollama pull ist nicht erlaubt (Modelle holt der Inhaber selbst)."
    printf '%s' "$cmd" | grep -Eq 'git\s+push\b[^;&|]*\s(--force(-with-lease)?(=\S*)?|-[a-zA-Z]*f[a-zA-Z]*)(\s|$)' && deny "git push --force ist nicht erlaubt."
    printf '%s' "$cmd" | grep -Eq 'git\s+push\b[^;&|]*\s\+[^ ]+' && deny "git push mit +Refspec (Force) ist nicht erlaubt."
    printf '%s' "$cmd" | grep -Eq 'git\s+reset\b[^;&|]*--hard' && deny "git reset --hard ist nicht erlaubt."
    printf '%s' "$cmd" | grep -Eq 'git\s+clean\b[^;&|]*(\s--force|\s-[a-zA-Z]*f)' && deny "git clean -f ist nicht erlaubt."
    ;;
esac
exit 0
