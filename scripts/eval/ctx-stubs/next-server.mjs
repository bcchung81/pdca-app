import { ctx } from "./state.mjs";
export function after(fn) { ctx.jobs.push(Promise.resolve().then(fn).then((r) => ({ kind: "after", result: r }))); }
export class NextResponse extends Response {}
