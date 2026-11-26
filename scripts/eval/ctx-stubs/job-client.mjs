import { ctxDb } from "./db.mjs";
export async function createJobClient() { return ctxDb(); }
