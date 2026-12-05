"use strict";
// Email Security Check GitHub Action. No dependencies: uses Node's built-in fetch.
const fs = require("node:fs");

const GRADES = ["A", "B", "C", "D", "F"];
const MAX_FREE_DOMAINS = 20;
const BULK_URL = "https://apify.com/signalone-emetzor/bulk-email-security-checker";

function getInput(name, env = process.env) {
  const key = "INPUT_" + name.replace(/ /g, "_").toUpperCase();
  return (env[key] || "").trim();
}

function parseDomains(text) {
  const seen = new Set();
  for (let raw of String(text || "").split(/[\s,;]+/)) {
    raw = raw.trim().toLowerCase();
    if (!raw) continue;
    raw = raw.replace(/^[a-z]+:\/\//, "").replace(/^.*@/, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
    if (raw) seen.add(raw);
  }
  return [...seen];
}

function gradeRank(g) {
  const i = GRADES.indexOf(String(g || "").toUpperCase());
  return i === -1 ? GRADES.length : i; // unknown = worse than F
}

function summarize(domain, body) {
  const problems = (body.checks || [])
    .filter((c) => c.status === "fail" || c.status === "warn")
    .map((c) => `${c.id}: ${c.summary}${c.fix ? " Fix: " + c.fix : ""}`);
  return { domain, grade: body.grade, score: body.score, problems, error: null };
}

async function checkDomain(domain, apiUrl, fetchImpl = fetch) {
  const url = `${apiUrl}?domain=${encodeURIComponent(domain)}`;
  try {
    const res = await fetchImpl(url, { headers: { "User-Agent": "emetzor-email-security-action/1.0", Accept: "application/json" } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.grade) {
      return { domain, grade: null, score: null, problems: [], error: body.message || `HTTP ${res.status}` };
    }
    return summarize(domain, body);
  } catch (e) {
    return { domain, grade: null, score: null, problems: [], error: String(e && e.message ? e.message : e) };
  }
}

function evaluate(results, minGrade, failOnError) {
  const limit = gradeRank(minGrade);
  let lowest = null;
  let failed = false;
  for (const r of results) {
    if (r.error) {
      if (failOnError) failed = true;
      continue;
    }
    if (lowest === null || gradeRank(r.grade) > gradeRank(lowest)) lowest = r.grade;
    if (gradeRank(r.grade) > limit) failed = true;
  }
  return { lowest, failed };
}

function markdown(results, minGrade, truncated) {
  const lines = [
    "## Email security check",
    "",
    `Minimum grade: **${minGrade}**`,
    "",
    "| Domain | Grade | Score | Problems |",
    "|---|---|---|---|",
  ];
  for (const r of results) {
    const probs = r.error ? `Error: ${r.error}` : r.problems.join("<br>") || "None";
    lines.push(`| ${r.domain} | ${r.grade || "-"} | ${r.score ?? "-"} | ${probs.replace(/\|/g, "\\|")} |`);
  }
  lines.push("");
  if (truncated) {
    lines.push(`Only the first ${MAX_FREE_DOMAINS} domains were checked (free limit). For hundreds or thousands of domains use the paid bulk checker: ${BULK_URL}`);
    lines.push("");
  }
  lines.push("Checks by [EMETZOR](https://emetzor.com/tools/email-security-check/) using public DNS only.");
  return lines.join("\n") + "\n";
}

function setOutput(name, value, env = process.env) {
  const file = env.GITHUB_OUTPUT;
  if (!file) return;
  const delim = "EOF_" + Math.random().toString(36).slice(2);
  fs.appendFileSync(file, `${name}<<${delim}\n${value}\n${delim}\n`);
}

async function run({ env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const minGrade = (getInput("min-grade", env) || "B").toUpperCase();
  if (!GRADES.includes(minGrade)) throw new Error(`min-grade must be one of ${GRADES.join(", ")}`);
  const failOnError = getInput("fail-on-error", env).toLowerCase() !== "false";
  const apiUrl = getInput("api-url", env) || "https://emetzor.com/api/v1/email-security-check";

  let domains = parseDomains(getInput("domains", env));
  if (domains.length === 0) throw new Error("No domains given. Set the 'domains' input.");
  const truncated = domains.length > MAX_FREE_DOMAINS;
  if (truncated) {
    log(`::warning::${domains.length} domains given; the free API checks the first ${MAX_FREE_DOMAINS}. For bulk use: ${BULK_URL}`);
    domains = domains.slice(0, MAX_FREE_DOMAINS);
  }

  const results = [];
  for (const d of domains) {
    const r = await checkDomain(d, apiUrl, fetchImpl);
    results.push(r);
    log(r.error ? `${d}: error - ${r.error}` : `${d}: grade ${r.grade} (${r.score}/100)`);
    for (const p of r.problems) log(`  - ${p}`);
  }

  const { lowest, failed } = evaluate(results, minGrade, failOnError);
  setOutput("results", JSON.stringify(results), env);
  setOutput("lowest-grade", lowest || "", env);
  setOutput("failed", String(failed), env);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, markdown(results, minGrade, truncated));

  if (failed) log(`::error::Email security below grade ${minGrade} (lowest: ${lowest || "none"}) or a check failed.`);
  return { results, lowest, failed };
}

module.exports = { parseDomains, gradeRank, checkDomain, evaluate, markdown, run, MAX_FREE_DOMAINS };

if (require.main === module) {
  run()
    .then(({ failed }) => { process.exitCode = failed ? 1 : 0; })
    .catch((e) => { console.log(`::error::${e.message}`); process.exitCode = 1; });
}
