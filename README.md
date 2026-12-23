<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.png">
  <img src=".github/assets/logo-light.png" alt="Kurlo" width="96" height="96">
</picture>

# Kurlo API tests

**Run your [Kurlo](https://kurlo.dev) collections in GitHub Actions.**<br>
See what broke in the job summary, on the request file and in the pull request.

[![Test](https://github.com/stormhop/kurlo-action/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/stormhop/kurlo-action/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Quick start](#quick-start) · [Inputs](#inputs) · [Outputs](#outputs) · [Recipes](#recipes) · [Coming from Newman](#coming-from-newman) · [Kurlo docs](https://kurlo.dev/docs/guides/cli-runner/)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/summary-dark.png">
  <img src=".github/assets/summary-light.png" alt="A job summary with two failed requests: one with a 500 status, one with a failed check, and a table of all requests" width="820">
</picture>

</div>

## Quick start

Commit your [workspace folder](https://kurlo.dev/docs/guides/git-workspaces/) to the repository and add `.github/workflows/api-tests.yml`:

```yaml
name: API tests
on: [push, pull_request]

permissions:
  contents: read

jobs:
  api:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: stormhop/kurlo-action@v1
        with:
          workspace: ./api
          environment: CI
          secrets: |
            token=${{ secrets.API_TOKEN }}
```

The step fails when a request gets no response, a test fails, or a request without tests gets a 4xx or 5xx status. Every failed request is listed in the job summary with its reason and marked on its `.yml` file.

There is no account and no API key: the action runs the open-source [`@kurlo/cli`](https://www.npmjs.com/package/@kurlo/cli) on your runner.

## Inputs

| Input | Default | Meaning |
|---|---|---|
| `workspace` | `.` | Folder that contains `kurlo.yml`. |
| `environment` | | Environment to resolve variables from. |
| `collection` | | Only run this collection, by name. |
| `folder` | | Only run this folder path, such as `Orders/Refunds`. |
| `vars` | | Variables that override the environment, one `KEY=VALUE` per line. |
| `secrets` | | Like `vars`, but the values are masked in the log, the summary, the comment and the reports. |
| `data` | | CSV or JSON data file, relative to the repository. Each row is one iteration. |
| `fail-fast` | `false` | Stop at the first failed request. |
| `args` | | Other [flags of `kurlo run`](https://kurlo.dev/docs/guides/cli-runner/options/), such as `--timeout 10000 --allow-send-request`. |
| `comment` | `false` | Post the result as one pull request comment and update it on every run. |
| `token` | `github.token` | Token for the comment. |
| `version` | `3.4.0` | Version of [`@kurlo/cli`](https://www.npmjs.com/package/@kurlo/cli) to run. |

For a value of several lines, such as a private key, write `KEY<<END`, the value and a line with `END`.

## Outputs

| Output | Meaning |
|---|---|
| `passed` | Number of requests that passed. |
| `failed` | Number of requests that failed. |
| `json-report` | Path of the JSON report. |
| `junit-report` | Path of the JUnit report. |

## Recipes

### Comment on the pull request

One comment per job, updated on every run:

```yaml
jobs:
  api:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@v7
      - uses: stormhop/kurlo-action@v1
        with:
          workspace: ./api
          environment: CI
          comment: true
```

Pull requests from forks get neither secrets nor a token that can write comments. The job summary still works there. Do not switch to `pull_request_target` to get around this: it can run code from the fork with your secrets.

### Several environments

```yaml
jobs:
  api:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        environment: [Staging, Production]
    steps:
      - uses: actions/checkout@v7
      - uses: stormhop/kurlo-action@v1
        with:
          workspace: ./api
          environment: ${{ matrix.environment }}
```

### Every hour

```yaml
on:
  schedule:
    - cron: "17 * * * *"
  workflow_dispatch:
```

### Keep the reports

```yaml
      - uses: stormhop/kurlo-action@v1
        id: api
        with:
          workspace: ./api
          environment: CI
      - uses: actions/upload-artifact@v7
        if: always() && steps.api.outputs.json-report
        with:
          name: api-report
          path: |
            ${{ steps.api.outputs.json-report }}
            ${{ steps.api.outputs.junit-report }}
```

### Secrets from Vault

Variables [linked to a secret manager](https://kurlo.dev/docs/guides/environments/secret-managers/ci-and-automation/) are fetched during the run. Sign in first, and Kurlo picks up the credentials:

```yaml
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v7
      - uses: hashicorp/vault-action@v3
        with:
          url: https://vault.example.com
          method: jwt
          role: ci
          exportToken: true
      - uses: stormhop/kurlo-action@v1
        with:
          workspace: ./api
          environment: CI
```

AWS, Google Cloud, Azure, 1Password and others work the same way.

## Coming from Newman

[Import the Postman collection](https://kurlo.dev/docs/getting-started/migrating/) into a Kurlo workspace and commit the folder. `pm.*` tests keep working.

| Newman | This action |
|---|---|
| `newman run collection.json` | `workspace`, with `collection` to run only one |
| `-e`, `--environment` | `environment`, by name |
| `--env-var "key=value"` | `vars` or `secrets` |
| `-g`, `--globals` and `--global-var` | `args: --globals globals.json` and `args: --global-var key=value` |
| `-d`, `--iteration-data` | `data` |
| `-n`, `--iteration-count` | `args: --iterations 5` |
| `--folder` | `folder`, as a path |
| `--bail` | `fail-fast: true` |
| `--timeout-request`, `--timeout-script` | `args: --timeout 10000 --script-timeout 5000` |
| `--delay-request` | `args: --delay 200` |
| `-k`, `--insecure` | `args: --insecure` |
| `-r cli,json,junit` | Always on. See [Outputs](#outputs) |
| `--suppress-exit-code` | `continue-on-error: true` on the step |

Two things differ:

- A 4xx or 5xx status fails a request that has no tests. Newman lets it pass.
- `pm.sendRequest` needs `args: --allow-send-request`.

## Requirements

The action installs the CLI from npm. GitHub-hosted runners have npm. On a self-hosted runner without it, add `actions/setup-node` first. Linux, macOS and Windows work, on x64 and arm64.

## Development

```bash
KURLO_CLI=/path/to/kurlo npm test
```

`KURLO_CLI` runs a local binary instead of the npm package. Without it, only the unit tests run.

Report problems in [Kurlo issues](https://github.com/stormhop/kurlo/issues).

## License

[MIT](LICENSE)
