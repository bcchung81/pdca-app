// 캡처 계획(pnpm e2e:shots의 인자) 읽기·검증·쓰기 미리보기 — 순수 모듈(DB·브라우저·환경변수 없음).
// 계약: data/manual/dept-user/shots-plan-contract.md. 직접 실행하면 검증만 합니다: node scripts/e2e/shot-plan.mjs <계획.json | @경로>
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EVAL_E2E_UNITS, EVAL_SHOT_MANAGER_KIND, VIEWS } from "./eval-plan.mjs";

export const WHO = ["anon", "dept", "pmo", "admin", "evalmgr"];
export const BADGES = ["tl", "tr", "bl", "br"];
/** 시험 계정(도구가 만들고 끝에 지움) — 이메일은 모두 pdca-shot- 로 시작(정리·남은 것 확인의 열쇠) */
export const SHOT_USERS = {
  dept: { email: "pdca-shot-dept@kca.kr", role: "dept_user" },
  pmo: { email: "pdca-shot-pmo@kca.kr", role: "pmo" },
  admin: { email: "pdca-shot-admin@kca.kr", role: "admin" },
  // 평가담당(동반성장) — 계획에 evals: true가 있을 때만 씀(부서 담당자 + 팀 + 평가담당 행)
  evalmgr: { email: "pdca-shot-evalmgr@kca.kr", role: "dept_user" },
};
// 이 이름이 든 클릭은 데이터를 바꾸거나 메일·AI를 일으키므로 계획에서 거부(계약 §4). 「초안 열기」는 허용.
// 「확인했습니다」(점검 확인)·「다른 모양」(AI 미리보기)·「자료 반영 고치기」·「…만들기」(AI 요청)·「다시 받기」(메일)·「…지우기」·「…바꾸기」·「…줄이기」·「되돌리기」도 거부,
// 이름이 「요청」으로 끝나는 보내기 단추(「실적 반영 요청」·「구성안 다시 만들기 요청」 등)도 거부
export const FORBIDDEN_CLICKS = [
  "확정", "카드에 반영", "로그인 메일 받기", "구성안 다시 만들기", "구성안 만들기", "구성안대로 집필", "승인하고 집필",
  "초안 쓰기", "실적 저장", "삭제", "저장", "보내기", "올리기", "제출", "승인", "AI 수정 요청", "요청 보내기",
  "확인했습니다", "다른 모양", "자료 반영 고치기", "만들기", "다시 받기", "지우기", "바꾸기", "줄이기", "되돌리기",
];
/** 금지어가 들었어도 이름이 정확히 이것이면 허용(확인 창만 엶 — 창 안의 「확정」은 계속 금지) */
export const CLICK_ALLOW = ["확정(원장 반영)"];
/**
 * 영상 녹화 모드(계획 video)의 클릭 허용 목록: 클릭 단계에 "allow": "<사유 키>"를 붙이면 이름이 정확히 names 중 하나이고
 * 그 단추가 within 안에 있을 때만 통과(실행 때도 같은 검사). 그 밖의 클릭은 금지어 규칙 그대로.
 * writes: 실행하면 운영 DB에 생기는 것(ai = ai_requests·ai_results, version = 작성본 card_versions — 끝 정리가 시험 계정 작성 행으로 지움)
 */
