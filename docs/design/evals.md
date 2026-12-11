# 평가구분 지표 초안(기관장평가·동반성장) — 설계

머리띠에 「기관장평가」·「동반성장」 보기를 더하고, 평가담당이 지표마다 자료 파일·매칭 과제 원장·지침을 모아 경영관리 경평 초안 엔진(구성안 → 승인 → 집필 → 보강)으로 **지표 초안**을 씁니다. 지금 적재된 것은 **동반성장 비계량 지표 7개**와 **기관장평가 지표 11개**입니다(2026-11-24 기관장평가 자료 적재).

- 계획·결정 배경: `docs/plan/동반성장-비계량-구현계획-2026-11-23.md`(실행 계획), `docs/plan/기관장-동반성장-평가추가-핸드오프-2026-11-18.md`(전체 설계·결정 D1~D17, §11 동반성장 회신)
- 기관 자료(지표 정의 원문·평가의견·실적·명단)는 저장소에 두지 않습니다. git 밖 `data/evals/`와 DB에만 있습니다

## 1. 범위

| 넣음 | 넣지 않음 |
|---|---|
| 동반성장 추진실적보고서 **Ⅲ장(비계량 지표 추진실적)** — 지표 7개(`SG-1·2·3·4·6·8·9`), 평가내용 11개 | 요약·일반현황·계량 양식·가감점, 지표 단위 표(D13), AI 작성지원·질문·리뷰어, 월간 점검, 공통 지식 연동 |
| 기관장평가 지표 11개(`CE-1`~`CE-11`, 편람 1-1~2-5-2) **본문 서술** — 2026-11-24 적재 | 지표관리 방향·지적사항 조치실적 표·간지·지표 카드(앱 밖 — 공통 지침 4번) |

## 2. 창 사이 계약

| 계약 | 내용 |
|---|---|
| `lib/evals/kinds.ts` | `EVAL_KINDS = ["기관장평가", "동반성장"]` · `EvalKind` · `EVAL_YEAR = 2026` · `EVAL_KIND_PREFIX`(CE·SG) · `EVAL_KIND_SLUG`(ce·sg) · `EVAL_UNIT_ID = /^(CE\|SG)-[0-9]+$/` · `isEvalKind` · `isEvalUnitId` · `evalKindOfUnit` |
| 보기 | `TrackId`(2값)·`getTrack`·`parseTrack`·`trackOfUnit`·`TRACK_SPECS`는 그대로. `EvalView = TrackId \| EvalKind`(`lib/tracks/views.ts`), `getView()`·`getCardTrack()`(`lib/tracks/current.ts`). 쿠키는 같은 `pdca_track` |
| 보이는 평가구분 | 그 해 `eval_unit_settings.active`인 지표가 하나 이상 있고 내가 읽을 수 있는 평가구분. 표가 없거나 오류면 빈 집합. **빈 집합이면 모든 화면·메뉴·머리띠가 예전과 같음** |
| 카드 화면 가드 | `getCardTrack()`이 null(평가구분 보기)이면 페이지 `CardTrackOnly`·내려받기 404·일괄 액션 `CARD_TRACK_ONLY_MSG`. `visibleEvalKinds()`는 `lib/tracks/current.ts`(요청마다 한 번, RLS가 거름) |
| 주체 열쇠 | 카드 = `cards.uid`(uuid), 지표 = `unit:<지표 id>`. 서버 액션 시그니처는 그대로. 풀이 `lib/evals/subject.ts` `subjectOf(key)` |
| AI 작업 | DB 무변경. `card_id` null + `mode` 앞머리 `unit:<지표 id>\|`. 기능 이름(`report_outline`·`report_section`·`report_fix`·`report_block`) 재사용 |
| 저장 경로 | 비공개 버킷 `eval-materials`, `<ce\|sg>/<지표 id 또는 common>/<파일 uuid><.확장자>`(영문만) |
| 프롬프트 | `report-outline-ev`·`report-draft-ev`·`report-block-ev`(평가구분 공용, 일반 문구만 — 경영관리 절 전부 + 평가구분 절 20개, 명세 `lib/evals/prompt-spec.ts`). 기관 지침은 DB → `{{kindGuide}}`·`{{indicatorGuide}}`로 **요청 글**에(`lib/evals/guide.ts` `guideBlocks`·`guideFillLead`, 판 `guideHash` = 정리 글 sha256 8자 — 자리·우선순위는 §9) |
| 판형·상한 | 값이 없으면 예전 출력과 바이트까지 같음. 엔진 함수의 새 인자는 맨 뒤·기본값 = 예전 동작. `spec`의 새 칸은 값이 없으면 열쇠를 안 넣음 |
| 권한 | 평가담당은 그 평가구분 모든 지표를 씀, **성과관리팀은 보기만**, 관리자는 전부. 화면 `requireEvalReader(kind)`, 쓰기 액션 `requireEvalManager(kind)` + 맨 앞 `previewWriteBlocked` |
| 금기 4 | 매칭 과제의 AI 재료는 원장 JSON만(rpc `eval_card_ledgers`). 화면 보기는 그 위에 원본 배치·원장 그림까지(rpc `eval_card_view` + 저장소 정책 `card_originals_objects_eval_read` — 보기 전용, AI 재료 아님, 2026-11-25). 카드 전용 자료·경평 초안·작성본은 쓰지도 보이지도 않음 |
| 근거 목록 | `spec.sources`의 eval(`evSources`) · `outline.sources.eval`(`evSourceIds`) + `spec.ev`(`EvDraftMeta` — 원장 id·`data_rev`·쪽·지침 해시). 숫자 근거는 `evBuild`(`lib/evals/known.ts` — 만들 때 = 다시 셀 때) |
| 매칭 화면 | **「과제 매칭」 옆 창**(2026-11-26 — 설정의 매칭 탭은 없앰): 지표 초안 작업대 `/evals/<지표>?match=1`(머리 「과제 매칭 N」·할 일 링크)과 지표 목록 `/evals?match=<지표>`(「확정 매칭」 칸 — 여러 지표를 연달아 매칭, 지금 보기 평가구분의 지표만 받음) 두 곳에서 같은 서버 부품 `components/evals/match-peek.tsx` `MatchPeek`(열 때만 원장을 읽음). 액션 `app/(app)/evals/match-actions.ts`(사람이 만든 행은 되돌리기에 지우고 회신·규칙 행은 auto로), 추천 `lib/evals/match.ts` `recommendCards`(결정론 글자 겹침), 재료 크기 어림 `match-model.ts` `materialMeter`, 과제 찾아 추가(두 트랙 활성 과제 전체, 직접 선택 — `searchCards`, 평가담당만), **과제원장 보기**(과제명을 누르면 매칭 창 주소에 `card=<uid>`만 더함 — 옆 창을 나눠 왼쪽에 원본 배치 그대로 읽기 전용 과제원장, 오른쪽에 매칭 목록. 틀은 월간 점검과 같은 `components/workspace/card-split.tsx` `CardSplit`, 주소는 `matchCardHref(기준 주소, uid)`(card만 넣고 뺌 — 작업대·목록·from 그대로), 읽기는 `data.ts` `loadCardView`. 휴대폰 폭은 매칭 목록만). 확정했는데 원장을 못 읽은(보관·삭제) 과제는 목록에 안 나오므로 창 머리에 그 수만 알림. 사업명이 비면 안내 링크는 그 지표 작업대의 지표 설정 창 |
| 주체 이음매 | 경평 초안 서버 액션(`app/(app)/reports/cards/*`)은 맨 앞에서 `unitOf(uid)`로 가르고, 지표 갈래는 `app/(app)/evals/prepare-unit.ts` + 각 파일 끝 지표 함수(카드 갈래 본문 무변경 — `subject-seam.test.ts`). 확정·풀기 `app/(app)/evals/confirm-actions.ts` `confirmEvalUnit(key, on)`. 지표에 없는 기능: BP·바로 만들기·판면 맞추기·추진성과 상자·2025 예시 절·구성안 전체 여러 안·주요사업 초안 참고 |
| 화면 | `/evals`(지표 목록·진행 — 열 번호·지표·쪽수·평가내용·자료 파일·**재료 크기**(이 지표 + 공통 파일 글자 수와 AI 입력 상한 대비 %, 80% 넘으면 경고색 — 작업대 「자료」 창과 같은 `lib/evals/estimate.ts` 어림 — 실제 요청 조립 함수 기준, 확정 과제 원장 포함, §12)·확정 매칭·초안, 지표 목록은 이 하나, 「확정 매칭」 칸은 같은 화면 과제 매칭 옆 창), `/evals/settings`(평가구분 공통만 — 공통 지침·지표 작성 지침 목록·판형·공통 자료 파일·실적 기간, 탭 없음. 옛 탭 주소 `?tab=unit|match&open=<지표>[&card=]`는 `settings/legacy.ts` `legacySettingsTarget`이 작업대 옆 창으로, 지표 없는 `?tab=unit|match`는 `/evals`로 넘김, 2026-11-26), `/evals/<지표 id>`(**작업대 짜임**(2026-11-26 — 왼쪽 재료 열을 없애고 경평 초안 과제별 초안과 같은 틀, 전체 보기 `lib/full-view.ts`): 머리 = 경평 초안 머리 + 단추 자리(`DraftWorkspace` `actions` — 안 넘기면 카드 경평 초안 출력 그대로)에 「수정 이력」 앞 **지침 · 과제 매칭 N(재료로 들어가는 확정 과제 수) · 자료 N(이 지표 + 공통 파일 수)** 옆 창 단추(`derive.ts` `unitHeadButtons`·`components/evals/unit-head.tsx` — 열린 창의 단추는 눌린 모양, 다시 누르면 닫음), 도구줄 = 경평 초안 칩 + 분량 + 「집필 뒤 재료가 바뀜 N」·재료 크기(80% 넘을 때만) 경고 칩(누르면 자료 창) + 끝(`toolbarEnd`)에 이 지표 확정·확정 풀기(`UnitConfirm`), 더보기 = HWPX 내려받기(화면 그대로)·지표 설정·글꼴 안내(지침·과제 매칭은 머리 단추에만), 올리기 양식은 자료 창의 「파일 올리기」 단추 뒤, 지표 갈래 문구는 `components/reports/unit-words.ts`·서버 글은 `unit`·`subject: "unit"` 인자로 — 카드 갈래 글은 그대로, 지표 작업대엔 요청 칸 📎·전년 절·예시 절 탭 없음, 2026-11-24), **작업대 옆 창 넷**(2026-11-26 — 같은 화면 위에 겹쳐 화면을 안 떠나 적던 요청·고른 근거가 남음, 너비 760px, 한 번에 하나: 지침 > 지표 설정 > 과제 매칭 > 자료 `unitPeekOf`, 주소는 `derive.ts` `unitPeekHrefs`가 열기·닫기 모두 `from`(목록 복귀)을 이어 둠): **지표 작성 지침** `?guide=1`(머리 「지침」 — 평가담당·관리자는 그 창에서 바로 고침 `UnitGuideForm`, 성과관리팀은 읽기 전용 `GuideView`. 이름·설명·글자 수·편집 칸 줄 수 `lib/evals/guide-view.ts`, 마크다운 보기 `components/evals/guide-view.tsx`(공용 `Markdown`)) · **지표 설정** `?unit=1`(`components/evals/unit-peek.tsx` — 지표정의·평가방법·배점·쪽 근거 → 쪽수·평가내용별 사업명 양식(`saveUnitSettings`는 쪽수·사업명만, 지침 안 씀) → 평가내용·착안사항, 더보기 메뉴로 엶. 지침·자료 파일은 이 창에 없음) · **과제 매칭** `?match=1[&card=<uid>]`(위 「매칭 화면」) · **자료** `?files=1`(`components/evals/files-peek.tsx` — 「집필 뒤 재료가 바뀜」(있을 때만) → 재료 크기(`SizeMeter`) → 자료 파일 목록·「파일 올리기」(`FileArea` — 근거/공통·민감·AI 제외·삭제, 쓰기는 평가담당·관리자이고 확정 전, 아니면 까닭 한 줄). 근거 고르기는 작업대 「근거 자료」 창(경평 초안과 같음)), 한글 내려받기 `/evals/<지표 id>/hwpx`(POST 화면 그대로만 — GET 개조식은 2026-12-01에 뺌)·`html?for=hwpx`. 자료 파일은 작업대 부품의 card(지표 파일)·report(공통 파일) 자리로 와서 서버가 `eval_materials` id로 읽음 |

