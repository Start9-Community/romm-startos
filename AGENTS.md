# AGENTS.md

This is a StartOS service-package repository — it builds a `.s9pk` for StartOS.

Develop it inside a StartOS packaging workspace created by `start-cli s9pk init-workspace`,
which provides the packaging guide and agent context one level up. If you're reading this in a
bare clone with no workspace, the full guide is at <https://docs.start9.com/packaging>.

## This repo

- **Keep `database-grants` after MariaDB readiness.** Running it inside the image entrypoint can race database initialization or upgrades.
- **RomM only accepts an account through its API, which is why `admin-account` is a oneshot rather than an init step.** Init cannot reach a server that is not running yet. Letting RomM's own setup wizard run would hand the instance to whoever opens the address first.
- **Rotation uses `PUT /api/users/{id}` with the stored password, not an admin endpoint.** RomM has no way to set a password without authenticating as its owner, so a password changed inside RomM can no longer be rotated from here.
- **`store.json` lives at the root of `main`, which is mounted whole at `/romm`.** RomM can read it. Anything added to that model is readable by the application.
- **The persisted file-model tests require Linux**, because the SDK uses Linux filesystem locking; run the full suite on Linux in addition to any host checks. `npm run test:runtime` needs Docker.
