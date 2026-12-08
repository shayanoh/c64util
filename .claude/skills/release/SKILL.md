---
name: release
description:
    Use when releasing a new c64util version - version bump, merge to main, tag,
    push, GitHub release, npm publish.
---

# Releasing c64util

## What's where

- Version: `package.json` only
- Released branch: `main` (GitHub `shayanoh/c64util`)
- Tags: `vX.Y.Z`, lightweight, on the version commit
- GitHub releases: one per tag, made with `gh`; no workflow does it
- npm package: `c64util`; `files` in `package.json` decides what ships
- Loader sources `c64turbo/*.asm`, shipped binaries `assets/`

A release request covers the version commit, tag, push and GitHub release. The
user runs `npm publish`: it needs their approval in a browser.

## Steps

Stop and report if any step fails. Ask for the version number if not given.

1. Check: clean tree, `git fetch`, `main` not behind `origin/main`, and the tag
   does not exist yet.
2. If `c64turbo/` changed since the last tag: `pnpm run buildasm` (needs
   64tass). Changed `assets/` need their own commit, confirmed with the user.
3. `pnpm install && pnpm test && pnpm run clean && pnpm run build`
4. `npm pack --dry-run`: expect `dist`, `assets`, README, LICENSE only.
5. `npm version X.Y.Z --no-git-tag-version`, then commit `package.json` as
   `version: Release vX.Y.Z - <short summary>`
6. Merge into `main` with `git merge --ff-only <branch>` (skip if already on
   `main`). If it cannot fast-forward, ask.
7. `git tag vX.Y.Z && git push origin main vX.Y.Z`
8. GitHub release, empty title, no assets. Notes come from
   `git log <last-tag>..vX.Y.Z` and the README diff:

    ```bash
    gh release create vX.Y.Z --verify-tag --latest --title "" --notes "..."
    ```

    Format: `## vX.Y.Z Release Notes`, then `### New Features`,
    `### Bug Fixes & Improvements`, `### Other` (drop empty ones).

9. Run `npm whoami`. Only if it fails, tell the user to `npm login` first. Then
   give them this to run in their own terminal (in this session the approval
   link is masked):

    ```bash
    cd /Users/shayanoh/programming/c64util && npm publish
    ```

10. After they say it's published: `npm view c64util version`. npm can show the
    old version for a few minutes.
