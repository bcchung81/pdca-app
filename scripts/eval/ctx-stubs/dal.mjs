// 사용자 자리: CTX_USER_ID 프로필(로그인하지 않음 — 프로필 읽기만)
import { atLeast } from "pdca-root:/lib/auth/access.ts";
import { ctxDb } from "./db.mjs";
export { ROLE_LABEL } from "pdca-root:/lib/auth/access.ts";
const id = process.env.CTX_USER_ID;
if (!id) throw new Error("CTX_USER_ID 필요");
const { data: p, error } = await ctxDb().from("profiles").select("id, email, display_name, role, active, team:teams(id, name, hq)").eq("id", id).maybeSingle();
if (error || !p) throw new Error(`프로필 없음 ${error?.message ?? ""}`);
const team = Array.isArray(p.team) ? p.team[0] : p.team;
const me = { id: p.id, email: p.email ?? "", displayName: p.display_name, role: p.role, active: p.active, team: team ? { id: team.id, name: team.name, hq: team.hq } : null };
export const getCurrentUser = async () => me;
export async function requireUser() { if (!me.active) throw new Error("사용 중지 계정"); return me; }
export async function requireRole(roles) { return roles.includes(me.role) ? me : null; }
export async function requireAtLeast(min) { return atLeast(me.role, min) ? me : null; }
