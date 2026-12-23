# Kurlo API tests

Run [Kurlo](https://kurlo.dev) collections on every push. The action runs the requests and tests of a workspace, writes a job summary and marks the failed request files in the pull request.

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

The step fails when a request fails: no response, a failed test, or a 4xx or 5xx status on a request without tests.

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

`passed`, `failed`, `json-report` and `junit-report`. The last two are file paths:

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

## Pull request comment

Set `comment: true` and let the job write comments:

```yaml
    permissions:
      contents: read
      pull-requests: write
```

Pull requests from forks get neither secrets nor a token that can write comments. The job summary still works there. Do not switch to `pull_request_target` to get around this: it would run code from the fork with your secrets.

## Requirements

The action installs the CLI from npm. GitHub-hosted runners have npm. On a self-hosted runner without it, add `actions/setup-node` first.

## Development

```bash
KURLO_CLI=/path/to/kurlo npm test
```

`KURLO_CLI` runs a local binary instead of the npm package. Without it, only the unit tests run.

## License

[MIT](LICENSE)
