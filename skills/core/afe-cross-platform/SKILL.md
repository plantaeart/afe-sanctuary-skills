---
name: afe-cross-platform
description: Use when code must run on more than one operating system (especially Windows next to Linux or macOS), when claiming a platform is supported, or when writing or reviewing code that starts programs, handles paths, links files, opens a browser, or ships shell scripts. The rule that a platform is unproven until a checklist has been run on a real machine, a list of what differs (executable lookup, .cmd shims, symlinks, drive letters, case, separators, line endings, locks, signals, data folders), and a template for the manual checklist with a result column.
license: MIT
---

# Cross-platform

## Unproven until run

Code paths for a platform, tested with a faked platform on another one, prove the branches: they do not prove the behavior. Say a platform is **supported** only after its checklist (below) has been run on a real machine and the result column filled in. Until then write "unproven" in the README or the checklist's first line, and list what you could only read in the code as known gaps. If the owner is the one with the machine, give them the checklist; do not tell them it works.

## What differs

| Area | On Windows (compared with Linux and macOS) | What to do |
| --- | --- | --- |
| Finding a program | executables carry an extension (`PATHEXT`: `.exe`, `.cmd`, `.bat`); npm-style tools are `.cmd` shims, which can only be started through a shell (`cmd.exe /d /c`), where arguments with spaces and quotes break | resolve with a library or `where`; test one call with a space in an argument |
| Symlinks | creating one needs a privilege (Developer Mode or admin); junctions (folders) and hard links (same volume, files) do not | try the symlink, fall back to a junction or a hard link, and say what the fallback cannot do (a hard link does not follow a deleted target) |
| Paths | drive letters and roots (`C:\`, `D:\`), `\` as separator, UNC paths, long paths; `startsWith(root + sep)` fails for a drive root that already ends in a separator | use the path library for joins and relatives; compare with a relative-path check, not a prefix |
| Case | the file system is case-insensitive (`d:\x` is `D:\x`); so is macOS by default | compare real, normalized paths; never two files that differ by case |
| Line endings | CRLF checkouts break shell scripts (`\r` in the shebang) and byte-exact fixtures | `.gitattributes` with `eol=lf` for scripts and fixtures |
| Shell scripts | no `sh`, no `bash` unless Git for Windows is installed | say which shell a recipe needs, or provide a second form |
| Opening a browser or a file | `start "" <url>` through `cmd`; `explorer <url>` may open a folder window instead | use the platform's opener, check on a real machine |
| Files in use | a file open in a process cannot be deleted or renamed | close handles first; retry briefly on cleanup |
| Stopping | there is no SIGTERM; Ctrl+C reaches the console's process group, children can survive | check in the task manager that nothing is left |
| Data folders | `%APPDATA%` / `%LOCALAPPDATA%` rather than `~/.local/share` or `~/.config` | use the platform's folder convention, or say why not |
| Hidden files | the hidden attribute, not a leading dot | decide which one the feature means |
| Permissions | no executable bit | do not rely on `chmod +x` surviving |

The reverse also holds: a feature developed on Windows needs the same pass on Linux and macOS (case-sensitive file systems, the executable bit, a different default shell).

## The manual checklist

Put it in the repo (`docs/`), run it on a clean machine that has none of the developer's tools unless the product requires them (no nix, no direnv, no just), and keep the table.

```md
# <Platform> checklist (manual)

**<Product> has never run on <Platform>. Treat it as unproven until this is run on a real machine and the result column is filled in.**

## Prerequisites        runtime versions, accounts, a second drive for the drive-letter checks, a sample project
## Steps                the exact commands to install, build and start, in the platform's shell
## Checks               | Check | Expected | Result |   one row per behavior: install, start, the program lookup,
                        the files and links, a path on another drive, the same path with another letter case,
                        undo or delete a file, the data folder, stop with Ctrl+C and look for leftover processes,
                        restart and find the old data
## Known gaps to look for   what the code suggests will break, found by reading, not yet seen
```

Fill the result column with what you saw, including the failure text. A check that failed is a bug report: file it, then rerun the whole table on the fix.