## 3. 권한

| 행위 | 평가담당(그 평가구분) | 성과관리팀 | 관리자 | 그 밖 |
|---|---|---|---|---|
| 보기·지표 초안·자료 읽기 | ○ | ○ | ○ | × |
| 초안 쓰기(구성안·집필·고치기·되돌리기) | 확정 전 ○ | × | 확정 전 ○ | × |
| 확정·풀기, 쪽수·지침·평가내용(대주제·착안사항·쪽)·판형·원문 칸 수정, 과제 매칭, 자료 올리기·지우기 | ○ | × | ○ | × |
| 과제원장 읽기 | 두 트랙 활성 과제 원장 JSON(rpc `eval_card_ledgers`) + 한 장씩 원본 배치·원장 그림 보기(rpc `eval_card_view`, 보기 전용) | 지금처럼(같은 보기 화면) | 전부 | 지정 과제만 |
| 지표 추가·이름·순서 | 적재 스크립트만(화면 없음) | | | |
| 평가담당 부여 | × | × | ○ | × |

**원장 그림(2026-11-25 결정 2)**: 평가담당에게 여는 `card-originals` 그림은 그 카드(활성·두 트랙)의 원본 배치 그림(`layout.bins[].key`, `hwp-…`)과 원장 JSON 그림 칸(`…image.src = images/<biz|imp N>/image_NNN.확장자` → 저장 이름 `<biz|imp N>-image_NNN.확장자`)이 가리키는 그림뿐입니다(`private.eval_card_original_ok`). 같은 폴더에 있어도 부서가 「한글 파일로 작성본 채우기」로 올린 `imp…` 그림(작성본 `card_versions`에만 쓰임)·현행화 반영 전 그림·하위 폴더는 열리지 않고, 정책에 앱 서버 표지(`private.app_write()`)가 걸려 Storage API 직접 호출도 막힙니다. 성과관리팀·관리자·지정 담당자는 기존 정책(`can_read_card`) 그대로.

화면 게이트 `requireEvalReader`·`requireEvalManager`는 `lib/evals/access.ts`, 서버 액션 가드는 정적 시험이 `app/(app)/evals` 전체를 훑습니다. 평가담당 지정은 「사용자」 옆 창 `setEvalManager`(관리자만). 「그 밖」에는 다른 평가구분의 평가담당도 들어갑니다. 한 사람이 과제 담당과 평가담당을 겸할 수 있고 권한은 합집합입니다.

## 4. 판형 JSON(`eval_kind_settings.page_format`, 모두 선택)

| 칸 | 뜻 | 쓰는 곳 |
|---|---|---|
| `paper` `{ name, widthMm, heightMm }` | 용지 | 화면 그대로 HWPX 쪽 정의 |
| `margins` `{ top, bottom, left, right, header, footer }` | 여백 mm | 개조식 원고 HWPX · 화면 그대로 |
| `body` `{ pt, lineSpacingPct }` · `refPt` | 본문·참고 글자 | 개조식 원고 · 분량 환산 |
| `volumeScale` | 분량 환산 보정값(없으면 판형에서 계산) | 쪽 → 엔진 높이 |
| `source` · `asOf` | 값의 출처 문서·확인일 | 화면 표시 |

판형 글자 규정은 **개조식 원고 내려받기에만** 적용합니다(2026-12-01부터 그 내려받기 경로는 없고 `gongmunOverride`·`draftToKcaHwpx` 라이브러리만 남음 — 화면 그대로는 쪽 정의 `pageDefOf`만 씀). 판형이 있으면 쪽 정의의 머리말·꼬리말을 0으로 두고 그 몫을 위·아래 여백에 더합니다(kordoc이 머리말 12.7mm를 늘 넣어 이중 계산되던 것 — 본문 = 용지 − (위 + 머리말) − (아래 + 꼬리말) = `gongmunBodyMm`). 화면 초안은 지금 모양이고 분량만 환산합니다(결정 Q2·Q3). 기본(경영관리·주요사업) 개조식 원고도 같은 방식으로 머리말·꼬리말 0(본문 시작 25mm — 2026-11-24 한컴 뷰어로 38mm 확인 뒤 사용자 결정).

**1차 초안 먼저 보기(2026-11-25)**: 지표 집필도 1차 초안 저장에 성공하면 곧바로 단계 `first_saved`를 남기고(`saveUnitFirstThenFill`의 `onFirst` → `markAiPhase`), 지표 화면은 보강이 끝나기 전에 1차 초안을 그리고 「1차 초안을 저장했어요 — 분량을 채우는 중」으로 보이며 그동안 직접 고치기를 막습니다(카드와 같은 부품 — `docs/design/report-draft.md` 「1차 초안 먼저 보기」). 지표 작업은 카드가 없어 화면이 주체 열쇠(`unit:<지표 id>`)로 작업을 찾습니다(`jobOfKey`).

