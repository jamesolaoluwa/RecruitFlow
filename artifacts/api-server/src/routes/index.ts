import { Router, type IRouter } from "express";
import healthRouter from "./health";
import recruitflowRouter from "./recruitflow";

const router: IRouter = Router();

router.use(healthRouter);
router.use(recruitflowRouter);

export default router;
