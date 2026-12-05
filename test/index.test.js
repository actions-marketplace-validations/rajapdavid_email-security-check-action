"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const a = require("../index.js");

function fakeFetch(map) {
  return async (url) => {
    const d = new URL(url).searchParams.get("domain");
    const v = map[d];
    if (v instanceof Error) throw v;
    if (!v) return { ok: false, status: 400, json: async () => ({ error: "INVALID_INPUT", message: "bad domain" }) };
    return { ok: true, status: 200, json: async () => v };
  };
}

const good = { grade: "A", score: 95, checks: [{ id: "spf", status: "pass", summary: "ok", fix: "" }] };
const weak = { grade: "D", score: 40, checks: [{ id: "dmarc", status: "fail", summary: "No DMARC.", fix: "Add a DMARC record." }] };

test("parseDomains cleans URLs, emails, duplicates", () => {
  assert.deepStrictEqual(
    a.parseDomains("https://Example.com/path, bob@test.org\nexample.com  foo.net.; bar.io:443"),
    ["example.com", "test.org", "foo.net", "bar.io"]
  );
});

test("gradeRank orders grades, unknown is worst", () => {
  assert.ok(a.gradeRank("A") < a.gradeRank("B"));
  assert.ok(a.gradeRank("F") < a.gradeRank(null));
});

test("checkDomain returns problems with fixes", async () => {
  const r = await a.checkDomain("weak.com", "https://x/api", fakeFetch({ "weak.com": weak }));
  assert.strictEqual(r.grade, "D");
  assert.deepStrictEqual(r.problems, ["dmarc: No DMARC. Fix: Add a DMARC record."]);
});

test("checkDomain handles HTTP and network errors", async () => {
  const r1 = await a.checkDomain("nope", "https://x/api", fakeFetch({}));
  assert.strictEqual(r1.error, "bad domain");
  const r2 = await a.checkDomain("down.com", "https://x/api", fakeFetch({ "down.com": new Error("ECONNRESET") }));
  assert.strictEqual(r2.error, "ECONNRESET");
});

test("evaluate respects min grade and fail-on-error", () => {
  const rs = [{ domain: "a", grade: "A" }, { domain: "b", grade: "C" }];
  assert.deepStrictEqual(a.evaluate(rs, "B", true), { lowest: "C", failed: true });
  assert.deepStrictEqual(a.evaluate(rs, "C", true), { lowest: "C", failed: false });
  const withErr = [...rs, { domain: "x", error: "boom" }];
  assert.strictEqual(a.evaluate(withErr, "D", true).failed, true);
  assert.strictEqual(a.evaluate(withErr, "D", false).failed, false);
});

test("run writes outputs and step summary, fails on weak domain", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gha-"));
  const env = {
    INPUT_DOMAINS: "good.com\nweak.com",
    "INPUT_MIN-GRADE": "B",
    "INPUT_FAIL-ON-ERROR": "true",
    GITHUB_OUTPUT: path.join(dir, "out"),
    GITHUB_STEP_SUMMARY: path.join(dir, "sum"),
  };
  const logs = [];
  const r = await a.run({ env, fetchImpl: fakeFetch({ "good.com": good, "weak.com": weak }), log: (m) => logs.push(m) });
  assert.strictEqual(r.failed, true);
  assert.strictEqual(r.lowest, "D");
  const out = fs.readFileSync(env.GITHUB_OUTPUT, "utf8");
  assert.match(out, /lowest-grade<<EOF_\w+\nD\n/);
  assert.match(out, /failed<<EOF_\w+\ntrue\n/);
  assert.match(fs.readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"), /\| weak\.com \| D \| 40 \|/);
  assert.ok(logs.some((l) => l.startsWith("::error::")));
});

test("run caps free usage and points to bulk checker", async () => {
  const many = Array.from({ length: 25 }, (_, i) => `d${i}.com`);
  const map = Object.fromEntries(many.map((d) => [d, good]));
  const logs = [];
  const r = await a.run({ env: { INPUT_DOMAINS: many.join(",") }, fetchImpl: fakeFetch(map), log: (m) => logs.push(m) });
  assert.strictEqual(r.results.length, a.MAX_FREE_DOMAINS);
  assert.strictEqual(r.failed, false);
  assert.ok(logs[0].includes("bulk-email-security-checker"));
});

test("run rejects bad min-grade and empty domains", async () => {
  await assert.rejects(a.run({ env: { INPUT_DOMAINS: "a.com", "INPUT_MIN-GRADE": "Z" }, log: () => {} }), /min-grade/);
  await assert.rejects(a.run({ env: { INPUT_DOMAINS: "  " }, log: () => {} }), /No domains/);
});