**분량 셈(2026-11-24 표본 1~5차)**: 구성안·집필 분량 안내, 보강 목표(`evFillVolume`), 전체 분량 경고는 모두 **재료 있는(집필은 절이 선) 평가내용의 쪽만** 셉니다(「자료 필요」 판정 `evItemHasMaterial` 하나). 규정 쪽을 넘은 절은 보태지 않고, 배정의 125%를 넘은 지표는 빈 칸·반복 정리 보강을 부르지 않습니다(값 충돌만). **줄이는 단계는 없어서** 넘친 분량은 평가담당이 다듬습니다(사용자 결정). 1쪽 지표의 3열 표·긴 칸 글은 「최소 짜임 표」 참고 경고만 냅니다.

## 5. 적재(`pnpm evals:load`)

```
pnpm evals:load <회신.xlsx | 적재.json> [--kind 동반성장] [--overrides <덮어쓰기.json>] [--emit-actuals <폴더>] [--no-findings] [--dry-run | --diff | --write] [--force]
```

- 운영 관리 명령입니다(`DB_TARGET` 보호 대상 아님). **드라이런 → 사용자 승인 → `--write`**
- 회신 엑셀은 시트 이름·머리글을 요청서 표 머리와 글자 대조하고 다르면 멈춥니다. 「(예)」 줄과 보고서 작성 대상이 아닌 지표는 적재하지 않습니다
- 화면에서 고친 칸(지표 `pages`·`guide`·`item_notes`·평가내용별 `themes`·`points`·`pages`, 평가구분 `guide`·`page_format`·`meta` 원문 칸)은 DB 값이 파일과 다르면 `--force` 없이는 덮지 않고 「화면 수정이라 건너뜀」 줄로 보입니다(DB가 비어 있던 칸은 파일 값). 자료에서 빠진 지표는 지우지 않고 `active = false`

- 회신 엑셀은 시트 12개(붙임1-가~9, 작성 안내는 안 읽음)의 이름·머리글을 `lib/evals/reply-xlsx.ts` `REPLY_SHEETS`와 글자 대조합니다
- 본문 쪽(`pages`) = 할당 쪽 − 붙임3-나에서 「할당 포함 ○ · 2026 사용 ○」이고 그 지표에 붙는(지표마다 / 해당 지표만(순번)) 장의 쪽수
- 화면 수정 여부는 **값 차이**로 가립니다(DB 값 ≠ 파일 값이면 지킴 — `updated_by`는 화면 표시용, 2026-12-07 바로잡음)
- `--no-findings`: 평가의견(붙임8)을 싣지 않음 — 지표 `findings`·평가구분 `meta.findings`가 빈 배열
- 덮어쓰기를 합친 뒤 사업 방식 지표의 ◇ 한 줄을 평가내용마다 착안사항으로 넣음(`spreadProjectPoints`)

**적재 JSON**(`lib/evals/load.ts` zod, 모든 객체 strict — 모르는 열쇠 오류, 「원문 + 파생」 칸은 `{ raw, date }`·`{ raw, value }`)

| 묶음 | 주요 키 | DB 자리 |
|---|---|---|
| 맨 위 | `version`(1) · `year`(= `EVAL_YEAR`) · `kinds[]` · `units[]` · `skippedUnits[]` · `findings[]` · `actuals[]` · `materials[]` · `managers[]` | — |
| `kinds[]` | `kind` · `pageFormat` · `guide` · 원문 칸(`period`·`asOf`·`submitDue`·`draftDue`·`owner`·`basisDocs`·`held`·`reportUnit`·`unitPagesRule`·`template`·`typography`·`pageSize`·`totalPagesLimit`·`extraChapters[]`) | `eval_kind_settings`(`page_format`·`guide`, 나머지 `meta`) |
| `units[]` | `id`·`kind`·`no`·`sort`·`name`·`name2025` · `pages`·`parts`·`evals[]`(`no`·`title`·`pages`·`themes[]`·`note`·`points[]`)·`guide` · `itemMode`·`planSubject`(덮어쓰기) · 원문 칸(`group`·`officialNo`·`prev`·`type`·`priority`·`pagesAssigned`·`pagesBasis`·`prior`·`method`·`score`·`definition`·`criteriaAt`·`owners`) · `cards[]` | `eval_units` · `eval_unit_settings`(원문 칸은 `meta`) · `eval_unit_cards`(auto, `eval_no` 0) |
| `findings[]` | `kind`·`unit`(null = 공통)·`no`·`type`·`text`·`state`·`evidenceFile` | `eval_unit_settings.findings` · `eval_kind_settings.meta.findings` |
| `skippedUnits[]`·`actuals[]`·`materials[]`·`managers[]` | 건너뜀 사유 · 실적표 · 자료 목록 · 명단 | DB에 넣지 않음(`--emit-actuals`·대조 출력) |

**덮어쓰기 파일**(git 밖, 회신 양식에 칸이 없는 구조 값만): `kinds[kind].pageFormat`, `units[id].itemMode`(`"criteria"` 기본 · `"project"` = 평가내용 하나가 사업 한 건), `units[id].planSubject`(계획서 자체가 평가 대상). 모르는 열쇠는 오류.

## 6. 자료 파일 종류와 표지

| 종류 | 예 | 숫자 근거 | 표지 |
|---|---|---|---|
| ① 실적·통계·결과보고 | 실적 집계, 결과 보고, 실적표 | 예(원본일 때만) | — |
| ② 편람·지침·작성요령 | 지침 발췌본, 작성지침 | 아니오 | 기준 문서 — 근거 아님 |
| ③ 계획서·조치계획 | 추진계획 | 아니오(`planSubject` 지표에서만 **목표 근거**) | 계획(약속) — 실적 아님 / 평가 대상 계획 |
| ④ 전년 보고서 | 2025 제출본(지표별 분할) | 예(전년 값) | 전년 값 — 올해 값으로 쓰지 않음 |
| ⑤ 전년 평가 결과·지적 | 결과 통보문 | 아니오 | 평가 관점 |
| ⑥ 실사 질의응답 | — | 예(답변 수치) | — |
| ⑦ 기타 참고 | 타 기관 우수 보고서 | 아니오 | 사례 — 근거 아님 |

스캔본은 종류와 관계없이 숫자 근거가 아닙니다(그림 설명 글). 표지 이름은 `lib/evals/files.ts` `fileNoteOf` → 프롬프트 `files.note.*`, 요청 때 숫자 근거는 `materialIsEvidence`(칸 + 종류 + 스캔 + 그림 설명 글이면 끔). 첨부 표는 셋(`MATERIAL_TABLES` — 카드·보고서·평가구분 자료). 올리는 화면은 「글 전체가 외부 AI로 보내짐」을 알립니다.

**「AI에 보내지 않음」(`eval_materials.ai_excluded`, `20261125200000`, 2026-11-25 사용자 결정)**: 켠 파일은 구성안·집필·블록 고치기·보강·모양 바꾸기·질문 요청, 숫자 근거(known·planKnown)·인용 대조·다시 세기·재료 크기에 넣지 않고 목록·내려받기에만 남습니다(`prepareUnitDraft` → `splitAiExcluded`, 다시 세기는 `loadUnitBuild`). 막지 않고 초안 경고(「재료:」 참고)로 알리며, 초안이 쓴 파일을 나중에 켜면 「재료 바뀜」 한 줄이 나옵니다. 근거 칸과 함께 켤 수 없고(DB check) 그림 설명도 만들지 않습니다(보류 — 끄면 다음 요청 때 읽음). 외부 AI 확인은 켠 채 올릴 때는 받지 않고 **끌 때** 받습니다. 켜기 전에 만든 구성안·초안에 옮겨 적힌 글은 남습니다. 「민감」(`sensitive`)은 표시만 하고 동작을 바꾸지 않습니다(동반성장 핵심 근거가 민감으로 표시돼 있어 자동으로 빼지 않음).

## 7. 확정된 결정(2026-11-23)

