import { Router, type IRouter, type Request } from "express";
import { getAuth } from "@clerk/express";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  CreateDemoSessionBody, CreateDemoSessionResponse, StartDemoRunBody,
  AdvanceDemoRunParams, AdvanceDemoRunBody, RetryDemoRunParams,
  DeleteDemoStoryParams, DeleteDemoApplicationParams, DeleteDemoInterestParams,
  ActOnDemoDraftParams, ActOnDemoDraftBody,
  ResolveDemoPersonParams, ResolveDemoPersonBody, GetPrivateStatusResponse, ApplyDemoSampleActionBody, CleanupDemoSessionsResponse,
} from "@workspace/api-zod";
import { canSearch, createDiscovery } from "../recruitflow/apollo";
import { sandboxStore } from "../recruitflow/store";
import * as engine from "../recruitflow/engine";
import { applySampleAction, assertSampleActionKeys, rejectPublicFreeText } from "../recruitflow/sample-policy";
import { FlowError } from "../recruitflow/errors";

const router: IRouter = Router();
const base = "/recruitflow/demo";
const demoToken = (req: Request) => req.get("X-Recruitflow-Demo") ?? "";
const sessionCreates = new Map<string, { window: number; count: number }>();

router.use("/recruitflow", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Content-Type-Options", "nosniff");
  next();
});
router.post(`${base}/sessions`, async (req, res): Promise<void> => {
  const input = CreateDemoSessionBody.parse(req.body);
  const ip = req.ip ?? "sandbox";
  const now = Math.floor(Date.now() / 60000);
  if (sessionCreates.size >= 5000) {
    for (const [key, value] of sessionCreates) if (value.window !== now) sessionCreates.delete(key);
    if (sessionCreates.size >= 5000 && !sessionCreates.has(ip)) throw new FlowError(429, "Demo startup traffic is temporarily limited. Try again in a minute.");
  }
  const usage = sessionCreates.get(ip);
  const count = usage?.window === now ? usage.count + 1 : 1;
  if (count > 30) throw new FlowError(429, "Too many fresh demos. Continue your existing session or try again in a minute.");
  sessionCreates.set(ip, { window: now, count });
  res.status(201).json(CreateDemoSessionResponse.parse(await sandboxStore().create(input.failureDemo)));
});
router.get(`${base}/workspace`, async (req, res): Promise<void> => { res.json(await sandboxStore().transact(demoToken(req))); });
router.post(`${base}/runs`, async (req, res): Promise<void> => {
  const { idempotencyKey } = StartDemoRunBody.parse(req.body);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.startRun(s, idempotencyKey)));
});
router.post(`${base}/runs/:id/advance`, async (req, res): Promise<void> => {
  const { id } = AdvanceDemoRunParams.parse(req.params);
  const { cursor, attempt } = AdvanceDemoRunBody.parse(req.body);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.advanceRun(s, id, cursor, attempt)));
});
router.post(`${base}/runs/:id/retry`, async (req, res): Promise<void> => {
  const { id } = RetryDemoRunParams.parse(req.params);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.retryRun(s, id)));
});
router.post(`${base}/sample-actions`, async (req, res): Promise<void> => {
  assertSampleActionKeys(req.body);
  const input = ApplyDemoSampleActionBody.parse(req.body);
  res.json(await sandboxStore().transact(demoToken(req), s => applySampleAction(s, input)));
});
// Retain generic editing engine/client code for private work, but never expose
// unrestricted content writes in the public fictional demo.
router.put(`${base}/profile`, rejectPublicFreeText);
router.post(`${base}/stories`, rejectPublicFreeText);
router.post(`${base}/applications`, rejectPublicFreeText);
router.post(`${base}/interests`, rejectPublicFreeText);
router.put(`${base}/drafts/:id`, rejectPublicFreeText);
router.delete(`${base}/stories/:id`, async (req, res): Promise<void> => {
  const { id } = DeleteDemoStoryParams.parse(req.params);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.deleteStory(s, id)));
});
router.delete(`${base}/applications/:id`, async (req, res): Promise<void> => {
  const { id } = DeleteDemoApplicationParams.parse(req.params);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.deleteApplication(s, id)));
});
router.delete(`${base}/interests/:id`, async (req, res): Promise<void> => {
  const { id } = DeleteDemoInterestParams.parse(req.params);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.deleteInterest(s, id)));
});
router.post(`${base}/drafts/:id/action`, async (req, res): Promise<void> => {
  const { id } = ActOnDemoDraftParams.parse(req.params);
  const input = ActOnDemoDraftBody.parse(req.body);
  res.json(await sandboxStore().transact(demoToken(req), s => engine.actOnDraft(s, id, input)));
});
router.post(`${base}/people/:id/resolve`, async (req, res): Promise<void> => {
  const { id } = ResolveDemoPersonParams.parse(req.params);
  const { confirmed } = ResolveDemoPersonBody.parse(req.body);
  if (confirmed) throw new FlowError(403, "Conflicting sample identities stay on hold. Public reviewers cannot override uncertain source evidence.");
  res.json(await sandboxStore().transact(demoToken(req), s => engine.resolvePerson(s, id, false)));
});
// An external scheduler can call this after secure setup. No in-process timer.
router.post(`${base}/maintenance`, async (req, res): Promise<void> => {
  const secret = process.env.RECRUITFLOW_DEMO_CLEANUP_SECRET;
  const supplied = req.get("Authorization") ?? "";
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || !timingSafeEqual(hash(supplied), hash(`Bearer ${secret}`))) throw new FlowError(401, "Maintenance authorization required.");
  res.json(CleanupDemoSessionsResponse.parse({ expiredSessionsDeleted: await sandboxStore().cleanup() }));
});

router.use("/recruitflow/private", (req, _res, next) => {
  if (!getAuth(req).userId) throw new FlowError(401, "The separate private workspace requires authentication and is not enabled in the public demo.");
  next();
});
const discovery = createDiscovery(fetch);
const apolloConfig = () => ({
  APOLLO_API_KEY: process.env.APOLLO_API_KEY,
  RECRUITFLOW_APOLLO_USER_ID: process.env.RECRUITFLOW_APOLLO_USER_ID,
});
router.post("/recruitflow/private/recommendations", async (req, res): Promise<void> => {
  if (!req.is("application/json")) throw new FlowError(415, "Send a JSON request.");
  res.json(await discovery(getAuth(req).userId, apolloConfig(), req.body));
});
router.get("/recruitflow/private/status", (req, res) => {
  res.json(GetPrivateStatusResponse.parse({
    discoveryEnabled: canSearch(getAuth(req).userId, apolloConfig()),
    authenticated: true, runtimeReady: false, uploadsEnabled: false, sendingEnabled: false,
    reason: "Private storage, uploads and sending remain disabled.",
  }));
});
router.use("/recruitflow/private", () => { throw new FlowError(503, "Private data access and uploads are disabled. No private data was read or saved."); });
export default router;
