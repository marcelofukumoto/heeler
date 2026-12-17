# Heeler

A Rancher extension for working with an agent: a list of chats, and the GitHub work they are about.

- **Chats**: every chat with the agent in one list, newest first, showing which ones are working
  and which are waiting for you. The open chat has its links (PRs, issues, CI, environments), and
  prepared prompts as buttons ("Work on it", "Review it", ...).
- **Find work**: GitHub lists (review requests, your pull requests, new work assigned to you with
  no PR yet), split by repository, each row opening its chat or starting one.
- **Settings**: the repositories, the lists, the prompts and where chats run are all configuration,
  kept in the cluster (ConfigMap `heeler/heeler-config`), never in the code.

## What it needs

- The [agents](https://github.com/codyrancher/agents) extension: the agent pod, the chat view and
  `window.__agents`. Heeler takes nothing else from it.
- A Secret holding a `.env` with a GitHub token (which Secret and which variable: Settings).
- An admin: Heeler reads that Secret and runs commands in the agent pod.

## Develop

```sh
yarn install
yarn test              # node --test, the logic in pkg/heeler/lib
yarn lint
yarn build-pkg heeler
```

Publishing is bumping `pkg/heeler/package.json`'s version on `main`: the workflow builds the chart
onto `gh-pages`, and Rancher reads it from `https://marcelofukumoto.github.io/heeler`.
