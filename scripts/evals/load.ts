// 평가구분 지표 적재(기관장평가·동반성장) — 회신 엑셀 또는 적재 JSON → eval_units·eval_kind_settings·eval_unit_settings·eval_unit_cards.
// **운영 DB에 씀 — 드라이런·승인 뒤 --write.** 운영 관리 명령이라 DB_TARGET 보호(guardProduction) 대상이 아님(핸드오프 §4.4).
//
//   pnpm evals:load <회신.xlsx | 적재.json> [--kind 동반성장] [--overrides <덮어쓰기.json>] [--emit-actuals <폴더>] [--no-findings] [--dry-run | --diff | --write] [--force]
//     기본(--dry-run): 접속하지 않음 — 건수·자체 검산·건너뜀·경고만
//     --diff: DB를 읽기만(select) 해서 바꿀 행·차이 줄을 보임
//     --write: 서비스 키로 씀(upsert — 다시 돌려도 같음). 오류가 하나라도 있으면 쓰지 않음
//     --force: 화면에서 고친 칸도 파일 값으로 덮음 — 지표 쪽수·지침·평가내용별 대주제·착안사항·쪽, 평가구분 지침·판형·원문 칸(실적 기간·기한 등).
//              없으면 DB 값이 파일과 다른 그 칸은 지키고 「화면 수정이라 건너뜀」 줄로 보임(--diff·--write). 평가내용별 사업명·메모 item_notes는 회신에 칸이 없어 늘 지금 값
//     --emit-actuals: 붙임4 실적표를 지표별 마크다운 두 개('25 실적 · '26 목표)로 그 폴더에 씀(DB와 무관)
//     --no-findings: 평가의견(붙임8)을 싣지 않음 — 지표 설정 findings·평가구분 meta.findings가 빈 배열(이미 실린 것도 빈 배열로 바뀜). 기본은 실음
//   덮어쓰기를 합친 뒤 사업 방식(itemMode project) 지표의 ◇ 한 줄을 평가내용마다 넣음(spreadProjectPoints)
//
// 순수 로직은 lib/evals/load.ts(검증·계획)·reply-xlsx.ts(엑셀 변환)·page-format.ts(판형). 형식은 docs/design/evals.md §5.
// 필요한 환경변수(--diff·--write만): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { blocksToChunks, parse } from "kordoc";
import { loadKordocChunks } from "../../lib/knowledge/source.ts";
import { type EvalKind, isEvalKind } from "../../lib/evals/kinds.ts";
import { type DbEvalState, type EvalLoad, EvalLoadSchema, type LoadIssue, type LoadPlan, checkLoad, emitActuals, mergeOverrides, planLoad, spreadProjectPoints, withoutFindings } from "../../lib/evals/load.ts";
import { readPageFormat, volumeScale } from "../../lib/evals/page-format.ts";
import { ReplyFormatError, replyToLoad } from "../../lib/evals/reply-xlsx.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const VALUE_FLAGS = ["--kind", "--overrides", "--emit-actuals"];
const value = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
function usage(message: string): never {
  console.error(message);
  console.error("사용법: pnpm evals:load <회신.xlsx | 적재.json> [--kind 동반성장] [--overrides <덮어쓰기.json>] [--emit-actuals <폴더>] [--no-findings] [--dry-run | --diff | --write] [--force]");
  process.exit(1);
}

const file = argv.find((a, i) => !a.startsWith("--") && (i === 0 || !VALUE_FLAGS.includes(argv[i - 1])));
if (!file) usage("파일 경로가 없습니다.");
const kindArg = value("--kind");
if (kindArg !== undefined && !isEvalKind(kindArg)) usage(`--kind는 기관장평가·동반성장 중 하나입니다: ${kindArg}`);
const kind = kindArg as EvalKind | undefined;
const modes = ["--dry-run", "--diff", "--write"].filter(flag);
if (modes.length > 1) usage(`${modes.join("·")}는 함께 쓸 수 없습니다.`);
const mode = (modes[0] ?? "--dry-run").slice(2) as "dry-run" | "diff" | "write";
const force = flag("--force");
const noFindings = flag("--no-findings");
let spreadIds: string[] = [];

