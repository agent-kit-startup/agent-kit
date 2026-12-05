# Privacy

Mission Kit (Agent Kit on npm) collects no telemetry.

## Install, init, and hooks

`agent-kit init` (`packages/cli/src/commands/init.ts`) is a wrapper over install. `agent-kit install` (`packages/cli/src/commands/install.ts`) writes local project files. Neither command posts usage events, identifiers, or prompt text. `install`, `init`, `update` and `doctor` also record the repository's local path, its `origin` remote (credentials stripped) and kit version in a machine index, `~/.config/agent-kit/installs.json`, which stays on your machine (`agent-kit installs` lists it).

Hooks in `.cursor/hooks/` call the local CLI. The shell adapters do not open a network connection. Two checks can reach the network:

- Update check (on by default since 6.24.0; it only notifies): a GET of the public npm document for `@dadado/agent-kit-cli` (`agent-kit doctor` also reads `@missionkit/cli`), cached once a day on your machine. It is off under `CI`, with `AGENT_KIT_NO_UPDATE_CHECK` or `NO_UPDATE_NOTIFIER` set, or with `updateCheck.enabled: false` in `.cursor/context/config.json`.
- Cursor changelog check (off unless `cursorUpdateCheck.enabled` is true): a GET of the changelog URL stored in that config (default `https://cursor.com/changelog`).

Those checks do not upload a usage report.

When the project has no local skill registry, install can clone the public repository over HTTPS into a local cache and copy files from it. That is a download of public source.

The factory's bare-metal bootstrap script (not shipped in the public repository) can download the Node.js setup script from NodeSource on a machine that has no Node. That download is the Node installer.

## Website

<https://missionkit.io/> does not include a contact form and does not ask for an email address.

The page requests the public GitHub star count for `agent-kit-startup/agent-kit`. Opening the demo loads a YouTube embed.

## License

The software is Apache-2.0, as is, with no warranty. See [LICENSE](LICENSE).