| # | 결정 |
|---|---|
| Q2 | 판형·글자 규정은 개조식 원고 내려받기만. 화면은 지금 모양 + 분량 환산 |
| Q3 | 분량 환산 = 판형 계산 비율 + 7단계 실제 쪽수 보정(데이터) |
| Q4 | 3번 창의·선도의 사업 4건은 평가담당이 설정 화면에서 슬롯마다 지정(AI가 사업을 고르지 않음) |
| Q5 | 3번 초안은 지표 한 건(평가내용 4개 골격) |
| Q9 | `planSubject` 지표에서만 계획 숫자를 목표 근거로, 완료형이면 참고 경고 |
| Q10 | 새 track 지표 행은 가드 트리거로 로그인 사용자 쓰기 막음(적재 스크립트만) |
| Q1 | 외부 AI 입력: 자료를 올려 쓰는 것으로 운영 — 올리는 화면에 「글 전체가 외부 AI로 보내짐」 안내, 보내면 안 되는 파일은 「AI에 보내지 않음」(2026-11-25 §6) |
| Q6 | 평가담당은 「사용자」 화면에서 관리자가 지정(2026-11-26 지정을 모두 풀어 둠 — 오픈 때 다시 지정) |
| Q7 | 우수기관 보고서: 기관장평가는 지표별 발췌를 ⑦(구성안에만, §12)로 올림, 동반성장은 올리지 않음(13건 151만 자) |
| Q8 | 평가의견: 적재함(`findings` — 평가 관점 재료) |
| 2026-12-07 | 제목 글꼴은 회신 서식(HY헤드라인M)이 아니라 경영관리·주요사업과 같은 나눔스퀘어(기관장평가 `meta.typography`도 고침) · 동반성장 본문 글자 규정(휴먼명조 15pt)은 2026 작성지침을 본 뒤 정함 · 성과관리팀 검토 코멘트·현황 화면의 평가구분 진행은 넣지 않음 · 블록 고치기·질문·다른 모양은 카드 경평과 같이 요청 화면에서 바로 처리(백그라운드는 구성안·절 다시 짜기·집필+보강·자료 반영 고치기만) |

## 8. 엔진 인자

엔진 값은 `lib/evals/engine.ts`(`evPageMm`·`evLimits`·`evMinShape`·`evItemVolumeWarnings`) → 경영관리 함수 맨 뒤 인자·`MgReportInput.engine`. 안 주면 경영관리와 바이트까지 같습니다. 개조식 원고는 `draftToKcaHwpx(md, gongmunOverride(fmt))`(본문 pt는 □·ㅇ·- 단계 글자 전부, 참고 pt는 ※ 줄만).

## 9. 지침 두 자리(2026-11-25 지표별 메타프롬프트)

**지표 지침(`eval_unit_settings.guide`)이 그 지표 보고서의 주 작성 지시**(「지표 작성 지침」 — 구성·분량·강조할 것·피할 것)이고, 평가구분 공통 지침(`eval_kind_settings.guide`)은 최소로 두거나 비워 지표 지침에 없는 것만 채웁니다. 둘 다 근거가 아닙니다(숫자·인용 대조에 안 넣음, 지침에만 있는 사실·수치는 쓰지 않음). 승인된 구성안이 정한 절·블록·라벨이 지침보다 앞섭니다.

| 요청 | 지침 자리 | 만드는 곳 |
|---|---|---|
| 구성안(`report-outline-ev`) | 자료 블록 끝 = 재료(공통 파일 → 지표 파일 → 확정 원장·지표 재료 → 올해 실적 → 평가 관점) 뒤에 공통 지침 → 지표 작성 지침, 그 뒤 「평가 항목」·「도식 고르기」·「이번 요청 — 구성안」 | `lib/evals/materials.ts` `evMaterialsPrompt` |
| 집필(`report-draft-ev`) | 같은 자료 블록 끝, 바로 다음이 「승인된 구성안」 | 같음 |
| 분량 채움 보강(`report-block-ev`) | 블록 요청 tail 맨 앞(근거 절 뒤·「이번 요청」 바로 앞)에 지표 작성 지침만(`guide.fill`). 지표 지침이 비면 없음 | `guideFillLead` → `UnitCtx.fillLead` → `runMgFill` `deps.lead` |

- 예전(~11-24)은 공통 지침이 요청 맨 앞, 지표 지침이 공통 파일 뒤라 작업 요청과 17만 자쯤 떨어졌습니다(CE-5 표본). 긴 문맥은 지시를 자료 뒤에 둘 때 더 잘 따르므로 옮겼습니다. 집필·구성안 요청 글에는 캐시 표지가 없어 순서가 캐시에 영향을 주지 않고, 블록 요청은 근거가 cached·지침+이번 요청+블록이 tail이라 지침이 cached 밖(tail)에 있어 근거 캐시가 블록 고치기와 같은 바이트로 이어집니다(2026-12-09).
- 경영관리 보강(`writeMgDraftWork`)은 `lead`가 없어 요청 글이 바이트까지 같습니다(`mg-fill.test.ts`). 사람이 부르는 블록 고치기·질문에는 지침을 넣지 않습니다.
- 지표 작성 지침은 설정(`/evals/settings` — 평가구분 공통만, 탭 없음)의 공통 지침 아래 목록(줄을 펼쳐 바로 저장)과 지표 초안 작업대의 지침 창(`/evals/<지표>?guide=1`) 두 곳에서 고칩니다. 둘 다 액션 `saveUnitGuide`(guide만 보냄)이고, 지표 설정 창의 `saveUnitSettings`는 지침을 쓰지 않습니다(2026-11-26). 저장하면 설정·목록·작업대를 다시 그려(`app/(app)/evals/revalidate.ts`) 작업대에 「집필 뒤 재료가 바뀜」 알림이 바로 뜹니다.
- 운영 값 바꾸기: `data/evals/cmp/apply-guides.ts`(git 밖 — 기본 드라이런, `--write`는 백업 뒤 update만, 화면에서 고친 값을 덮어씀). 지침을 바꾸면 `guideHash`가 바뀌어 저장된 초안에 「집필 뒤 재료가 바뀜」 알림이 뜹니다.

## 10. 닫기 관례·사업 방식 재료 판정(2026-11-25)