// 1) 읽기 — xlsx는 kordoc → 회신 변환, json은 그대로
const issues: LoadIssue[] = [];
let json: EvalLoad;
const ext = extname(file!).toLowerCase();
try {
  if (ext === ".xlsx") {
    const res = await parse(readFileSync(file!), { images: false });
    if (!res.success) usage(`엑셀을 읽지 못했습니다(${res.code ?? "형식 오류"}).`);
    const out = replyToLoad(loadKordocChunks(blocksToChunks(res.blocks)), { kind });
    json = out.json;
    issues.push(...out.issues);
  } else if (ext === ".json") {
    json = EvalLoadSchema.parse(JSON.parse(readFileSync(file!, "utf8")));
    if (kind) {
      json = {
        ...json,
        kinds: json.kinds.filter((k) => k.kind === kind),
        units: json.units.filter((u) => u.kind === kind),
        skippedUnits: json.skippedUnits.filter((s) => s.kind === kind),
        findings: json.findings.filter((f) => f.kind === kind),
        actuals: json.actuals.filter((a) => a.kind === kind),
        materials: json.materials.filter((m) => m.kind === null || m.kind === kind),
        managers: json.managers.filter((m) => m.kinds.includes(kind)),
      };
    }
  } else usage(`.xlsx 또는 .json 파일이어야 합니다: ${basename(file!)}`);
  const ov = value("--overrides");
  if (ov) json = mergeOverrides(json!, JSON.parse(readFileSync(ov, "utf8")));
  const sp = spreadProjectPoints(json!);
  json = sp.json;
  spreadIds = sp.spread;
  if (noFindings) json = withoutFindings(json);
  json = EvalLoadSchema.parse(json!);
} catch (e) {
  if (e instanceof ReplyFormatError) console.error(`멈춤(양식): ${e.message}`);
  else console.error(`멈춤: ${(e as Error).message}`);
  process.exit(1);
}
issues.push(...checkLoad(json));

// 2) 요약(값·원문은 찍지 않고 건수·쪽·id만)
console.log(`파일 ${basename(file!)} · ${kind ? `평가구분 ${kind}` : "평가구분 전부"} · ${mode === "dry-run" ? "--dry-run(접속 안 함)" : mode === "diff" ? "--diff(읽기만)" : "--write"}${force ? " · --force" : ""}${noFindings ? " · --no-findings(평가의견 안 실음)" : ""}`);
for (const k of json.kinds) {
  const units = json.units.filter((u) => u.kind === k.kind);
  const skipped = json.skippedUnits.filter((s) => s.kind === k.kind);
  const fnd = json.findings.filter((f) => f.kind === k.kind);
  const add = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 1000) / 1000;
  console.log(
    `평가구분 ${k.kind}: 작성 대상 지표 ${units.length} · 평가내용 ${add(units.map((u) => u.evals.length))} · 할당 ${add(units.map((u) => u.pagesAssigned))}쪽(본문 ${add(units.map((u) => u.pages))}쪽)` +
      ` · 건너뜀 ${skipped.length} · 평가의견 ${fnd.length}줄(공통 ${fnd.filter((f) => f.unit === null).length}) · 실적표 ${json.actuals.filter((a) => a.kind === k.kind).length}줄 · 참고 과제 ${add(units.map((u) => u.cards.length))}건`,
  );
  const pf = readPageFormat(k.pageFormat);
  console.log(`  판형: ${pf.paper ? `${pf.paper.name ?? ""} ${pf.paper.widthMm}×${pf.paper.heightMm}mm` : "없음"}${pf.margins ? " · 여백 있음" : ""}${pf.body?.pt ? ` · 본문 ${pf.body.pt}pt` : ""} · 분량 환산 ${volumeScale(pf)}${pf.volumeScale !== undefined ? "(명시값)" : ""}`);
  for (const u of units) console.log(`  ${u.id} ${u.pages}쪽 · 평가내용 ${u.evals.length}(착안사항 ${u.evals.map((e) => e.points.length).join("·")}) · ${u.type}${u.priority ? " · 우선" : ""}${u.itemMode === "project" ? " · 평가내용=사업" : ""}${u.planSubject ? " · 계획이 평가 대상" : ""}`);
  for (const s of skipped) console.log(`  건너뜀 ${s.id} — ${s.reason}`);
}
for (const id of spreadIds) console.log(`  ${id}: 사업 방식 — 지표정의 평가기준(◇ 1줄)을 평가내용마다 착안사항으로 넣음`);
const byType = new Map<string, number>();
for (const m of json.materials) byType.set(m.type ? "①②③④⑤⑥⑦"[m.type - 1] : "?", (byType.get(m.type ? "①②③④⑤⑥⑦"[m.type - 1] : "?") ?? 0) + 1);
console.log(`대조용: 자료 목록 ${json.materials.length}줄(${[...byType].map(([t, n]) => `${t} ${n}`).join(" · ") || "없음"}) · 평가담당 명단 ${json.managers.length}줄(DB에 넣지 않음)`);
const errors = issues.filter((x) => x.level === "error");
for (const x of issues.filter((x) => x.level === "warn")) console.log(`  ※ ${x.where}: ${x.message}`);
for (const x of errors) console.error(`  ✖ ${x.where}: ${x.message}`);

