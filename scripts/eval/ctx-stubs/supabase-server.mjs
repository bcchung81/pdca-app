import { ctxDb } from "./db.mjs";
export async function createClient() { return ctxDb(); }