- **성과 대주제 닫기**: 평가내용의 설정 대주제(`evals[].themes`) 중 성과를 맡는 대주제(`isOutcomeTheme` — 이름 끝 「추진성과」·「주요성과」 또는 「성과」 하나, `lib/reports/mg-outcomes.ts`)가 있으면 그 평가내용은 **그 대주제 절만** 닫기 관례·닫기 경고 대상입니다(사업개요·향후계획 등은 뺌). `evCloseThemes` → `MgDraftContext.closeThemes` → 구성안·초안 `mg.closeThemes` → `unclosedPartKeys`·`isCloseTarget`(구성안 점검·집필 점검·다시 점검 공용), 요청 글은 `close.themes`(`mgClosePrompt`). 문장형 「…흑자전환 성과」·「추진내용 및 성과」는 성과 대주제가 아님. 성과 대주제가 없는 지표·경영관리는 지금 그대로(열쇠 없음 — 바이트 불변). 시험 `lib/evals/close-themes.test.ts`
- **사업 방식 재료 판정**(`evItemHasMaterial` — 자료 블록 묶음 머리·구성안 분량 안내 `evVolumeItems` 공용): 그 평가내용 번호의 파일·원장 **또는 지표 공통 파일(eval_no 0)**이 있으면 재료 있음. 공통 파일 몫만 있는 평가내용은 머리 `items.group.shared`(「위 지표 공통 재료에서 이 평가내용 몫을 찾아 씀」). 사업명 칸을 쓰는 지표(`item_notes`에 사업명이 하나라도 있음 — SG-3)는 사업명 없는 평가내용을 늘 「자료 필요」로(AI가 사업을 고르지 않음). 사업명 칸을 쓰지 않는 지표(CE-10·11)는 평가내용 제목이 곧 대상(성과지표)
- **보강이 숫자를 지우지 않음**(2026-11-25 블라인드 비평 C2): 평가구분 보강(`MgFillInput.subject = "unit"`)은 숫자 블록(`holdsFigures` — 수치 표·막대 표·추진실적 열 표·막대·수치 띠)을 반복 수치·반복 문장의 빼는 쪽으로 고르지 않고(`repeatsOf`·`sentencesOf`), 숫자 칸을 말로 바꾼 판은 받지 않음(`figuresBlurred` — 값 충돌로 버린 값 칸은 예외). 경영관리 보강은 그대로
- **수치 표 칸 덜 자름**: 평가구분 집필 검증·보강·블록 고치기의 블록 정리(`cleanBlocks` opts.unit)는 수치 표 행 머리 80·값 칸 120자까지 두고, 넘으면 닫히지 않은 괄호 앞에서 끊고 「표 칸」 경고(막힘). 경영관리·주요사업은 40·60자 그대로
- **빠진 절 되살리기**(2026-11-25 C2 r2): 집필이 승인한 절을 통째로 빠뜨리면 평가구분 보강(`runMgFill` subject unit)이 그 절 첫 구성안 블록을 빈 모양으로 끼워 `fill.missing`으로 채우고 절을 세움(`missingParts` — 성과 대주제 먼저, `withPart`), 나머지 블록은 빠진 블록 되살리기가 이어서. 「구성안: 승인한 절 …」 경고는 보강 뒤 다시 셈(`missingPartsWarning`). 경영관리는 그대로
- **넘친 평가내용은 보강하지 않음**: `evFillVolume`이 쪽 근거와 상관없이 이미 배정을 채운 평가내용의 절을 hold(목표 셈은 예전 그대로) — 보강 고르기·받기가 그 절 블록을 늘리지 않음. 줄이기 기능은 없음
- **모자란 평가내용도 보강**(2026-11-25 사용자 결정 — CE-5 a8 평가내용 1·2·3 = −29%·+12%·−11%인데 전체 94%라 평가내용 1이 한 번도 보강되지 않음): `evFillVolume`이 쪽 있고 절이 선 평가내용 중 어림이 배정의 −25%(`MG_VOLUME_BAND`) 밖인 것의 절마다 (배정 − 어림) ÷ 절 수를 `lack`으로 냄(쪽 근거 「규정」·절이 선 쪽 있는 평가내용이 하나뿐이면 안 냄 — 열쇠 없음). 전체 「부족」 판정(배정 × 0.9)은 그대로. 고르기(`pickFillTargets`)는 그 절의 보강할 수 있는 블록을 골라 평가내용마다 모자란 mm를 전체 남은 분량보다 먼저 나눔(`shareLack` — `MG_FILL.shareMin` 이상이 되는 최소 개수, 절을 돌아가며 줄 수 적은 블록부터, 절에 빈 칸 블록뿐이면 그 블록도; 나눈 만큼 전체 남은 분량에서 뺌). 어림이 목표의 125%를 넘었거나 반복 정리 라운드면 보지 않음. 전체는 차고 이것만 남은 라운드는 보강 한 번에 2번까지(`LACK_ROUNDS`, 1회차 포함 — 2회차부터는 그 몫을 받은 블록만). 받기(`acceptFill`)는 그 평가내용이 배정의 125%를 넘게 되는 판(`FillVolume.over`)을 거절. 경영관리(분량 함수 없음)는 바이트 불변. 재현 `.team/lack/replay.ts`(git 밖)
- **추진성과 자리표시 없음**(2026-11-25 C2 r3): 추진성과 원장 보강(`mg-close.ts fillClosingOutcome`)은 평가구분에서도 원장 성과 줄이 없으면 【확인】 자리표시 블록을 끼우지 않음 — 구성안의 추진성과 블록이 초안에 없으면 분량 보강의 빠진 블록 되살리기가 구성안 재료로 다시 써 봄. 수치 표 열 머리도 `cleanBlocks` unit 상한(80자)·괄호 앞 끊기
- **절 표지 다시 매기기·괄호 지키기**(2026-11-25 C2 r3·점검기 `check-frame.py`): 평가구분 전체 구성안은 `cleanMgComposition`(`renumberMarks`)이 절 표지를 대주제마다 가부터 다시 매김(`renumberMgMarks` — 블록 at·coverage.part 열쇠도). 2단 라벨 표 하위 라벨(40자)·큰 라벨(80자)도 `cleanBlocks` unit 상한·괄호 앞 끊기, 개조식 원고의 인용 출처는 겉 괄호가 짝일 때만 걷음(`section-md.ts citeText` — 2026-11-25부터 경영관리·주요사업도 같은 규칙: 끝이 「…(…)」인 출처만 예전과 달라짐). 시험 `lib/evals/frame-checks.test.ts`
- **구성안 평가내용별 분량 묶음**(2026-11-25 사용자 결정 — AI 호출 없음): 평가구분 구성안(전체 `runUnitReportOutline`·절 다시 짜기·고른 안 `unitPartMerge`는 그 평가내용만)은 데이터 블록 넣기 뒤 `evPlanTrim`(`lib/evals/engine.ts`)이 평가내용마다 구성안 보통 모양 어림(`planHeight`)을 배정 ÷ `EV_PLAN_GROWTH`(1.2 — 표본 25칸의 집필 어림 ÷ 구성안 어림 중앙값 1.21), 블록 수를 ⌈환산 쪽 × `EV_PLAN_BLOCKS_PER_PAGE`(8)⌉ 안으로 묶음. 넘으면 블록 많은 절 뒤부터 덜 수 있는 블록을 덜고(닫는 추진성과·추진실적·성과 라벨·데이터 블록·수치 띠·사람 블록·절의 여는 블록은 지킴) 그 블록만 쓰던 재료는 같은 절 앞 블록으로 옮김 — 참고 「분량 맞추기」. 남은 넘침(구성안 어림 > 배정)은 막힘 「구성안 분량」(`evPlanVolumeWarnings` — 생성·사람 편집 저장·미리보기). 모자란 평가내용은 늘리지 않음(분량 보강이 맡음). 구성안 요청 `report-outline-ev/request.md#volume.tail`은 「영역·평가내용 쪽 목표의 약 80%」로 안내. 경영관리·주요사업 구성안은 부르지 않음. 시험 `lib/evals/plan-volume.test.ts`, 재현 `.team/nimpl/replay-volume.ts`
- **재료 있는 평가내용을 비우지 않음**(2026-11-25 사용자 결정 — 표본 a5 CE-5가 올해 실적이 없다고 평가내용 2를 「자료 필요」로 비움): 평가구분 구성안은 재료가 있는 평가내용(`evItemHasMaterial`)에 올해 실적이 아직 없어도 가장 최근 근거(전년 실적·진단, 시점 붙임)와 올해 계획(「계획」·「예정」)으로 설정 대주제의 절을 세우고, 올해 값은 need 재료 → 표·수치 띠 한 칸만 【확인: …】(`report-outline-ev` `items.tail`·system 1·2번, `report-draft-ev/inputs.md` 「올해 실적」). 절 없이 「자료 필요」로 두는 것은 「재료 없음」 표지(`items.group.none` — 평가 기준 방식도 재료 있는 평가내용과 섞이면 달고, 계획 평가 지표는 달지 않음)와 공통 재료에 그 몫이 한 곳도 없는 평가내용뿐. 재료가 있는데 절이 0개면 막힘 「재료: 평가내용 N에 재료…가 있는데 구성안에 절이 없습니다」(`evEmptyItemWarnings` — 전체 구성안 생성 때 셈, 앞머리 「재료:」라 화면·절 다시 짜기·사람 편집이 이어받음). 자동으로 다시 만들지 않음(AI 호출 — 사람이). 경영관리 카드 구성안은 예전 규칙 그대로. 시험 `materials.test.ts`·`engine.test.ts`

## 11. 요청 때 자료 정리 — 표 평탄화·절 나누기(2026-11-26)

맥락 전달 방식 검증(기관장평가·동반성장 권고 R1·R3·R4)을 범용 규칙으로 옮긴 것입니다. **모델이 읽는 자료 블록 글만** 정리하고, 저장 파일·숫자 근거(`evKnown`·`evBuild`)·인용 대조(`evidenceKey` — 원문 + 편 글)·「집필 뒤 재료가 바뀜」의 읽은 판(`fileStamp` — 원문 글자 수)·제목 수치 시점(`evYearSources`)은 원문 그대로입니다. 못 맞추면 지금 그대로(통째)입니다.

