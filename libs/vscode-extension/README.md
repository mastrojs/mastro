This is a _Visual Studio Code for the Web_ extension to preview, build and publish your static site – all you need is a browser and a GitHub account.

**[Follow the guide!](https://mastrojs.github.io/guide/)**

### Usage

Hit `Ctrl-Shift-P` (Windows, Linux) or `Cmd-Shift-P` (Mac) to open the [Command Palette](https://code.visualstudio.com/docs/getstarted/userinterface#_command-palette), search for `mastro`, and hit enter.

Limitations compared to running [Mastro](https://mastrojs.github.io/) on the [command line](https://mastrojs.github.io/guide/cli-install/):

- Only JavaScript files supported (no TypeScript)
- Only file-based router supported (no programmatic routing, no middleware)
- Only GET route handlers (because GitHub Pages, like any static site host, doesn't support anything else either).
