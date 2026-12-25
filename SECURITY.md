# Security

Skills are instructions an agent follows, and their scripts run on your machine. Treat every change as code.

Report a vulnerability (a skill that exfiltrates data, a script with a destructive or remote-exec path, a leaked secret) privately through GitHub: Security tab, "Report a vulnerability". Do not open a public issue for it.

Guard-rails in CI: spec validation, offline guard-rails on skill text (hidden unicode, prompt injection, remote exec) and scripts (no network, no remote exec, no runtime download, no destructive `rm`), shellcheck, a private-string scan, gitleaks on full history, and zizmor on the workflows. Read a skill and its scripts before you install it.
