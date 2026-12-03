# G72-H — GitHub-hosted runner CPU capacity benchmark

## Goal
Allow the operator to launch the existing bounded G72-F/G72-G CPU benchmark from a phone through GitHub Actions, without needing a local computer or terminal.

## Run from GitHub mobile
1. Open the repository's **Actions** tab.
2. Select **BAYE GitHub Runner CPU Capacity Benchmark**.
3. Tap **Run workflow**.
4. Choose an iteration count (4,000 by default; maximum 20,000 per profile).
5. Start the workflow and open its run to inspect the JSON report and summary.
6. Download the artifact named `baye-github-runner-cpu-benchmark` if you want to keep the report. The artifact expires after 7 days.

The benchmark runs 1, 2, and 4 worker profiles sequentially. It uses no secrets, external AI providers, production task queue, or Render API. It does not submit work to BAYE production.

## Interpretation
The report measures the temporary GitHub-hosted `ubuntu-latest` runner allocated to that workflow run. It does **not** measure the user's Android phone, BAYE Studio, BAYE AI Gateway, Render's underlying host, a GPU, or a distributed cluster. GitHub-hosted runner hardware can vary between runs. Repeat under comparable conditions before drawing conclusions.

This is a bounded SHA-256 worker-thread diagnostic, not an AI model inference benchmark or a certification of overall compute capacity.

## Cost and safety boundary
The workflow is manual-only and has a five-minute job timeout. It does not configure paid services, secrets, Render, or external providers. GitHub Actions usage is subject to the account's included usage quotas and billing policy; this workflow does not guarantee unlimited free execution.

No GPU, distributed compute, cluster discovery, provisioning, model training, energy metering, electricity-cost measurement, or zero-cost guarantee is implemented.
