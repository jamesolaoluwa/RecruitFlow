import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import { CLERK_PROXY_PATH, clerkProxyMiddleware, getClerkProxyHost } from "./middlewares/clerkProxyMiddleware";
import { FlowError } from "./recruitflow/errors";
import { ZodError } from "zod/v4";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
app.use(cors({
  credentials: true,
  origin(origin, callback) {
    const hosts = [process.env.REPLIT_DEV_DOMAIN, process.env.REPLIT_EXPO_DEV_DOMAIN, ...(process.env.REPLIT_DOMAINS ?? "").split(",")].filter(Boolean);
    callback(null, !origin || hosts.some(host => origin === `https://${host}`));
  },
  allowedHeaders: ["Content-Type", "Authorization", "X-Recruitflow-Demo"],
}));
app.use(clerkMiddleware((req) => ({
  publishableKey: publishableKeyFromHost(getClerkProxyHost(req) ?? "", process.env.CLERK_PUBLISHABLE_KEY),
})));
// The first build accepts text/JSON only; private file uploads are deliberately locked.
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof FlowError) { res.status(err.status).json({ error: err.message }); return; }
  if (err instanceof ZodError) { res.status(400).json({ error: "Invalid input. Check required fields, lengths, dates, and permitted values." }); return; }
  if (typeof err === "object" && err !== null && "status" in err && err.status === 413) {
    res.status(413).json({ error: "Text input is too large. Split it into smaller stories." }); return;
  }
  // Do not log request bodies, document contents, session capabilities, or database credentials.
  req.log.error({ errorType: err instanceof Error ? err.name : "UnknownError" }, "RecruitFlow request failed");
  res.status(500).json({ error: "The request could not be completed. Your previously saved work is unchanged." });
});

export default app;