// 3) 실적표 내보내기(DB와 무관)
const emitDir = value("--emit-actuals");
if (emitDir) {
  mkdirSync(emitDir, { recursive: true });
  const files = emitActuals(json);
  for (const f of files) writeFileSync(join(emitDir, f.fileName), f.text);
  console.log(`실적표 ${files.length}개를 ${emitDir}에 씀(${files.filter((f) => f.materialType === 1).length}개 '25 실적 · ${files.filter((f) => f.materialType === 3).length}개 '26 목표)`);
}

if (errors.length) {
  console.error(`멈춤: 오류 ${errors.length}건 — 고친 뒤 다시 돌리세요(DB에는 아무것도 하지 않음).`);
  process.exit(1);
}
if (mode === "dry-run") {
  console.log("드라이런이라 여기서 끝냅니다. DB와의 차이는 --diff, 쓰기는 승인 뒤 --write.");
  process.exit(0);
}

// 4) DB 읽기(--diff·--write)
const { createAdminClient } = await import("../../lib/supabase/admin.ts");
const db = createAdminClient();
const host = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host;
  } catch {
    return "(알 수 없음)";
  }
})();
console.log(`DB ${host}`);
const tracks = json.kinds.map((k) => k.kind);
const must = <T>(what: string, r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) {
    console.error(`DB 읽기 실패(${what}): ${r.error.message} — 마이그레이션(eval_kind_settings·eval_unit_settings·eval_unit_cards)이 올라갔는지 확인하세요.`);
    process.exit(1);
  }
  return r.data as T;
};
const [units, kindSettings, unitSettings, unitCards, cards] = await Promise.all([
  db.from("eval_units").select("id, track, name, name_2025, sort, card_group").in("track", tracks),
  db.from("eval_kind_settings").select("kind, year, guide, page_format, meta").eq("year", json.year).in("kind", tracks),
  db.from("eval_unit_settings").select("eval_unit_id, year, pages, parts, evals, guide, item_notes, findings, meta, sort, active").eq("year", json.year),
  db.from("eval_unit_cards").select("eval_unit_id, year, card_id, eval_no").eq("year", json.year),
  db.from("cards").select("id").eq("status", "active"),
]);
const state: DbEvalState = {
  units: must("eval_units", units),
  kindSettings: must("eval_kind_settings", kindSettings),
  // numeric 칸은 글로 올 수 있어 숫자로 맞춤(같은 값을 「바뀜」으로 세지 않게)
  unitSettings: must<DbEvalState["unitSettings"]>("eval_unit_settings", unitSettings).map((r) => ({ ...r, pages: r.pages === null ? null : Number(r.pages) })),
  unitCards: must("eval_unit_cards", unitCards),
  activeCards: must<Array<{ id: string }>>("cards", cards).map((c) => c.id),
};
const plan: LoadPlan = planLoad(json, state, { force });
for (const l of plan.lines) console.log(`  ${l}`);
console.log(`계획: 지표 ${plan.units.length} · 평가구분 설정 ${plan.kindSettings.length} · 지표 설정 ${plan.unitSettings.length}(끔 ${plan.deactivate.length}) · 매칭 후보 ${plan.unitCards.length} · 뺀 참고 과제 ${plan.droppedCards.length} · 지킨 화면 값 ${plan.kept.length}`);
if (mode === "diff") {
  console.log("--diff라 쓰지 않습니다. 쓰기는 승인 뒤 --write.");
  process.exit(0);
}

// 5) 쓰기 — 지표 → 평가구분 설정 → 지표 설정 → 매칭 후보(FK 순서). 실패하면 거기서 멈춤(upsert라 다시 돌리면 이어짐)
const step = async (what: string, rows: unknown[], run: () => PromiseLike<{ error: { message: string } | null }>) => {
  if (!rows.length) return;
  const { error } = await run();
  if (error) {
    console.error(`쓰기 실패(${what}): ${error.message} — 앞 단계까지는 반영됨. 고친 뒤 다시 돌리면 이어서 맞춥니다.`);
    process.exit(1);
  }
  console.log(`  씀 ${what} ${rows.length}행`);
};
await step("eval_units", plan.units, () => db.from("eval_units").upsert(plan.units, { onConflict: "id" }));
await step("eval_kind_settings", plan.kindSettings, () => db.from("eval_kind_settings").upsert(plan.kindSettings, { onConflict: "kind,year" }));
await step("eval_unit_settings", plan.unitSettings, () => db.from("eval_unit_settings").upsert(plan.unitSettings, { onConflict: "eval_unit_id,year" }));
await step("eval_unit_cards", plan.unitCards, () => db.from("eval_unit_cards").insert(plan.unitCards));
console.log("끝. 다시 --diff로 돌리면 바꿀 행이 0이어야 합니다.");
