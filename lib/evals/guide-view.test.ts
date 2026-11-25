import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inlineText, parseMarkdown } from "../markdown.ts";
import { GUIDE_ROWS_MAX, KIND_GUIDE, UNIT_GUIDE, guideCount, guideRows } from "./guide-view.ts";
import { GUIDE_MAX } from "./settings.ts";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("지침 이름: 프롬프트가 부르는 이름과 같고(guide.indicator·guide.kind), 설명은 근거 아님을 밝힘", () => {
  const request = src("resources/prompts/report-draft-ev/request.md");
  for (const g of [UNIT_GUIDE, KIND_GUIDE]) {
    assert.ok(request.includes(`\n「${g.label}」 — `), g.label);
    assert.match(g.help, /근거 아님/);
  }
});

test("글자 수: 지금 n / 상한, 빈 지침은 0", () => {
  assert.equal(guideCount("가".repeat(2345), GUIDE_MAX), "2,345 / 50,000자");
  assert.equal(guideCount(null, 100), "0 / 100자");
});

test("편집 칸 줄 수: 짧으면 최소, 길면 접힌 줄까지 어림해 키우되 상한까지", () => {
  assert.equal(guideRows(null, 24), 24);
  assert.equal(guideRows("한 줄", 14), 14);
  assert.equal(guideRows("가\n".repeat(30).trimEnd(), 24), 31);
  assert.equal(guideRows("가".repeat(45 * 27), 24), 28, "줄바꿈 없는 긴 문단도 접힌 줄로 셈");
  assert.equal(guideRows("가\n".repeat(200), 24), GUIDE_ROWS_MAX);
});

test("읽기 전용: 공용 마크다운으로 제목·목록을 그리고(HTML은 글자) 원문 HTML을 넣는 길이 없음", () => {
  const b = parseMarkdown("# 더미 지표 작성 지침\n\n## 구성\n- 첫째 <img src=x onerror=alert(1)>\n- 둘째\n\n<script>alert(1)</script>");
  assert.deepEqual(b.map((x) => (x.kind === "heading" ? `h${x.level}` : x.kind)), ["h1", "h2", "list", "paragraph"]);
  assert.ok(b[2].kind === "list" && inlineText(b[2].items[0].inline) === "첫째 <img src=x onerror=alert(1)>");
  for (const f of ["components/evals/guide-view.tsx", "components/ui/markdown.tsx"]) assert.ok(!src(f).includes("dangerouslySetInnerHTML"), f);
  assert.ok(src("components/evals/guide-view.tsx").includes("<Markdown "));
});

test("화면 이름: 예전 라벨(「지표 지침 (요청 글에 끼워 넣음)」 등)이 설정 화면에 남지 않음", () => {
  const ui = src("components/evals/settings-forms.tsx") + src("app/(app)/evals/settings/page.tsx");
  assert.ok(!/요청 글에 끼워 넣음|>지표 지침<|title="공통 지침"/.test(ui));
});