export const VIDEO_ALLOW = {
  "assist-send": { names: ["실적 반영 요청", "질문 보내기"], within: '[aria-label="AI 작성지원"]', writes: "ai", note: "AI 작성지원 보내기(실제 AI 호출)" },
  "assist-apply": { names: ["카드에 반영"], within: '[aria-label="AI 작성지원"]', writes: "version", note: "답의 「카드에 반영」(작성본에 저장, 확정 안 함)" },
  "shape-open": { names: ["다른 모양"], within: '[aria-label="고른 글"]', note: "경평 초안 도구줄 「다른 모양」(오른쪽 패널만 엶, 저장 안 함)" },
  "confirm-open": { names: ["확정(원장 반영)"], note: "작성본 막대 「확정(원장 반영)」(확인 창만 엶 — 같은 장면 뒤에 확인 창 「취소」 클릭 필수)" },
  // 「다른 모양으로」 패널의 미리보기 만들기(previewBlockShapes — AI 호출, 저장 안 함). 단추 글은 「안 만들기 · 1~2분」처럼 뒤에 예상 시간이 붙어 앞부분(prefix)으로 맞춤
  "shape-preview": { names: ["안 만들기"], prefix: true, within: '[aria-label="다른 모양으로"]', writes: "ai", note: "「다른 모양으로」 패널 「안 만들기」(2~3안 미리보기 — AI 호출, 저장 안 함)" },
};
/** 허용 목록 단추를 실행 때 찾는 이름: 정확히 같은 글, prefix면 「이름」 또는 「이름 · …」 */
export const allowNamePattern = (entry, name) => (entry.prefix ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( · .*)?$`) : name);
/** 어떤 경우에도(allow로도) 못 누르는 클릭: exact는 이름이 같을 때, includes는 이름에 들었을 때 */
export const NEVER_CLICKS = {
  exact: ["확정", "확정 취소"],
  includes: ["확인했습니다", "구성안 만들기", "구성안 다시 만들기", "승인하고 집필", "구성안대로 집필", "자료 반영 고치기", "다른 모양으로", "모양으로 바꾸기", "로그인 메일 받기", "다시 받기", "지우기", "삭제"],
};
/** 이름이 NEVER_CLICKS에 걸리면 그 말, 아니면 null */
export function neverClick(name) {
  const s = String(name).trim();
  return NEVER_CLICKS.exact.find((w) => s === w) ?? NEVER_CLICKS.includes.find((w) => s.includes(w)) ?? null;
}
/** 영상 모드 녹화 조건: 창(CSS px)·배율(프레임 = 창 × 배율)·프레임 수·대기 구간 압축 기본 상한 */
export const VIDEO_VIEWPORT = { width: 1440, height: 900 };
export const VIDEO_SCALE = 2;
export const VIDEO_FPS = 30;
export const VIDEO_WAIT_MAX_MS = 3000;
/** 영상 모드에서만 쓰는 단계 */
export const VIDEO_STEPS = ["at", "mark", "unmark", "hover", "fakeClick", "waitAi", "scroll"];
/** 나레이션이 없어 문장 기준 at을 풀 수 없을 때의 오류 머리(--plan-only·--no-voice는 경고로) */
export const NO_VOICE = "나레이션 없음";
/**
 * at 값 → 장면 시각(초). 숫자는 그대로, { s, plus }는 그 장면 나레이션 s번째 문장 start(ms) + plus초.
 * sentences = 나레이션 파일(<video.voice>/<장면>.json)의 sentences([{ i, start, end }]) — 없거나 그 문장이 없으면 null
 */
export function resolveAt(v, sentences) {
  if (typeof v === "number") return v;
  const sen = sentences?.find((x) => x.i === v?.s) ?? sentences?.[v?.s - 1];
  return sen && Number.isFinite(sen.start) ? Math.max(0, sen.start / 1000 + (v.plus ?? 0)) : null;
}
/** 클릭 단계의 단추 이름(글이면 그 글, role 대상이면 name) — 허용 목록 대조용 */
const clickName = (v) => (typeof v === "string" ? v.trim() : isObj(v) && typeof v.name === "string" ? v.name.trim() : null);

/** 카드에 적힌 담당자·팀장 이름에 붙는 맨 끝 직함(긴 것부터 맞춤) */
export const TITLES = ["본부장", "팀장", "부장", "차장", "과장", "대리", "사원", "주임", "선임", "책임", "수석", "연구원", "주무관"];
/** 카드 속 이름용 가상 이름(프로필용 PSEUDO와 겹치지 않음 — shots.mjs의 PSEUDO 참고) */
export const CARD_PSEUDO = ["송도윤", "문하윤", "신예준", "류서진", "고은채"];
const TITLE_RE = new RegExp(`\\s*(${[...TITLES].sort((a, b) => b.length - a.length).join("|")})$`);

/**
 * 카드 칸 값(예: 「가나다 팀장」, 「가나다 팀장 / 라마바 과장」)에서 가림 쌍을 만듦. alias = 가상 이름(글) 또는 이름 → 가상 이름 함수.
 * 사람마다 [값 전체 → 가상 이름+직함], [이름 → 가상 이름], [공백 뺀 이름 → 가상 이름]. 이름(공백 뺀 것)이 한글 2~4자일 때만. 같은 쌍은 한 번만
 */
export function personMaskPairs(value, alias) {
  const out = [], seen = new Set();
  const add = (a, b) => { if (a && a !== b && !seen.has(a)) { seen.add(a); out.push([a, b]); } };
  for (const raw of String(value ?? "").split(/[/,]/)) {
    const whole = raw.trim().replace(/\s+/g, " ");
    const m = TITLE_RE.exec(whole);
    const title = m ? m[1] : "";
    const name = (m ? whole.slice(0, m.index) : whole).trim();
    const flat = name.replace(/\s+/g, "");
    if (!/^[가-힣]{2,4}$/.test(flat)) continue;
    const al = typeof alias === "function" ? alias(flat) : alias;
    add(whole, al + (title ? ` ${title}` : ""));
    add(name, al);
    add(flat, al);
  }
  return out;
}

/** 화면별 창 크기 옵션 검사 */
function checkViewport(v, at) {
  if (!isObj(v)) return [`${at}: viewport는 { width, height } 객체여야 합니다`];
  const errs = [];
  for (const k of ["width", "height"]) if (!(Number.isInteger(v[k]) && v[k] > 0)) errs.push(`${at}: ${k}는 양의 정수여야 합니다`);
  for (const k of Object.keys(v)) if (k !== "width" && k !== "height") errs.push(`${at}: 알 수 없는 키 「${k}」`);
  return errs;
}

const TARGET_KEYS = ["role", "text", "label", "title", "placeholder", "css"];
/** path·steps 안의 {{uid:평가단위:과제번호}} */
export const UID_RE = /\{\{uid:([^:}]+):([^}]+)\}\}/g;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** 인자를 계획 객체로. `@경로`는 파일, `{`·`[`로 시작하면 JSON 문자열. 옛 배열 형식은 {shots}로 정규화 */
export function loadPlan(arg) {
  let text = String(arg ?? "").trim();
  if (text.startsWith("@")) text = readFileSync(text.slice(1), "utf8").trim();
  if (!text.startsWith("{") && !text.startsWith("[")) throw new Error("계획은 @파일경로 또는 JSON({…} / […])이어야 합니다");
  const v = JSON.parse(text);
  return Array.isArray(v) ? { shots: v } : v;
}

/** 클릭 이름에 금지어가 있으면 그 금지어, 없으면 null. CLICK_ALLOW와 정확히 같은 이름만 예외 */
export function forbiddenClick(name) {
  const s = String(name).trim();
  if (CLICK_ALLOW.includes(s)) return null;
  return FORBIDDEN_CLICKS.find((w) => s.includes(w)) ?? (/요청$/.test(s) ? "…요청" : null);
}

/** 점검월·작성 기간 모양(YYYY-MM) */
export const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** seedInspection.card 「평가단위:과제번호」 → [평가단위, 과제번호] (모양이 틀리면 null) */
export function parseCardRef(s) {
  const m = /^([^:\s]+):([^:\s]+)$/.exec(String(s ?? ""));
  return m ? [m[1], m[2]] : null;
}
const refKey = (unit, no) => `${unit}:${no}`;
/** 글 속 {{uid:평가단위:과제번호}}들 → 「평가단위:과제번호」 목록 */
const uidRefs = (v) => [...JSON.stringify(v ?? "").matchAll(UID_RE)].map((m) => refKey(m[1], m[2]));
/** 데이터를 쓰는 단계(upload·seedInspection·seedAiJob·type) */
export const WRITE_STEPS = ["upload", "seedInspection", "seedAiJob", "type"];
/** seedAiJob이 허용하는 작업 종류(경평 초안 묶음 — lib/ai/jobs.ts JOB_KINDS의 열쇠·feature와 같은 값, 시험이 대조) */
// 계약(seedAiJob): 행은 장면의 goto 뒤 단계로 들어가므로 「심는 장면 → 같은 주소를 다시 여는 다음 장면」 순서로 씀(다음 장면이 행을 읽음)
export const AI_JOB_KINDS = { plan: "report_section", revise: "report_section", draft: "report_section" };
/** seedAiJob.phase 허용값(lib/ai/request-phase.ts AI_PHASES와 같은 목록) */
export const AI_JOB_PHASES = ["first_saved"];
/** seedAiJob.unit 모양(평가구분 지표 id — lib/evals/subject.ts UNIT_MODE) */
export const AI_JOB_UNIT_RE = /^(CE|SG)-[0-9]+$/;
const stepsOf = (shot) => (Array.isArray(shot?.[3]?.steps) ? shot[3].steps.filter(isObj) : []);

/** 대상 모양 검사. 오류 문자열 배열 */
function checkTarget(t, at, { click = false } = {}) {
  if (!isObj(t)) return [`${at}: 대상은 객체여야 합니다`];
  const keys = TARGET_KEYS.filter((k) => k in t);
  if (keys.length !== 1) return [`${at}: 대상은 ${TARGET_KEYS.join("·")} 중 하나만 가져야 합니다`];
  const errs = [];
  const k = keys[0];
  if (typeof t[k] !== "string" || !t[k]) errs.push(`${at}: ${k}는 비어 있지 않은 글이어야 합니다`);
  if (k === "role" && (typeof t.name !== "string" || !t.name)) errs.push(`${at}: role 대상에는 name이 필요합니다`);
  if ("nth" in t && !(Number.isInteger(t.nth) && t.nth >= 0)) errs.push(`${at}: nth는 0 이상 정수여야 합니다`);
  if ("exact" in t && typeof t.exact !== "boolean") errs.push(`${at}: exact는 true/false여야 합니다`);
  if (click) for (const s of [t.name, t.text, t.label, t.title, t.placeholder, t.css]) { const w = typeof s === "string" ? forbiddenClick(s) : null; if (w) errs.push(`${at}: 클릭 금지어 「${w}」`); }
  return errs;
}

function checkClick(v, at) {
  if (typeof v === "string") { const w = forbiddenClick(v); return w ? [`${at}: 클릭 금지어 「${w}」 (${v})`] : []; }
  return checkTarget(v, at, { click: true });
}

/** 영상 모드 허용 클릭 { click, allow } 검사 */
function checkAllowedClick(v, key, at) {
  const entry = Object.hasOwn(VIDEO_ALLOW, key) ? VIDEO_ALLOW[key] : null;
  if (!entry) return [`${at}.allow: 알 수 없는 사유 키 「${key}」(${Object.keys(VIDEO_ALLOW).join("·")})`];
  if (typeof v !== "string" && !(isObj(v) && v.role === "button" && Object.keys(v).every((k) => ["role", "name", "exact", "nth"].includes(k)))) return [`${at}.click: allow 클릭은 단추 이름(글)이나 { role: "button", name } 대상이어야 합니다`];
  const errs = typeof v === "string" ? [] : checkTarget(v, `${at}.click`);
  const name = clickName(v) ?? "";
  const never = neverClick(name);
  if (never) errs.push(`${at}.click: allow로도 못 누르는 클릭 「${never}」 (${name})`);
  else if (!entry.names.includes(name)) errs.push(`${at}.click: 「${key}」가 허용하는 단추는 ${entry.names.map((n) => `「${n}」`).join("·")}뿐입니다 (${name})`);
  return errs;
}

function checkStep(s, at, fileExists, { video = false } = {}) {
  if (!isObj(s)) return [`${at}: 단계는 객체여야 합니다`];
  const keys = Object.keys(s);
  // 영상 모드 허용 클릭만 키 둘(click + allow)
  if (keys.length === 2 && "click" in s && "allow" in s) return video ? checkAllowedClick(s.click, s.allow, at) : [`${at}.allow: 영상 모드(video)에서만 쓸 수 있습니다`];
  if (keys.length !== 1) return [`${at}: 단계는 키 하나만 가져야 합니다`];
  const [k] = keys, v = s[k];
  if (VIDEO_STEPS.includes(k) && !video) return [`${at}.${k}: 영상 모드(video)에서만 쓸 수 있습니다`];
  if (k === "reload" && video) return [`${at}.reload: 영상 모드에서는 쓸 수 없습니다(새 문서가 가림 전에 그려질 수 있음 — 장면을 나눠 path로 엶)`];
  switch (k) {
    case "click": return checkClick(v, `${at}.click`);
    case "dblclick": return checkTarget(v, `${at}.dblclick`);
    case "hover": case "fakeClick": case "scroll": return checkTarget(v, `${at}.${k}`);
    case "at":
      if (isObj(v)) {
        const errs = [];
        if (!(Number.isInteger(v.s) && v.s >= 1)) errs.push(`${at}.at.s: 나레이션 문장 번호(1 이상 정수)여야 합니다`);
        if ("plus" in v && !Number.isFinite(v.plus)) errs.push(`${at}.at.plus: 초(숫자)여야 합니다`);
        for (const key of Object.keys(v)) if (!["s", "plus"].includes(key)) errs.push(`${at}.at: 알 수 없는 키 「${key}」`);
        return errs;
      }
      return Number.isFinite(v) && v >= 0 ? [] : [`${at}.at: 장면 시각(초, 0 이상 숫자) 또는 { s: 문장 번호, plus? }여야 합니다`];
    case "mark": return Array.isArray(v) && v.length && v.every((n) => Number.isInteger(n) && n >= 1) ? [] : [`${at}.mark: 번호(1 이상 정수) 배열이어야 합니다`];
    case "unmark": return v === "all" || (Array.isArray(v) && v.length && v.every((n) => Number.isInteger(n) && n >= 1)) ? [] : [`${at}.unmark: 번호 배열이나 "all"이어야 합니다`];
    case "waitAi": {
      if (!isObj(v)) return [`${at}.waitAi: { until, label?, timeoutMs? } 객체여야 합니다`];
      const errs = checkTarget(v.until, `${at}.waitAi.until`);
      if ("label" in v && (typeof v.label !== "string" || !v.label)) errs.push(`${at}.waitAi.label: 글이어야 합니다`);
      if ("timeoutMs" in v && !(Number.isInteger(v.timeoutMs) && v.timeoutMs > 0)) errs.push(`${at}.waitAi.timeoutMs: 양의 정수여야 합니다`);
      for (const key of Object.keys(v)) if (!["until", "label", "timeoutMs"].includes(key)) errs.push(`${at}.waitAi: 알 수 없는 키 「${key}」`);
      return errs;
    }
    case "eval": return typeof v === "string" && v ? [] : [`${at}.eval: 글이어야 합니다`];
    case "wait": return Number.isFinite(v) && v >= 0 ? [] : [`${at}.wait: 밀리초(0 이상 숫자)여야 합니다`];
    case "reload": return v === true ? [] : [`${at}.reload: true여야 합니다`];
    case "waitFor": case "scrollTo": return checkTarget(v, `${at}.${k}`);
    case "key": return typeof v === "string" && v ? [] : [`${at}.key: 글이어야 합니다`];
    case "dragSelect":
      if (isObj(v) && "text" in v) return typeof v.text === "string" && v.text ? [] : [`${at}.dragSelect.text: 글이어야 합니다`];
      return checkTarget(v, `${at}.dragSelect`);
    case "type": return typeof v === "string" && v ? [] : [`${at}.type: 글이어야 합니다`];
    case "upload": {
      if (!isObj(v)) return [`${at}.upload: { target, file, done? } 객체여야 합니다`];
      const errs = checkTarget(v.target, `${at}.upload.target`);
      if (typeof v.file !== "string" || !v.file || v.file.startsWith("/") || v.file.split(/[\\/]/).includes("..")) errs.push(`${at}.upload.file: 저장소 기준 상대 경로여야 합니다(.. 금지)`);
      else if (fileExists && !fileExists(v.file)) errs.push(`${at}.upload.file: 파일이 없습니다 (${v.file})`);
      if ("done" in v) errs.push(...checkTarget(v.done, `${at}.upload.done`));
      for (const key of Object.keys(v)) if (!["target", "file", "done"].includes(key)) errs.push(`${at}.upload: 알 수 없는 키 「${key}」`);
      return errs;
    }
    case "seedInspection": {
      if (!isObj(v)) return [`${at}.seedInspection: { card, period? } 객체여야 합니다`];
      const errs = [];
      if (!parseCardRef(v.card)) errs.push(`${at}.seedInspection.card: 「평가단위:과제번호」여야 합니다`);
      if ("period" in v && !PERIOD_RE.test(String(v.period))) errs.push(`${at}.seedInspection.period: YYYY-MM이어야 합니다`);
      for (const key of Object.keys(v)) if (!["card", "period"].includes(key)) errs.push(`${at}.seedInspection: 알 수 없는 키 「${key}」`);
      return errs;
    }
    case "seedAiJob": {
      if (!isObj(v)) return [`${at}.seedAiJob: { card 또는 unit, kind, phase? } 객체여야 합니다`];
      const errs = [];
      if (("card" in v) === ("unit" in v)) errs.push(`${at}.seedAiJob: card 또는 unit 중 하나만 있어야 합니다`);
      else if ("card" in v && !parseCardRef(v.card)) errs.push(`${at}.seedAiJob.card: 「평가단위:과제번호」여야 합니다`);
      else if ("unit" in v && !AI_JOB_UNIT_RE.test(String(v.unit))) errs.push(`${at}.seedAiJob.unit: 「SG-901」 꼴 지표 id여야 합니다`);
      if (!Object.hasOwn(AI_JOB_KINDS, String(v.kind))) errs.push(`${at}.seedAiJob.kind: ${Object.keys(AI_JOB_KINDS).join("·")} 중 하나여야 합니다`);
      if ("phase" in v && !AI_JOB_PHASES.includes(v.phase)) errs.push(`${at}.seedAiJob.phase: ${AI_JOB_PHASES.join("·")}만 됩니다(생략하면 단계 없음)`);
      for (const key of Object.keys(v)) if (!["card", "unit", "kind", "phase"].includes(key)) errs.push(`${at}.seedAiJob: 알 수 없는 키 「${key}」`);
      return errs;
    }
    default: return [`${at}: 알 수 없는 단계 「${k}」`];
  }
}

function checkMark(m, at) {
  if (!isObj(m)) return [`${at}: 표기는 객체여야 합니다`];
  const errs = [];
  if (!(Number.isInteger(m.n) && m.n >= 1)) errs.push(`${at}: n은 1 이상 정수여야 합니다`);
  if (("target" in m) === ("targets" in m)) errs.push(`${at}: target 또는 targets 중 하나만 있어야 합니다`);
  else if ("target" in m) errs.push(...checkTarget(m.target, `${at}.target`));
  else if (!Array.isArray(m.targets) || !m.targets.length) errs.push(`${at}: targets는 비어 있지 않은 배열이어야 합니다`);
  else m.targets.forEach((t, i) => errs.push(...checkTarget(t, `${at}.targets[${i}]`)));
  if ("pad" in m && !(Number.isFinite(m.pad) && m.pad >= 0)) errs.push(`${at}: pad는 0 이상 숫자여야 합니다`);
  if ("badge" in m && !BADGES.includes(m.badge)) errs.push(`${at}: badge는 ${BADGES.join("·")} 중 하나여야 합니다`);
  return errs;
}

/** 계획 검사. 오류 문자열 배열(비면 통과) */
export function validatePlan(plan, { fileExists, voice } = {}) {
  if (!isObj(plan)) return ["계획은 객체여야 합니다"];
  const errs = [];
  for (const k of ["out", "team", "track"]) if (k in plan && (typeof plan[k] !== "string" || !plan[k])) errs.push(`${k}는 비어 있지 않은 글이어야 합니다`);
  const isPairs = (v) => Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 2 && p.every((s) => typeof s === "string" && s));
  if ("assign" in plan) {
    if (!isPairs(plan.assign)) errs.push("assign은 [평가단위 id, 과제번호] 쌍의 배열이어야 합니다");
    else if (plan.assign.length && !plan.team) errs.push("assign에는 team이 필요합니다");
  }
  // fixtures: 시험 데이터를 쓸 카드(시작 전 이미 데이터가 있으면 멈춤) — 부서 시험 계정이 쓰므로 assign 안에 있어야 함
  const fixtures = new Set();
  if ("fixtures" in plan) {
    if (!isPairs(plan.fixtures) || !plan.fixtures.length) errs.push("fixtures는 비어 있지 않은 [평가단위 id, 과제번호] 쌍의 배열이어야 합니다");
    else {
      const assigned = new Set((isPairs(plan.assign) ? plan.assign : []).map(([u, t]) => refKey(u, t)));
      for (const [u, t] of plan.fixtures) {
        fixtures.add(refKey(u, t));
        if (!assigned.has(refKey(u, t))) errs.push(`fixtures ${refKey(u, t)}: assign에 없는 카드입니다`);
      }
    }
  }
  if ("evals" in plan && plan.evals !== true) errs.push("evals는 true여야 합니다(더미 지표·평가담당 시험 데이터를 만들고 끝에 지움)");
  if (!Array.isArray(plan.shots) || !plan.shots.length) return [...errs, "shots는 비어 있지 않은 배열이어야 합니다"];
  // 장면마다 보기(opts.track)를 쓰는 계획: 쿠키가 다음 장면에 남으므로 로그인한 장면 모두에 적어야 함
  if (plan.shots.some((s) => isObj(s?.[3]) && "track" in s[3])) {
    plan.shots.forEach((s, i) => {
      if (Array.isArray(s) && s[0] !== "anon" && !(isObj(s[3]) && "track" in s[3])) errs.push(`shots[${i}]: opts.track가 없습니다(장면마다 보기를 쓰는 계획은 로그인한 모든 장면에 적습니다 — 앞 장면의 쿠키가 남음)`);
    });
  }
  // 데이터를 쓰는 단계: fixtures 카드에만(upload·type은 화면 주소의 카드, seedInspection은 card) — 같은 카드·점검월 점검표는 한 번
  const seeded = new Set();
  plan.shots.forEach((s, i) => {
    for (const st of stepsOf(s)) {
      // 영상 모드 「카드에 반영」 허용 클릭은 작성본을 만듦 → type처럼 fixtures 카드 화면에서만
      const k = st.allow && VIDEO_ALLOW[st.allow]?.writes === "version" ? "카드에 반영" : Object.keys(st)[0];
      if (!WRITE_STEPS.includes(k) && k !== "카드에 반영") continue;
      if (k === "type" && s[0] === "anon") continue; // 로그인 안 한 화면(로그인 칸 등)은 DB에 쓸 수 없음
      if (k === "seedAiJob") {
        // 작성자 = 그 장면의 시험 계정이라 로그인한 장면에서만. 운영 카드에는 읽기만 하고 진행 중 행만 붙으므로 fixtures 밖 카드도 허용
        if (s[0] === "anon") errs.push(`shots[${i}] seedAiJob: 로그인한 장면에서만 됩니다(작성자 = 그 장면의 시험 계정)`);
        continue;
      }
      if (k === "seedInspection") {
        const ref = parseCardRef(st.seedInspection?.card);
        if (!ref) continue;
        const key = refKey(...ref);
        if (!fixtures.has(key)) errs.push(`shots[${i}] seedInspection ${key}: fixtures에 없는 카드입니다`);
        const sk = `${key}@${st.seedInspection.period ?? ""}`;
        if (seeded.has(sk)) errs.push(`shots[${i}] seedInspection ${key}: 같은 카드·점검월 점검표가 겹칩니다`);
        seeded.add(sk);
      } else {
        const cards = uidRefs(s[1]);
        if (cards.length !== 1 || !fixtures.has(cards[0])) errs.push(`shots[${i}] ${k}: 화면 주소에 fixtures 카드({{uid:…}}) 하나가 있어야 합니다`);
      }
    }
  });
  const video = "video" in plan;
  if (video) errs.push(...checkVideo(plan.video));
  const names = new Set();
  plan.shots.forEach((s, i) => {
    const at = `shots[${i}]`;
    if (!Array.isArray(s) || s.length < 3 || s.length > 4) return errs.push(`${at}: [who, path, name, opts?] 모양이어야 합니다`);
    const [who, path, name, opts] = s;
    if (!WHO.includes(who)) errs.push(`${at}: who는 ${WHO.join("·")} 중 하나여야 합니다 (${JSON.stringify(who)})`);
    if (who === "evalmgr" && plan.evals !== true) errs.push(`${at}: evalmgr 계정은 계획에 evals: true가 있어야 만듭니다(평가담당 행·더미 지표)`);
    if (typeof path !== "string" || !path.startsWith("/")) errs.push(`${at}: path는 /로 시작하는 글이어야 합니다`);
    if (typeof name !== "string" || !/^[A-Za-z0-9._-]+$/.test(name)) errs.push(`${at}: name은 영문·숫자·._- 만 쓸 수 있습니다`);
    else if (names.has(name)) errs.push(`${at}: name 「${name}」이 겹칩니다`);
    else names.add(name);
    if (opts === undefined) return;
    if (!isObj(opts)) return errs.push(`${at}: opts는 객체여야 합니다`);
    if ("track" in opts && !VIEWS.includes(opts.track)) errs.push(`${at}.track: ${VIEWS.join("·")} 중 하나여야 합니다 (${JSON.stringify(opts.track)})`);
    if ("click" in opts) errs.push(...checkClick(opts.click, `${at}.click`));
    if ("steps" in opts) {
      if (!Array.isArray(opts.steps)) errs.push(`${at}.steps: 배열이어야 합니다`);
      else {
        opts.steps.forEach((st, j) => errs.push(...checkStep(st, `${at}.steps[${j}]`, fileExists, { video })));
        // 문장 기준 at: 나레이션(<video.voice>/<장면>.json)이 있어야 하고 문장 번호가 그 안이어야 함 — voice 읽기 함수를 받은 경우만 확인
        const atObjs = opts.steps.filter((st) => isObj(st) && isObj(st.at));
        let sentences = null;
        if (atObjs.length && video) {
          if (typeof plan.video?.voice !== "string" || !plan.video.voice) errs.push(`${at}: 문장 기준 at에는 video.voice(나레이션 폴더)가 필요합니다`);
          else if (voice) {
            sentences = voice(name);
            if (!sentences) errs.push(`${NO_VOICE}: ${name} — ${plan.video.voice}/${name}.json`);
            else for (const st of atObjs) if (resolveAt(st.at, sentences) === null) errs.push(`${at}: 나레이션 ${name}에 ${st.at.s}번째 문장이 없습니다(${sentences.length}문장)`);
          }
        }
        errs.push(...checkSequence(opts.steps.filter(isObj), at, { video, sentences }));
      }
    }
    if ("viewport" in opts) errs.push(...(video ? [`${at}.viewport: 영상 모드는 창 크기가 ${VIDEO_VIEWPORT.width}×${VIDEO_VIEWPORT.height}로 고정입니다`] : checkViewport(opts.viewport, `${at}.viewport`)));
    if ("marks" in opts) {
      if (!Array.isArray(opts.marks)) errs.push(`${at}.marks: 배열이어야 합니다`);
      else opts.marks.forEach((m, j) => errs.push(...checkMark(m, `${at}.marks[${j}]`)));
    }
    if (video) {
      if ("full" in opts) errs.push(`${at}.full: 영상 모드에서는 쓸 수 없습니다`);
      // mark·unmark 번호는 이 장면의 marks에 있어야 함
      const ns = new Set(Array.isArray(opts.marks) ? opts.marks.map((m) => m?.n) : []);
      for (const st of Array.isArray(opts.steps) ? opts.steps.filter(isObj) : []) {
        for (const n of Array.isArray(st.mark) ? st.mark : Array.isArray(st.unmark) ? st.unmark : []) if (!ns.has(n)) errs.push(`${at}: 표기 번호 ${n}이 marks에 없습니다`);
      }
    }
    if ("stay" in opts) {
      const prev = plan.shots[i - 1];
      if (!video) errs.push(`${at}.stay: 영상 모드(video)에서만 쓸 수 있습니다`);
      else if (opts.stay !== true) errs.push(`${at}.stay: true여야 합니다`);
      else if (!Array.isArray(prev) || prev[0] !== who || prev[1] !== path) errs.push(`${at}.stay: 바로 앞 장면과 who·path가 같아야 합니다(그 화면을 이어서 녹화)`);
    }
  });
  return errs;
}

/** 계획의 video 옵션: { out?, voice?, speedup?: { maxMs? } } */
function checkVideo(v) {
  if (!isObj(v)) return ["video는 { out?, voice?, speedup? } 객체여야 합니다"];
  const errs = [];
  for (const k of ["out", "voice"]) if (k in v && (typeof v[k] !== "string" || !v[k])) errs.push(`video.${k}은 비어 있지 않은 글이어야 합니다`);
  if ("speedup" in v) {
    if (!isObj(v.speedup)) errs.push("video.speedup은 { maxMs } 객체여야 합니다");
    else {
      if ("maxMs" in v.speedup && !(Number.isFinite(v.speedup.maxMs) && v.speedup.maxMs >= 0)) errs.push("video.speedup.maxMs는 0 이상 숫자(밀리초)여야 합니다");
      for (const k of Object.keys(v.speedup)) if (k !== "maxMs") errs.push(`video.speedup: 알 수 없는 키 「${k}」`);
    }
  }
  for (const k of Object.keys(v)) if (!["out", "voice", "speedup"].includes(k)) errs.push(`video: 알 수 없는 키 「${k}」`);
  return errs;
}

/**
 * 한 장면 안의 단계 순서 규칙:
 * - 「확정(원장 반영)」 클릭(영상 모드) 뒤 첫 실제 클릭은 확인 창 「취소」(정확히)여야 함 — 없으면 실패
 * - dblclick(경평 초안 직접 고침) 뒤에는 Escape 키로 끝나야 하고, 그 사이에 글자 입력·키·클릭·끌기·올리기·eval은 안 됨(고친 글 저장 금지)
 * - at(장면 시각)은 줄어들지 않음
 */
function checkSequence(steps, at, { video, sentences = null }) {
  const errs = [];
  let lastAt = -1;
  for (let j = 0; j < steps.length; j++) {
    const st = steps[j];
    const sec = "at" in st ? resolveAt(st.at, sentences) : null;
    if (typeof sec === "number") {
      if (sec < lastAt) errs.push(`${at}.steps[${j}].at: 앞 at(${lastAt.toFixed(2)}초)보다 작습니다(${sec.toFixed(2)}초)`);
      lastAt = Math.max(lastAt, sec);
    }
    if (video && "click" in st && clickName(st.click) === "확정(원장 반영)") {
      const next = steps.slice(j + 1).findIndex((x) => "click" in x || "dblclick" in x);
      const nx = next < 0 ? null : steps[j + 1 + next];
      if (!nx || !("click" in nx) || clickName(nx.click) !== "취소" || nx.allow) errs.push(`${at}.steps[${j}]: 「확정(원장 반영)」 뒤 같은 장면에 확인 창 「취소」 클릭이 바로 이어져야 합니다`);
    }
    if ("dblclick" in st) {
      const end = steps.slice(j + 1).findIndex((x) => x.key === "Escape");
      if (end < 0) { errs.push(`${at}.steps[${j}].dblclick: 뒤에 { "key": "Escape" }로 끝내야 합니다(직접 고친 글 저장 금지)`); continue; }
      for (const x of steps.slice(j + 1, j + 1 + end)) {
        const bad = ["type", "key", "click", "dblclick", "dragSelect", "upload", "eval", "reload"].find((b) => b in x);
        if (bad) errs.push(`${at}.steps[${j}].dblclick: Escape 전에 「${bad}」 단계는 안 됩니다(글자 입력·저장 금지)`);
      }
    }
  }
  return errs;
}

/**
 * 실행하면 DB에 만들 것(순수 — --plan-only 미리보기). period = 이달(작성본·점검표 기본 점검월).
 * 작성본은 type 단계가 있는 부서 화면의 카드(글을 치면 자동 저장), 자료는 upload, 점검표는 seedInspection
 */
export function planWrites(plan, period) {
  const shots = Array.isArray(plan.shots) ? plan.shots : [];
  const who = new Set(shots.map((s) => s[0]));
  const versions = [], materials = [], inspections = [], ai = [], aiJobs = [], allowed = [];
  for (const s of shots) {
    for (const st of stepsOf(s)) {
      const [k, v] = Object.entries(st)[0];
      if ("click" in st && st.allow) {
        const writes = VIDEO_ALLOW[st.allow]?.writes;
        allowed.push({ key: st.allow, name: clickName(st.click), shot: s[2] });
        if (writes === "ai") ai.push({ name: clickName(st.click), shot: s[2] });
        if (writes === "version" && s[0] === "dept") for (const c of uidRefs(s[1])) versions.push({ card: c, shot: s[2], via: "카드에 반영" });
      }
      if (k === "type" && s[0] === "dept") for (const c of uidRefs(s[1])) versions.push({ card: c, shot: s[2] });
      if (k === "upload") for (const c of uidRefs(s[1])) materials.push({ card: c, file: v.file, shot: s[2] });
      if (k === "seedInspection") inspections.push({ card: v.card, period: v.period ?? period, shot: s[2] });
      if (k === "seedAiJob") aiJobs.push({ target: v.card ?? `지표 ${v.unit}`, kind: v.kind, phase: v.phase ?? null, shot: s[2] });
    }
  }
  const accounts = [];
  if (who.has("dept") || plan.assign?.length) accounts.push({ ...SHOT_USERS.dept, team: plan.team ?? "검사기획팀" });
  if (who.has("pmo") || inspections.length) accounts.push({ ...SHOT_USERS.pmo, team: null });
  if (who.has("admin")) accounts.push({ ...SHOT_USERS.admin, team: null });
  if (who.has("evalmgr")) accounts.push({ ...SHOT_USERS.evalmgr, team: plan.team ?? "검사기획팀", evalKinds: [EVAL_SHOT_MANAGER_KIND] });
  const uniq = (xs) => [...new Map(xs.map((x) => [x.card, x])).values()];
  return {
    accounts,
    assign: (plan.assign ?? []).map(([u, t]) => refKey(u, t)),
    versions: uniq(versions),
    inspections,
    materials,
    fixtures: (plan.fixtures ?? []).map(([u, t]) => refKey(u, t)),
    checkPeriods: [...new Set([period, ...inspections.map((x) => x.period)])],
    video: "video" in plan,
    ai,
    aiJobs,
    allowed,
    // 평가구분 시험 데이터(계획에 evals: true — 없으면 이 키 자체가 없음)
    ...(plan.evals === true ? { evals: { units: EVAL_E2E_UNITS.map((u) => u.id), kinds: [...new Set(EVAL_E2E_UNITS.map((u) => u.kind))], manager: { email: SHOT_USERS.evalmgr.email, kind: EVAL_SHOT_MANAGER_KIND } } } : {}),
  };
}

const ROLE_KO = { dept_user: "부서 담당자", pmo: "성과관리팀", admin: "관리자" };
/** planWrites → 사람이 읽는 줄 */
export function formatWrites(w) {
  const none = "없음";
  const list = (xs) => (xs.length ? xs.join(", ") : none);
  return [
    "운영 DB에 만들 것(실행하면 — 이번 --plan-only는 DB·브라우저에 닿지 않음):",
    `- 계정 ${w.accounts.length}: ${list(w.accounts.map((a) => `${a.email}(${ROLE_KO[a.role]}${a.team ? ` · ${a.team}` : ""}${a.evalKinds?.length ? ` · 평가담당 ${a.evalKinds.join("·")}` : ""})`))}`,
    ...(w.evals
      ? [
          `- 평가구분 시험 지표(eval_units + eval_unit_settings) ${w.evals.units.length}: ${w.evals.units.join(", ")} — 시험 전용 번호대(운영 지표는 안 건드림)`,
          `- 평가구분 설정 행(eval_kind_settings): ${w.evals.kinds.join("·")} — 그 해 행이 없을 때만 만듦`,
          `- 평가담당(eval_managers): ${w.evals.manager.email} = ${w.evals.manager.kind}`,
        ]
      : []),
    `- 담당 지정(card_assignees) ${w.assign.length}: ${list(w.assign)}`,
    `- 작성본(card_versions): ${list(w.versions.map((v) => `${v.card} — 「${v.shot}」에서 ${v.via ? `「${v.via}」로 저장` : "글을 쳐 자동 저장"}(작성 중, 확정 안 함)`))}`,
    `- 점검표(inspections): ${list(w.inspections.map((x) => `${x.card} ${x.period} 보냄(sent) — 성과관리팀 시험 계정 이름, 「${x.shot}」`))}`,
    `- 카드 전용 자료(card_materials 행 + 저장소 card-materials 파일): ${list(w.materials.map((m) => `${m.card} ← ${m.file}(「${m.shot}」)`))}`,
    ...(w.aiJobs?.length ? [`- AI 기록(ai_requests) 진행 중 행(seedAiJob — AI 호출 없음): 만듦 — ${w.aiJobs.map((a) => `「${a.shot}」 ${a.target} ${a.kind}${a.phase ? `·${a.phase}` : ""}`).join(", ")}(작성자 = 그 장면의 시험 계정, 끝 정리가 지움)`] : []),
    w.ai?.length
      ? `- AI 기록(ai_requests·ai_results): 만듦 — ${w.ai.map((a) => `「${a.shot}」 ${a.name}`).join(", ")}(영상 모드 허용 클릭 = 실제 AI 호출, 작성자 = 부서 시험 계정)`
      : w.aiJobs?.length
        ? "- AI 기록(ai_results): 만들지 않음(요청·보내기 단추는 클릭 금지)"
        : "- AI 기록(ai_requests·ai_results): 만들지 않음(요청·보내기 단추는 클릭 금지, 올리는 PDF는 글자층이 있어 그림 설명 호출 없음) — 생기면 지움",
    ...(w.allowed?.length ? [`- 영상 모드 허용 클릭: ${w.allowed.map((a) => `「${a.shot}」 ${a.name}(${a.key} — ${VIDEO_ALLOW[a.key]?.note ?? "?"})`).join(", ")}`] : []),
    "- 바꾸지 않는 것: 원장(cards)·수정 이력(card_edits)·보고서·공통 지식",
    "운영 DB에서 지울 것(끝에 — 성공·실패와 무관, 계정 삭제보다 먼저. 시작 때도 이전 실행이 남긴 시험 계정 행이 있으면 먼저 지움):",
    `- 시험 계정(pdca-shot-*)이 만든 AI 결과·AI 기록·점검표·카드 전용 자료(행 + 파일)·작성본(작성 중·제출) — 판정은 작성자 id(ai_results·ai_requests는 user_id), 다른 사람 행은 안 지움${w.ai?.length ? ". AI 호출은 장면의 waitAi가 답을 본 뒤 정리됨(답 전에 끊기면 늦게 생긴 행이 남을 수 있어 다음 실행 시작 때 다시 지움)" : ""}`,
    "- fixtures 카드 자료 폴더에서 시작 때 없던, 어느 행도 가리키지 않는 파일(올리다 끊긴 것)",
    ...(w.evals ? ["- 평가구분 시험 지표·설정 행·평가담당·권한 변경 기록(시험 계정 대상) — 시작 때도 남은 시험 지표(번호대 SG-9xx)가 있으면 먼저 지움"] : []),
    "- 담당 지정 → 계정. 끝에 「만든 것 / 지운 것 / 남은 것」 표(남은 것이 있으면 종료 코드 1)",
    "시작 전 멈춤 조건(하나라도 있으면 아무것도 만들지 않음):",
    `- ${w.fixtures.length ? w.fixtures.map((c) => `${c}: 작성본(${w.checkPeriods[0]} 또는 열린 것)·점검표(${w.checkPeriods.join("·")})·카드 전용 자료(전부)`).join(" / ") : "fixtures 없음 — 확인 안 함"}`,
  ];
}

/**
 * 영상의 대기 구간 압축: 녹화 원본 시각 t(ms, 녹화 시작 기준) → 압축본 시각.
 * waits = [{ from, to }](원본 ms, 오름차순·겹치지 않음) — 길이 L인 구간은 min(L, maxMs)로 고르게 줄이고 구간 밖은 그만큼 앞당김
 */
export function remapTime(t, waits, maxMs = VIDEO_WAIT_MAX_MS) {
  let shift = 0;
  for (const w of waits) {
    if (t <= w.from) break;
    const L = w.to - w.from, C = Math.min(L, maxMs);
    if (t >= w.to) { shift += L - C; continue; }
    return w.from - shift + (L ? ((t - w.from) * C) / L : 0);
  }
  return t - shift;
}

/**
 * 장면 기록(원본 시각) → events.json의 사건(압축본 시각, ms 정수). 대기 사건(kind wait, from·to 원본)은 fromMs·toMs(압축본)·rawMs(원본 길이)로.
 * 나머지 키(label·rect·n·fake)는 그대로
 */
export function finalizeEvents(raw, waits, maxMs = VIDEO_WAIT_MAX_MS) {
  const at = (t) => Math.round(remapTime(t, waits, maxMs));
  return raw.map(({ t, from, to, ...e }) => (e.kind === "wait" ? { t: at(from), ...e, fromMs: at(from), toMs: at(to), rawMs: Math.round(to - from) } : { t: at(t), ...e }));
}

/**
 * 스크린캐스트 프레임 → 고정 프레임(fps) 영상의 프레임마다 보일 원본 프레임 번호. frames = [{ t }](녹화 시작 기준 원본 ms, 오름차순), endMs = 녹화 끝(원본).
 * 출력 k번째(시각 k/fps초, map으로 옮긴 시각 기준)는 그 시각까지 나온 마지막 원본 프레임(첫 장은 0부터 보임). 출력 길이 = round(map(endMs) × fps)장(최소 1)
 */
export function cfrFrames(frames, endMs, map = (t) => t, fps = VIDEO_FPS) {
  const ts = frames.map((f) => map(f.t));
  const n = Math.max(1, Math.round((map(endMs) * fps) / 1000));
  const out = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const tk = (k * 1000) / fps;
    while (i + 1 < ts.length && ts[i + 1] <= tk + 1e-6) i += 1;
    out.push(i);
  }
  return out;
}

/** 정리 결과 표: rows = [{ name, made, deleted, left }] → 줄 목록 */
export function cleanupTable(rows) {
  const w = Math.max(4, ...rows.map((r) => r.name.length));
  const cell = (v) => String(v).padStart(6);
  return [`${"항목".padEnd(w)}  ${cell("만든 것")} ${cell("지운 것")} ${cell("남은 것")}`, ...rows.map((r) => `${r.name.padEnd(w)}  ${cell(r.made)} ${cell(r.deleted)} ${cell(r.left)}`)];
}

// 직접 실행: 검증만(DB·브라우저 없음)
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = process.argv[2];
  if (!arg) { console.error("사용법: node scripts/e2e/shot-plan.mjs <계획.json | @경로 | JSON>"); process.exit(1); }
  try {
    const text = arg.trim().startsWith("{") || arg.trim().startsWith("[") || arg.startsWith("@") ? arg : `@${arg}`;
    const plan = loadPlan(text);
    const errs = validatePlan(plan);
    if (errs.length) { console.error(errs.map((e) => `- ${e}`).join("\n")); process.exit(1); }
    console.log(`OK ${plan.shots.length}장`);
  } catch (e) { console.error(`계획을 읽지 못함: ${e.message}`); process.exit(1); }
}
