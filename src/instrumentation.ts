import { assertProductionSafeEnv } from "./lib/production-guard";

export async function register() {
  assertProductionSafeEnv(process.env);
}
