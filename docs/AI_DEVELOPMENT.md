# AI-assisted development

The development runner uses the OpenAI Responses API to edit a standalone Lua
project, generate small local assets, run checks, and package the result. Build
the native engine first and work in your own project directory. A run edits
that project in place and stores verified packages under `cache/ai/`.

Set `OPENAI_API_KEY` in the shell environment. Use an exact model ID and pin
the standard-tier prices from the [OpenAI pricing page](https://openai.com/api/pricing/)
in a JSON file. Replace all the sample values below before running. If a model
has no cached input price, omit that field to budget all input at the full rate.

```json
{
  "model": "exact-model-id",
  "input_usd_per_million": "2.00",
  "cached_input_usd_per_million": "0.50",
  "output_usd_per_million": "8.00"
}
```

Write the first brief and each revision in separate UTF-8 text files. Supply
the stages in the order you want to run them. For example:

```sh
python -B tools/develop_project.py run projects/my-game --pricing pricing.json --budget-usd 3.00 --stage first=brief.txt --stage art=art-revision.txt --stage sound=sound-revision.txt
```

Use `--engine` for an existing launcher outside the default desktop build.
On Windows, run from the engine's toolchain environment so the exporter can
resolve its DLLs. The [standalone project guide](PROJECTS.md) covers setup.
`--art off` and `--sound off` independently remove the local sprite and WAV
recipe tools from the agent. The regular project files and asset importer
remain available. Generated assets are registered by stable ID, so a recipe
revision can update the asset without changing its references in Lua. The
report records the recipe, ID, and content hash for each generation.

The runner checks the actual exported ZIP by extracting it and doing an SDL
headless startup check. Pass `--verify path/to/check.py` to also run your
trusted gameplay evaluator. The runner calls it with the staged launcher path
and stage name as positional arguments. The evaluator should exit nonzero on
failure. Without that evaluator, passing means the release starts successfully.
The first passing package completes its stage and becomes a durable checkpoint.

## Spending and reporting

The dollar cap and optional `--token-budget` cover all Responses calls in the
run. The runner counts the next input, reserves its uncached cost and a bounded output allowance before
dispatch, then settles against reported usage. Use `--max-calls`,
`--max-input-tokens`, `--max-output-tokens`, and an optional supported
`--reasoning` level to control how much work the agent attempts. A new stage
reuses the prior briefs and current project without replaying earlier tool
outputs. Local media, build, and verification tools make no paid model calls.

Treat the configured rates as part of the benchmark setup. The ledger computes
metered USD at those rates. If the provider reports usage above an estimate,
the runner records the actual usage and stops. An interrupted or ambiguous
request keeps its reservation pending. Credit committed by another process on
the same API key belongs to that process and is outside this runner's ledger.

The runner prints the ledger path when it starts and a JSON report when it
finishes. Exit code `2` indicates a budget or token/call limit, `1` indicates
failure, and `130` indicates an interruption. Read the report again after
stopping or reconcile a pending reservation using provider evidence:

```sh
python -B tools/develop_project.py report cache/ai/<run>/run.sqlite3
python -B tools/develop_project.py reconcile cache/ai/<run>/run.sqlite3 <request-id> --response response.json
```

Use `--confirmed-unbilled` in place of `--response` when the provider confirms
the request incurred no charge. The report includes settled tokens and spend
by stage, outstanding reservations, generator settings, and the latest
verified package. It can be read independently of the model credentials.