| 단계 | 규칙 | 코드 |
|---|---|---|
| 표 평탄화 | 자료 블록의 파일 글은 `flattenHtmlTables`(공통 지식·작성지원 첨부와 같은 함수) — HTML 표를 「칸 \| 칸」 줄로. 사라지는 숫자는 HTML 속성 값(colspan·rowspan·그림 파일 이름)뿐 | `materials.ts` `evModelText`·`evMaterialsPrompt` |
| 절 머리 찾기 | 구조만: 마크다운 머리(#), 내용 행이 하나뿐인 마크다운 표(한글·PDF 제목 상자), 60자 이하 단독 줄의 번호 표지(Ⅰ.·1.·가.·(1)·①), 꺾쇠·대괄호 표지(머리로만 대조, 절 끝은 안 정함). HTML 표 안·목차 점선 줄·문장 끝 줄은 머리가 아님 | `file-sections.ts` `fileHeads` |
| 이름 대조 | 같은 평가구분·같은 해 활성 지표의 **지표 이름·평가내용 제목·사업명**과 공백·기호·괄호 속 글·숫자를 빼고 견줌(`nameKey`). 이름은 전체 + 줄표·쌍점 조각 + 번호 낱말(「1-A」 등)에서 나눈 조각(8자 이상). 맞음 = 가장 긴 공통 부분이 머리의 80% 이상이고 이름 조각의 60% 이상. 두 지표 이상에 같은 조각은 안 씀. 문서·지표 이름 목록을 코드에 두지 않음 | `evTargets`·`fileSections` |
| 절 범위 | 맞은 머리부터 다음 같은 모양 머리 · 그 머리의 윗 단계 모양 머리(앞 같은 모양 머리보다 앞의 다른 모양 구조 머리) · 다음 맞은 머리 전까지. 같은 이름 머리가 뒤에 다시 나오면 앞의 것(목차 줄)은 절을 열지 않음 | `fileSections` |
| 판정 | 한 머리가 두 지표에 맞으면 그 파일 통째(모호) · 이 지표와 맞는 절이 없으면 통째(다른 지표 절만 있어도 — 계획 평가 지표의 계획서처럼 문서가 곧 평가 대상인 경우가 저절로 통째) · 있으면 **다른 지표 절만 뺌**(어느 지표와도 안 맞는 총괄·배점표·절차 절은 그대로) | `evFileView` |
| 평가내용 몫 | 사업 방식 지표의 평가내용 번호 0 지표 파일은 이 지표 평가내용(사업명) 절이 둘 이상이면 그 절을 평가내용 몫(요청 때의 가상 번호)으로 나눔 — 나머지는 번호 0. 자료 블록은 몫을 그 평가내용 묶음 아래에 같은 첨부 번호로 두고(`files.item.part`), 「다른 사업의 숫자」(`otherItemNumberWarnings`)가 몫 단위로 셈. 나눈 파일의 번호 0 몫은 빈 글이어도 남겨 「자료 필요」 판정(`evItemHasMaterial`)이 예전과 같음. 데이터(eval_no)는 바꾸지 않음(같은 파일 사본이 여러 행이라 요청 때 결정론으로) | `evFileView`·`evViewFiles`·`UnitCtx.itemFiles` |
| 표시 | 모델에게: 뺀 절이 있으면 「다른 지표를 다룬 절 N개를 빼고 넣었습니다」(`files.trimmed`). 화면: 지표 작업대 근거 자료 창 글자 수·자료 창 재료 크기 막대 = 보내는 글(`loadKindEstimates`의 `UnitEstimate.files` — §12) | `request.md`·`estimate-load.ts` |

- 대조 대상 지표는 준비 함수가 같은 평가구분 활성 지표 설정을 읽어 정함(`loadEvSiblings`). 못 읽으면 보기 없음 = 통째.
- 엔진 첨부 자리(`evDraftFiles` — 이야기 틀 신호·입력 크기 오류 문구)는 원문 글 그대로입니다.
- 판: `report-draft-ev` 집필 묶음만 바뀜(새 절 `files.trimmed`·`files.item.part`·`files.part.item`·`files.part.rest`). 시스템 프롬프트는 그대로라 캐시 접두는 같고, 지표 요청 글에는 원래 캐시 표지가 없음.
- 2026-11-26 운영 데이터 결정론 확인(AI 호출 없음): 18지표 구성안 자료 블록 합 283만 → 216만 자(−23.6% — 평탄화 −18.7%, 절 규칙 −4.9%), 동반성장 공통 2문서는 지표 블록 6/6·세부지표 절 7/7이 맞아 동반성장 지표당 −1.6만~−1.9만 자(SG-1은 추진계획 통째), CE-10·11은 계획서·편람·이행실적의 성과지표 절이 평가내용 몫으로 나뉨(CE-6·7·1·8·9 계획서는 통째). 숫자 근거·인용 대조 글 18/18 바이트 동일, 저장 초안 6건 구성안 재료 인용 136개 모두 줄인 글에서 찾음. 시험 `lib/evals/file-sections.test.ts`·`plan-check.test.ts`

## 12. 자료 범위·요청 크기 검사(2026-11-27)

**자료 범위(`eval_materials.unit_ids text[]`, `20261127110000`)**: 한 파일을 공통·한 지표·여러 지표에 쓸 수 있습니다(null = 옛 뜻 — 올린 자리 `eval_unit_id` 그대로, `{}` = 공통, 지표 id 목록 = 그 지표들). 판정은 `lib/evals/scope.ts`(`scopeOfRow`·`inScope`·`unitIdFor`)뿐이고 요청 준비(`prepare-unit.ts`)·다시 세기(`draft-recount-queries.ts`)·재료 바뀜(`changed.ts`)·자료 목록이 모두 이것으로 거릅니다(범위 밖 파일은 근거에서 빠짐). **평가내용 번호는 범위가 지표 하나일 때만**(DB check `eval_materials_units_slot` + `checkEvalMaterialFields`의 `units`). 확정된 지표 초안의 근거 파일은 범위·종류를 잠금(확정을 풀어야 고침). 올리기·고치기는 평가담당·관리자만(`finishEvalMaterialUpload`·`updateEvalMaterial`의 `unitIds`).

**크기 검사**: 올릴 때·범위(·종류·AI 제외)를 바꿀 때 저장 전에 영향받는 지표의 요청 크기를 다시 세어, 바꾼 뒤 **100%(`INPUT_BUDGET`)를 넘고 전보다 커지는 지표가 있으면 저장하지 않습니다**(올린 파일은 행·저장소 파일을 지움, 거절 문구·표는 `lib/evals/scope-view.ts overMessage` 하나 — 서버·화면 공용). 80%부터는 저장하되 알림(`near`). 못 세면 막지 않음(마지막 방어는 요청 때 `checkBudget`). 화면은 고르는 동안 `previewEvalMaterialSize`로 「지금 → 바꾼 뒤」 표를 미리 보여 줍니다. 표 줄·등급·막는 지표 판정은 순수 모듈 `lib/evals/size-rows.ts`(`SizeRow`·`sizeLevel`·`blockedRows` — `estimate.ts`가 다시 내보냄).

**재료 크기 계기 = 실제 요청 조립 함수 기준**(`lib/evals/estimate.ts` `estimateUnit`, 읽기는 `app/(app)/evals/estimate-load.ts` `loadKindEstimates`): 따로 식을 두지 않고 `evAssemble`로 조립한 입력을 `mgOutlineAsk`·`mgDraftAsk`(+ 시스템 글)에 넣어 만든 글의 길이를 잽니다. 구성안·집필 중 큰 쪽이 계기 값이고 확정 과제 원장(Q6)을 포함합니다. 목록의 「재료 크기」 칸은 늦게 그림 — 목록은 먼저 뜨고 칸만 Suspense 안에서 `size-cell.tsx` `loadEstimatesOnce`(React.cache, 읽기 한 번)를 기다림(매칭 옆 창이 열렸을 때만 목록이 그 값을 기다림). 집필의 구성안 글은 저장된 승인 구성안(없으면 `PLAN_ALLOWANCE`). 옛 계기(`materialMeter`·`loadSentChars`·`settings/data.ts sizeRows`)는 없앴습니다. 검산 `scripts/eval/est-check.ts`(수동, 운영 DB 읽기만)가 ctx-size가 잰 실제 요청과 견줍니다(구성안 ±600자·집필 1% 또는 2천 자).

**⑦ 타 기관 사례는 구성안에만**: 구성안 요청에는 본문이 들어가고, 집필 자료 블록(`stage: "draft"`)에는 첨부 줄만(프롬프트 `files.note.peer.draft` — 번호·첨부 수는 그대로). 블록 고치기·보강 근거에는 원래 없고 인용 대조는 원문.

**기존 중복 합치기**: 같은 파일이 지표마다 따로 올라간 행을 한 행의 범위 목록으로 합치는 `scripts/evals/merge-materials.ts`(드라이런 기본 — 결과 표만 냄). `--write`는 `--group`·`--all`과만 쓰고 범위 칸이 없으면 쓰지 않으며, **운영 DB에 쓰므로 사용자 승인 뒤 `db:push`(`unit_ids` 칸) 다음에만** 실행합니다.
`node --conditions=react-server --env-file-if-exists=.env.local scripts/evals/merge-materials.ts [--kind 기관장평가] [--group <묶음>|--all] [--write]`

## 13. 목록 모아 보기·한 권 내려받기·화면 다듬기(2026-12-07)

- **전체 쪽수**: 목록 통계 막대에 지표 쪽 배정 합 / 초안 어림 합 / 한도(`meta.totalPagesLimit`). 어림은 작업대 분량 칩과 같은 셈(`lib/evals/overview.ts pageTotals`·`draftPages`). 합은 지표 본문만이라 **한도를 넘을 때만 경고**하고 「한도 안」은 판정하지 않음(동반성장 85쪽은 앱이 안 쓰는 장 포함 — 원문을 한 줄로 보임).
- **【확인】 모아 보기**: 통계 막대 「【확인】 N곳」 → `/evals?todo=1` 옆 창(지표 → 평가내용 → 블록, 읽기만 — 성과관리팀도). 자리표시 셈은 카드 경평 「채울 것」과 같은 규칙(초안마다 같은 문구 한 번, `unitTodos`). 블록 앵커는 없어 줄은 지표 작업대로 이음. 초안 spec은 Suspense 안에서만 읽음.
- **한 권 내려받기**: 보고서 단위 원문이 「한 권」인 평가구분(`meta.reportUnit` — `lib/evals/kind-volume.ts isSingleVolume`, 이름 분기 없음)은 목록 머리 「HWPX 한 권」(`components/evals/kind-hwpx-download.tsx`, 초안이 하나라도 있을 때)이 숨은 사본 GET `/evals/html?kind=sg&for=hwpx`를 떠서 POST `/evals/hwpx?kind=sg`로 보냄 — 지표 하나와 같은 범용 DOM 변환·판정, `requireEvalReader`(성과관리팀도 받음). 사본(`lib/evals/kind-copy.ts`)은 지표 순서(sort → id)대로 지표마다 새 쪽 = 지표 이름 띠 + 지표 하나 사본과 같은 본문, 초안 없는·그리지 못한 지표는 자리만, 판 = 지표별 판 묶음 해시(바뀌면 409). 글자 규정은 2026 작성지침 뒤(지금은 화면 그대로). 접속 기록 `eval_kind_hwpx_screen`.
- **화면**: 작업대 머리의 지침·과제 매칭·자료는 1680px 미만에서 아이콘 + 수(이름은 aria-label·title — 긴 지표 이름이 잘리지 않게). 도구줄 칩은 가로 스크롤 없이 줄바꿈, 요청 칸 첨부 칩 줄은 두 줄까지(넘치면 안에서 스크롤 — 초안 없는 지표에서 요청 칸이 화면 밖으로 밀리지 않게, 카드 경평 초안도 같음). AI 사용량의 지표 요청은 지표 번호·이름으로 보이고 작업대로 이음(`lib/admin/usage-unit.ts`).
- **재료 크기 칸 속도**: 봉투 그림자 글(`lib/ai/envelope.ts shadowOf`)에 한글 음절·인쇄 ASCII 빠른 길(결과 같음 — 계산 약 30% 감소). DB에서 파일 글을 받는 시간은 그대로.
- **설정 화면 편집 확장**(마이그레이션 `20261207100000` — `eval_unit_settings.evals`·`eval_kind_settings.page_format`·`meta` 열 권한만, 정책은 그대로): 지표 설정 창(`?unit=1`)에서 평가담당·관리자가 평가내용마다 사업명(사업 방식만)·쪽(0.5쪽)·대주제 목록(이름·순서·추가·삭제, 12개까지)·착안사항을 고침 — 번호·제목·개수는 편람 고정(`mergeEvalItems`), 쪽 합 ≠ 지표 쪽수면 알림만(`lib/evals/eval-pages.ts evalPagesNotice`). `/evals/settings`에서 판형(`saveKindPageFormat`)·원문 칸 12개(`KIND_FIELDS` — 실적 기간·기한·전체 쪽 한도·글자 등, `saveKindFacts`)를 고침(findings·extraChapters는 적재 그대로). 성과관리팀은 읽기. **db:push가 배포보다 먼저**(아니면 지표 설정 저장이 통째로 실패).
- **재료 바뀜(대주제·평가내용 쪽)**: 초안 `spec.ev.items`(쓸 때의 평가내용별 대주제·쪽, 2026-12-07부터)와 지금 설정을 견줘 「평가내용 N의 대주제가 …」·「평가내용별 쪽이 …」를 알림(`lib/evals/changed.ts`). `items`가 없는 옛 초안은 견주지 않음.
- **분량 보강 다시**: 작업대 더보기(초안 있음·구성안 승인·평가담당·관리자·확정 아님) → 저장된 초안에 집필 뒤와 같은 분량 채움 보강만 한 번 더(작업 종류 `fill`, 마이그레이션 `20261207110000` db:push 먼저 — 상세 `report-draft.md` 「경영관리 분량 채움 보강」의 「다시」).

## 14. 그림 판독·올릴 자료·목록 칸(2026-12-07 저녁 — 사용자 결정)

- **그림 판독**(전 트랙 공용 — 상세 `ai-assist.md` 「첨부 그림 판독」·`report-draft.md` 「숫자 세 상태」): 그림 파일·스캔 PDF·문서 속 그림을 API로 읽어 판독 구간(`lib/ai/image-reads.ts`)을 그림 자리에 끼움. 평가구분 자료도 **그림 파일·스캔본을 숫자 근거로 켤 수 있음**(`evidenceAllowed`가 스캔 여부를 안 봄, DB check `eval_materials_evidence` 완화 — 20261207120000). 판독 수치는 사람이 확인(`/materials/check`)하기 전까지 「확인 전」. 「집필 뒤 다시 읽음」은 도장의 글자 수만 대조(`stampChars` — 판이 바뀌어도 알림이 쏟아지지 않게).
- **올릴 자료**(`lib/evals/upload-needs.ts uploadNeeds`): 구성안 자료 필요(coverage·구성안 경고 원문)·【확인】 수·범위 안 파일·실적 기간·확정 매칭으로 빈칸 줄(「’26 실적 근거 파일 0개」·「① 기준일이 실적 기간 밖」·「확정 매칭 0건」)과 평가내용별 항목을 셈. 자료 창 맨 위 「올릴 자료 N」, 「이 자료 올리기」 = 주소 `need=`로 올리기 양식 미리 채움(①·숫자 근거·이 지표·평가내용·기준일 강조). 작업대 「실적 자료 올리기」는 평가내용별 한 줄(`TodoInput.unitNeeds`, 링크 = 자료 창 그 항목). 초안 시각은 구성안대로 쓴 초안이면 승인 시각.
- **올린 뒤**: 「재료 바뀜: 집필 뒤 올린 파일 N건 — 「자료 반영 고치기」로 반영」(참고 — `lib/evals/changed.ts`, 숫자 근거·근거 목록 밖·초안 뒤). 새로 올린 파일은 근거 고르기에 저절로 들어감.
- **목록**: 「초안」 칸 = 지표별 어림/배정쪽(`unitVolume` — 작업대 분량 칩과 같은 ±25% 판정·통계 합과 같은 값) + 【확인】 N, 목록 위 한 줄 `pageNote`(원문은 title), 통계 【확인】 수는 기본 글자색.
- **과제 매칭**: 사업 방식 지표에서 사업명이 빈 평가내용 슬롯은 평가내용 제목(무게 2)·착안사항·지표 이름·정의로 추천하고 「사업명이 없어 평가내용 제목으로 추천」 표지(예전엔 후보 0 — CE-10·11). 겹친 낱말 1개뿐인 추천은 접고, 「확정」은 보조 단추, 행마다 「추천」 딱지 없음.
- **작업대**: 도구줄 범위 칩은 지표면 공식 번호(지표 이름은 머리에 — 1280·1512px 겹침 해소), 옆 창 제목은 창 이름(지표 설정·과제 매칭·자료 — eyebrow 지표 번호·이름), 지표 확정 창에 「확인 안 한 그림 수치 N개」(확정은 막지 않음), 할 일 「그림 수치 확인」.

## 15. 소스 검토 후속(2026-12-09 — 사용자 결정)

- **구성안 블록 상한**: `evLimits(평가내용, 대주제, 환산 쪽)`의 블록 상한 = max(32, 절 × 3, `planBlockCap(환산 쪽)`) — 같은 요청의 분량 안내(쪽당 6개)보다 작지 않음(예전 CE-1은 「36개 이하」와 「72개 안팎」이 함께 나갔음). 환산 쪽은 `evEqPages`(쪽 × pageMm ÷ 판면)
- **절 다시 짜기 분량 묶음**: `evPlanTrim(…, { only, prev })` — 다시 짜기 전 구성안(prev)에서 그 평가내용이 이미 넘쳐 있었으면 상한을 그 어림까지 올려, 더 넘치게 된 몫만 덞(고른 짜임을 깎지 않음)
- **구성안 근거 파일이 지워졌을 때**: 절 다시 짜기·여러 안·고른 안 반영도 승인처럼 「구성안을 다시 만들어 주세요」(`OUTLINE_MATERIAL_GONE_MSG`)
- **지침 저장 충돌**: `saveUnitGuide`·`saveKindGuide`는 양식을 불러올 때의 지침 판(`base` = `guideHash`)과 지금 지침이 다르면 저장하지 않고 `GUIDE_CONFLICT_MSG`, 같으면 `updated_at` 조건으로 씀(`guideConflict`). 기준은 지침 글이라 쪽수·사업명 저장은 충돌이 아님
- **요청 크기 어림에 블록 요청**: `estimate.ts` 어림 = max(구성안, 집필, 블록) — 블록 = 블록 시스템 글 + `blockEditPrompt` 근거(원장 카드 글 두 벌 + 숫자 근거 글) + 지표 작성 지침 + `BLOCK_ALLOWANCE`(블록·요청 몫 어림 8,000 — 실측 아님). 목록·자료 창·올릴 때 검사가 같은 값
- **도식·틀 후보 신호**: `lib/evals/hints.ts evHintInput` — 이 지표 파일 → 지표 공통 → 평가구분 공통 순, 다른 지표 절을 뺀 글(`evModelText`), 카드 + 파일 글 6만 자(`HINT_TEXT_MAX`) 상한, 원장 목표·예상 표지 글 제외. 도식 후보(`sectionHints`)와 틀 후보(`MgReportInput.hintInput` → `mgStoryHintsFor`)·요청 크기 어림이 같은 함수. 자료 블록·숫자 근거 글은 그대로
- **「재료 바뀜」 근거 여부**: 집필 때 근거 목록 eval 항목에 `evidence`(그때 숫자 근거 여부)를 남기고, 지금 칸 판정(`materialIsEvidence`)과 다르면 「근거 여부 바뀜」 한 줄. 기록 없는 옛 초안·옛 그림 설명 글은 견주지 않음
- **원장 계획 칸**: `evLedgerEvidence`가 주요사업 `plan.lines`([Plan] 조치 및 개선방향)·경영관리 `feedback.rows[].plan`·`findings.rows[].plan`('26년 개선방안)을 목표 근거(`ledgerTargets`)로 옮겨 완료형으로 쓰면 「계획 수치 완료형」 경고. '25 지적 칸(주요사업 `act.findings`·경영관리 `findings.rows[].finding`)은 실적 근거 모음에서 빼고 인용 대조(`quoteOnly`)에. 단 숫자 대조(`knownNumbers`)는 지표 재료 카드 글 전체를 보므로 지적 칸 숫자는 「없는 숫자」가 되지는 않음(카드 글은 그대로 — 모델이 지적을 읽어야 함)
- **분량 보강 지침 자리**: §9 표 「분량 채움 보강」 줄

## 16. 재생성 분석 후속(2026-12-11 — 사용자 승인 「추천안대로」)

초안 18개를 초기화하고 CE-1·CE-5·SG-1·SG-3을 로컬 CLI로 다시 만들어 분석한 뒤(`.team/ev11/`, 기록 `data/evals/cmp/run/e1211/` — git 밖) 높음 5건과 지침을 고쳤습니다.

| 문제 | 고친 것 |
|---|---|
| 운영 보강 0건 위험 — 첫 보강 블록 어림이 집필 시간이라 Vercel에서 집필이 약 325초를 넘으면 보강·빠진 블록 되살리기가 0건 | `runMgFill` 첫 어림 = min(집필 ms, `MG_FILL.blockSec` 60초). 넘기는 `firstMs`는 그대로. 경영관리 Vercel 보강도 더 돎 |
| 평가내용별 분량 쏠림 — 구성안 모자람을 안 봄, 보강 몫이 평가내용을 무시(SG-3 평가내용 1 몫이 3으로 가 규정 +10%) | `evFillVolume`: lack = 배정 × 0.9 미만(규정 포함), over = 규정 100%·그 밖 125%, `itemRoom`(평가내용 남은 몫) 안에서만 전체 몫. `evPlanVolumeWarnings`: 구성안 × 1.2 &lt; 배정 × 0.75면 「구성안 분량 …의 NN%입니다」(참고 — 넘침 「구성안 분량」은 막힘). 규정 평가내용의 모자람 몫은 배정의 95%까지(상한 100% 거절을 피함) |
| 구성안 분량 안내가 대주제 수·평가내용 블록 수를 안 줌 | `mgVolumePrompt`: 평가구분 구성안 묶음일 때만 절 하한 = 재료 있는 평가내용의 설정 대주제 수 합(`MgItemPages.themes`), 평가내용 줄에 「블록 약 N개」(지표 작성 지침이 블록 수를 정한 평가내용은 지침을 따르고 모자란 높이는 칸으로 채움) |
| 「규정 — 넘기지 않음」 고정 문구 | 쪽 근거(`pagesBasis`, `assemble.ts`가 지표 맥락 `basis`로)가 「규정」일 때만 「넘기지 않음」, 그 밖은 「±25% 안」 — `report-outline-ev`·`report-draft-ev`의 `volume.limit.*`·`volume.items.loose`·`volume.item`(`EV_OUTLINE_SECTIONS`·`EV_REQUEST_SECTIONS`) |
| 보강 「새 반복」 거절 낭비 — 되풀이 금지 목록 상한 20/8 | `avoidList`: 이 블록에 쓰면 바로 반복이 될 수치는 상한 없이 먼저, 나머지 20개. 「새 반복」 거절 까닭은 다음 라운드 그 블록 목록 맨 앞(`avoidBy`) |
| 표 재료 열 오독(SG-1 ’25 실적 자리에 목표 칸 값, 원문 확인·없는 숫자 둘 다 통과) | `cleanMaterials` → `lib/reports/table-claims.ts`: 재료 글이 시점·구분을 말한 수치는 첨부 HTML 표 같은 행 그 열 값과 대조, 그 값이 같은 행 다른 칸에 있을 때(열 오독)만 found=false(구분 없이 시점만 붙은 전년 값은 같은 글에 더 늦은 시점이 있을 때 실적으로 보고, 그 시점 목표 칸 값과 같고 실적 칸과 다를 때만 · 재료 값에 %가 없으면 % 칸은 뺌) + 「재료: 표 칸이 다름」(참고) — 세 트랙 공용, 첨부 표가 없거나 시점 수치가 없으면 그대로 |
| 올해 실적 【확인】 규칙 셋 충돌(앱 머리·지침 §6·경고) | `report-draft-ev` `plan.materialsHead`를 자기 글로: 【확인】은 표 칸·수치 띠 칸에만, 띠는 한 칸만, 문장 줄 안 됨. `yearIssues` 평가구분 교정 문구 「그 띠의 한 칸만」 |
| 성과 띠가 ’25 값으로 채워짐·절 제목이 ’25 수치로 결론 | `yearIssues` `outcomeAt`: 성과 대주제 절(`isOutcomeTheme`·설정 성과 대주제)의 띠만 전년 칸 과반이면 「올해 실적: 성과 수치 띠…」(참고). `pastTitleIssues`: 절 제목이 전년 시점으로 끝나면 「제목 수치 시점」(참고) — 모두 `unit`만 |
| 데이터 블록이 ’25 묶음을 성과 절 끝에 넣음 | `addMgDataBlocks(…, year)`: 평가구분은 전년 묶음을 성과 대주제 절에 넣지 않음(경영관리 호출은 year 없음 — 그대로) |

- 지침(DB) 고침: 공통 지침 두 곳에 「올해 근거가 없으면 절 제목에 ’25 수치를 결론으로 쓰지 않음」, CE-1 위기 대응은 경영 위기만(안전·재난은 CE-5), CE-5 평가내용 1은 추진성과로 닫음, SG-1 성과지표 행 출처·추진성과 칸은 ’26만, SG-3 정성 실적·기관 예산·연구 실적 기준, 【확인】 자리 앱 규칙에 맞춤. 사본 `data/evals/cmp/guides/g1211/`, 백업 `data/evals/cmp/backup/guides-*-2026-12-11T01-06-16-*.json`(git 밖).
- 하지 않은 것: 보강 몫 상한·막대 표 몫 제외(EC#5), 경고 오탐(`numKey` 61.0·감액·감사 지적·PDCA 첫 절), 「분량 −N%」 등급, 보강 원장 사실 평가내용 가르기 — 오픈 뒤 목록.
