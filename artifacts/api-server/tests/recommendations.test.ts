import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMatcher } from "../src/recruitflow/recommendations";
import { advanceRun, createSandbox, saveApplication } from "../src/recruitflow/engine";
import { createDiscovery } from "../src/recruitflow/apollo";

const job = { company: "Example", domain: "example.com", date: "2026-10-01", role: "Software Engineer", team: "Payments", product: "Wallet" };
const active = { ...job, status: "applied" };
const engineer = { company: "Example", title: "Senior Software Engineer" };
const body = { applications: [job], titles: ["Engineer", "Recruiter"] };
const owner = "test-owner";
const config = { RECRUITFLOW_APOLLO_USER_ID: owner, APOLLO_API_KEY: "test" };
const row = { id: "one", first_name: "Test", last_name_obfuscated: "Sa***e", title: "Software Engineer, Payments", organization: { name: "Example" } };

test("specific evidence beats a newer generic role at the same company, independently of input order", () => {
  const other = { ...active, date: "2026-10-20", role: "Designer", team: "Mobile", product: "Checkout" };
  for (const jobs of [[active, other], [other, active]]) {
    const match = buildMatcher(jobs);
    const best = match({ ...engineer, team: "Payments", skill: "Wallet" });
    assert.match(best.matchReason, /Software Engineer at Example.*similar job title.*Payments.*Wallet/);
    assert.ok(best.score > match(engineer).score);
    assert.match(match({ ...engineer, title: "Recruiter" }).matchReason, /Designer.*2026-10-20.*same company only/);
  }
});

test("recency breaks ties, interests rank below active jobs and closed applications give no boost", () => {
  const match = buildMatcher([active, { ...active, company: "New", status: "interviewing", date: "2026-10-10" },
    { ...active, company: "Old", status: "withdrawn" }, { ...active, company: "Other", status: "rejected" }],
    [{ company: "Saved", team: "Payments", product: "Wallet" }]);
  assert.ok(match({ ...engineer, company: " new " }).score > match(engineer).score);
  assert.ok(match(engineer).score > match({ ...engineer, company: "Saved", team: "Payments", skill: "Wallet" }).score);
  for (const company of ["Old", "Other", "Unknown"]) assert.equal(match({ ...engineer, company }).score, 0);
});

test("product-only and team-only evidence helps, partial words do not", () => {
  const match = buildMatcher([{ ...active, product: "AI" }]);
  const base = match({ ...engineer, title: "Retail recruiter" });
  assert.match(base.matchReason, /same company only/);
  for (const term of ["AI", "Payments"]) assert.ok(match({ ...engineer, title: term + " recruiter" }).score > base.score);
});

test("the demo selects by score and excludes a withdrawn company from a fresh queue", () => {
  const state = createSandbox();
  const app = state.workspace.applications[0];
  saveApplication(state, { ...app, status: "withdrawn", expectedVersion: app.version });
  const run = state.workspace.runs[0];
  for (let i = 0; i < 30 && run.status === "running"; i++) advanceRun(state, run.id, run.cursor, run.attempt);
  const people = run.personIds.map(id => state.workspace.people.find(p => p.id === id)!);
  assert.equal(people.length, 3);
  assert.ok(people.every(p => p.company !== app.company));
  assert.equal(people[0].name, "Jordan Ellis");
  assert.match(people[0].matchReason, /Frontend Engineer at Cedar Health.*Patient experience/);
  assert.match(people.find(p => p.name === "Nina Patel")!.matchReason, /product keyword “Care navigation”/);
});

test("missing keys, non-owners and invalid requests never call Apollo", async () => {
  let calls = 0;
  const search = createDiscovery(async () => { calls++; return Response.json({ people: [] }); });
  for (const id of [null, "", "other"]) await assert.rejects(search(id, config, body), { status: 403 });
  await assert.rejects(search(owner, {}, body), { status: 403 });
  await assert.rejects(search(owner, { ...config, APOLLO_API_KEY: " " }, body), { status: 403 });
  for (const invalid of [{ ...body, titles: [] }, { ...body, privateNote: "do not send" },
    { ...body, applications: [{ ...job, domain: "https://example.com" }] },
    { ...body, applications: [{ ...job, date: "2026-02-31" }] }]) {
    await assert.rejects(search(owner, config, invalid), { status: 400 });
  }
  assert.equal(calls, 0);
});

test("one scoped POST, no private context, filtered current employers, unique and ranked with no raw contact data", async () => {
  let calls = 0;
  const search = createDiscovery(async (input, init) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, "https://api.apollo.io/api/v1/mixed_people/api_search");
    assert.deepEqual([...url.searchParams], [["q_organization_domains_list[]", "example.com"],
      ["person_titles[]", "Engineer"], ["person_titles[]", "Recruiter"], ["page", "1"], ["per_page", "100"]]);
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.body, undefined);
    assert.equal(new Headers(init?.headers).get("x-api-key"), "test");
    return Response.json({ people: [
      { ...row, id: "two", title: "Recruiter" }, { ...row, email: "private" }, row,
      { ...row, id: "past", organization: { name: "Elsewhere" } }, { ...row, id: "unknown", title: null },
    ] });
  }, () => 1000);
  const result = await search(owner, config, { ...body, applications: [job, job] });
  assert.deepEqual(result.map(r => r.id), ["one", "two"]);
  assert.equal(result[0].name, "Test Sa***e");
  assert.ok(!("email" in result[0]));
  await assert.rejects(search(owner, config, body), { status: 429 });
  assert.equal(calls, 1);
});

test("discovery returns an empty list or at most ten people", async () => {
  for (const n of [0, 13]) {
    const search = createDiscovery(async () => Response.json({ people: Array.from({ length: n }, (_, i) => ({ ...row, id: String(i) })) }));
    assert.equal((await search(owner, config, body)).length, Math.min(10, n));
  }
});

test("provider errors never echo provider text or retry", async () => {
  for (const status of [401, 403, 429, 500, 200, 0]) {
    let calls = 0;
    const search = createDiscovery(async () => {
      calls++;
      if (status === 0) throw new Error("sensitive");
      return new Response("sensitive", { status });
    });
    await assert.rejects(search(owner, config, body), (error: any) =>
      error.status === ([403, 429].includes(status) ? status : 502) && !error.message.includes("sensitive"));
    assert.equal(calls, 1);
  }
});
