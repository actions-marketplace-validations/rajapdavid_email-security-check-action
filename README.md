# Email Security Check Action (SPF, DKIM, DMARC, MTA-STS)

Grade your domains **A–F** for email security on every push, pull request or on a schedule.
Fail the build when someone breaks your SPF, removes DMARC or lets MTA-STS lapse.

Checks: SPF (incl. the 10-DNS-lookup limit), DMARC policy, DKIM, MX, MTA-STS, TLS-RPT, DNSSEC, CAA, BIMI.
Each problem comes with a plain-language fix.

> **Disclosure:** this Action is made by EMETZOR, the company behind the free checker at
> [emetzor.com](https://emetzor.com/tools/email-security-check/). The free API is used for up to 20 domains per run.
> For hundreds or thousands of domains we sell a paid bulk checker on Apify (link below).

## Usage

```yaml
- uses: rajapdavid/email-security-check-action@v1
  with:
    domains: |
      example.com
      example.org
    min-grade: B
```

### Inputs

| Input | Default | Meaning |
|---|---|---|
| `domains` | (required) | Domains, separated by new lines, commas or spaces. URLs and email addresses are accepted. Max 20 per run. |
| `min-grade` | `B` | Lowest acceptable grade. The step fails if any domain is below it. |
| `fail-on-error` | `true` | Fail if a domain cannot be checked. |
| `api-url` | `https://emetzor.com/api/v1/email-security-check` | Check endpoint. |

### Outputs

| Output | Meaning |
|---|---|
| `results` | JSON array: `domain`, `grade`, `score`, `problems`, `error` |
| `lowest-grade` | Lowest grade found |
| `failed` | `true` if a domain is below `min-grade` or could not be checked |

A results table is written to the job summary.

## Full example: weekly check plus on every DNS change

See [`examples/email-security.yml`](examples/email-security.yml).

## Privacy

Only the domain names you list are sent to `emetzor.com`. The check uses public DNS (DNS-over-HTTPS)
and the public MTA-STS policy file. No scanning, nothing stored.
See the [privacy notice](https://emetzor.com/privacy/) and [terms](https://emetzor.com/terms/).

## More than 20 domains?

Use the **Bulk Email Security Checker** on Apify: same checks, thousands of domains, CSV/JSON/Excel export,
pay per domain checked:
https://apify.com/signalone-emetzor/bulk-email-security-checker

## Development

```bash
npm test   # Node 20+; no dependencies
```

## License

MIT © EMETZOR
