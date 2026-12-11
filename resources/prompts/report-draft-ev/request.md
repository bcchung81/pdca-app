평가구분 지표 초안 요청 글의 고정 문구입니다(구성안·집필이 함께 씀 — 자료 블록 머리). 조건·반복·셈은 코드가 합니다.
경영관리 report-draft-mg/request.md와 같은 절(코드가 같은 값으로 채움 — 자리표시는 경영관리 절의 것만 씀)에 평가구분 절(guide.*·files.common.head·files.unit.head·ledgers.head·files.note.*·items.group*·mode.*·volume.items·volume.item·volume.min)을 더했습니다.
카드·경영관리 낱말이 없는 절은 경영관리 글을 끼우고, 있는 절은 일반 문구로 새로 썼습니다. 지침 글({{kindGuide}}·{{indicatorGuide}})은 비면 코드가 그 절을 넣지 않습니다(lib/evals/guide.ts).
지침 두 자리(guide.kind·guide.indicator)는 재료(파일·원장·지표 재료·올해 실적·평가 관점) 뒤, 작업 요청 앞에 옵니다(lib/evals/materials.ts). guide.fill은 분량 채움 보강 요청 맨 앞(「이번 요청」 바로 앞)에 붙는 지표 작성 지침입니다(lib/reports/mg-fill.ts MgFillDeps.lead).
files.note.peer.draft는 집필 요청의 자료 블록에서 타 기관 사례(⑦) 파일 본문 대신 남기는 첨부 줄 표지입니다(구성안 요청에는 본문을 넣음 — lib/evals/materials.ts stage draft).

<!-- @header -->
보고서: {{year}}년도 「{{indicator}}」 지표 실적보고서 초안 — 승인된 구성안의 평가내용·대주제·절
앱이 붙일 마커: {{markers}}

「지표 재료」 — {{asOf}} · 칸 경로 | 글
{{card}}

<!-- @markers.none -->
{{> report-draft-mg/request.md#markers.none}}

<!-- @pdca.head -->
「PDCA 뼈대」 — 앱이 위 「지표 재료」의 칸을 PDCA 단계로 나눈 것입니다(P = 전년 평가의견·보완점과 개선방안·목표, D = 추진내용·월별 실적, C = 추진성과와 점검·리스크 대응을 적은 줄, A = 따로 적힌 칸 없음). 줄 글은 재료 그대로이고 [ ] 안은 칸 머리입니다. 단계마다 쓸 재료의 출발점으로 쓰되, P의 개선방안·목표는 계획이라 실적으로 쓰지 않습니다.

<!-- @pdca.stage.P -->
P 문제·계획({{count}}줄) — 전년 평가의견·보완점과 그 개선방안, 목표:

<!-- @pdca.stage.D -->
{{> report-draft-mg/request.md#pdca.stage.D}}

<!-- @pdca.stage.C -->
{{> report-draft-mg/request.md#pdca.stage.C}}

<!-- @pdca.stage.A -->
{{> report-draft-mg/request.md#pdca.stage.A}}

<!-- @pdca.item -->
{{> report-draft-mg/request.md#pdca.item}}

<!-- @pdca.empty -->
- 재료에 없음 — 근거(파일·원장)에 있으면 쓰고, 없으면 지어내지 않고 「자료 필요」(need)로 남기거나 생략합니다

<!-- @skeleton.head -->
「전년도({{priorYear}}) 보고서 구성」 — 이 지표의 평가내용 → 대주제(→ 절) 제목입니다(평가내용 번호는 올해 지표 설정의 번호, 제목만이고 글은 없을 수 있음 — 대주제 골격으로 씀):

<!-- @skeleton.line -->
{{> report-draft-mg/request.md#skeleton.line}}

<!-- @skeleton.defaults -->
- 이 초안의 평가내용: {{evals}}

<!-- @skeleton.none -->
(전년도 보고서 구성이 없습니다 — 평가 기준의 평가내용·평가기준으로 대주제를 세웁니다)

<!-- @actuals.head -->
「올해({{year}}년) 실적 재료」 — 앱이 지표 재료에서 뽑은 올해 실적입니다(보고서 작성일 {{today}} — 자료의 작성 시점이 아님, 그 뒤 실적은 아직 없음). 추진실적·핵심 수치·추진성과는 여기 있는 올해 값부터 쓰고, 여기 없는 올해 값은 수치를 근거로 쓰는 자료(「수치를 근거로 씀」 파일·확정 매칭 과제 원장)에서 찾아 적힌 시점·값 그대로 씁니다. 두 자료의 값이 다르면 더 최근 시점의 값을 씁니다. 근거가 아닌 자료(지침·계획·전년 평가 결과·타 기관 사례)의 수치는 이 지표 실적으로 쓰지 않습니다.

<!-- @actuals.kpi -->
{{> report-draft-mg/request.md#actuals.kpi}}

<!-- @actuals.kpiExpected -->
{{value}}(예상 칸 — 실적이 아니라 예상)

<!-- @actuals.kpiNone -->
재료에 없음 — 수치를 근거로 쓰는 자료에 이 지표의 ’{{yy}}년 값이 있으면 그 값·기준 시점 그대로, 없으면 【확인: ’{{yy}}년 {{name}}】

<!-- @actuals.kpiOutcome -->
{{value}}(정량 성과 칸 — 적힌 시점·값 그대로)

<!-- @actuals.outcomeHead -->
- 정량 성과 칸 중 올해 실적이 든 줄(적힌 시점·값 그대로 씀):

<!-- @actuals.outcomeItem -->
{{> report-draft-mg/request.md#actuals.outcomeItem}}

<!-- @actuals.monthlyHead -->
- 월별 실적 중 수치가 든 줄(모두 올해 실적이므로 쓸 때 ’{{yy}}.월 시점을 붙임):

<!-- @actuals.monthlyItem -->
{{> report-draft-mg/request.md#actuals.monthlyItem}}

<!-- @actuals.monthlyNone -->
- 월별 실적에 수치가 든 줄이 없습니다 — 올해 값이 필요한 자리는 수치를 근거로 쓰는 자료의 다른 올해 성과로 채우고, 표 칸·수치 띠 칸 일부만 【확인: …】 자리표시로 남깁니다(수치 띠는 그 띠의 한 칸만, 전년 값·목표로 채우지 않음).

<!-- @lens.head -->
「평가 기준·평가위원 관점」 — 평가위원이 이 지표를 읽고 점수를 주는 기준과, 지난해 평가위원이 짚은 것입니다. 평가 논점을 정하는 근거로 쓰고, 여기 적힌 수치·다른 기관의 사실은 이 기관 실적으로 옮기지 않습니다

<!-- @lens.group.criteria -->
[평가 기준] 이 지표의 지표정의·평가내용(배점)·평가기준(착안사항)

<!-- @lens.group.critiques -->
[전년 평가의견] 이 지표와 평가구분 공통에 대한 전년 평가위원 의견 — 관련 의견은 올해 무엇을 바꿔 무엇이 달라졌는지로 답하되, 절을 의견으로 열지 않고 그 의견을 실제로 해소하는 블록 하나에서만 보입니다. 의견 속 수치는 근거가 아닙니다

<!-- @lens.group.survey -->
[실사 질문] 평가위원이 실사에서 물은 것과 기관 답변 — 질문은 올해 보고서가 미리 답할 것이고, 답변의 사실·수치는 그 해 시점을 붙여 쓸 수 있습니다

<!-- @lens.group.peers -->
{{> report-draft-mg/request.md#lens.group.peers}}

<!-- @lens.item -->
{{> report-draft-mg/request.md#lens.item}}

<!-- @lens.itemPlain -->
{{> report-draft-mg/request.md#lens.itemPlain}}

<!-- @prior.head -->
「전년도({{priorYear}}) 보고서 — 고른 평가내용의 절」 {{count}}개 — 과거 실적(PDCA의 이전 단계)과 짜임의 근거. 사실·수치를 쓰면 반드시 시점(’{{priorYY}}년 등)을 붙입니다

<!-- @prior.item -->
{{> report-draft-mg/request.md#prior.item}}

<!-- @prior.titleOnly -->
[전년 {{n}}] {{label}} — (제목만 — 전년 본문은 표지 「전년 보고서」 파일이 있으면 그 글에 있음)

<!-- @prior.tail -->
{{> report-draft-mg/request.md#prior.tail}}

<!-- @files.head -->
「첨부 자료」 {{count}}건 — 평가담당이 이 지표에 모은 파일의 전체 글(자르지 않음 — 이 초안에만 씀). 자료마다 이름 뒤의 표지가 그 자료를 어디에 쓸지 정합니다(「자료 표지」). 본문이 「[그림 설명」으로 시작하는 자료는 원본 글이 아니라 AI가 이미지나 스캔 문서를 보고 적은 글입니다 — 원문 인용(quote)과 숫자 근거로 쓰지 않습니다.

<!-- @files.item -->
{{> report-draft-mg/request.md#files.item}}

<!-- @files.relation.card -->
이 지표 자료(수치를 근거로 씀)

<!-- @files.relation.matched -->
이 지표에 확정한 자료(수치를 근거로 씀)

<!-- @files.relation.same -->
다른 지표의 자료 — 이 지표에 연결하지 않았습니다. 이 자료의 수치를 이 지표 실적처럼 쓰지 않습니다(맥락 참고만) — 필요하면 「이 지표에 연결」을 요청하는 need 재료로 남깁니다

<!-- @files.relation.biz -->
다른 과제의 원장·붙임 — 그 과제 성과의 근거로만 쓰고(수치는 근거로 씀), 쓸 때는 출처(과제 이름)를 밝히며 이 지표가 따로 한 일처럼 쓰지 않습니다

<!-- @files.relation.biz-draft -->
다른 과제의 초안 글 — 그 과제 성과의 근거로만 쓰고, 쓸 때는 출처(과제 이름)를 밝히며 문장·짜임을 베끼지 않습니다

<!-- @files.relation.described -->
이 지표 자료지만 AI가 그림·스캔 쪽을 보고 적은 글(그림 설명)이라 수치를 근거로 쓰지 않습니다(맥락 참고만) — 필요하면 원본 글이 있는 파일을 요청하는 need 재료로 남깁니다

<!-- @files.relation.biz-described -->
다른 과제의 붙임이지만 AI가 그림·스캔 쪽을 보고 적은 글(그림 설명)이라 수치를 근거로 쓰지 않습니다 — 쓸 때는 출처(과제 이름)를 밝히며 이 지표가 따로 한 일처럼 쓰지 않습니다

<!-- @files.relation.imageRead -->
본문의 「[그림 판독 …]」 구간은 AI가 그림(문서 속 그림·그림 파일·스캔 쪽)을 보고 읽은 글입니다 — 구간의 수치도 근거로 써도 되며(원본 그림과 대조하기 전이라 앱이 「확인 전」으로 표시), 구간 글을 원문 인용(quote)으로 옮기지는 않습니다

<!-- @plan.head -->
「승인된 구성안」 — 담당자가 확인·승인한 짜임입니다. 절(열쇠)마다 적힌 이야기 틀·블록 순서·종류·라벨·칸 수·그림 자리대로 쓰고, 절·블록을 더하거나 빼거나 순서를 바꾸지 않습니다. 재료는 블록마다 적힌 번호의 것을 그 블록에 쓰고, 앞 블록이 이미 말한 사실·숫자는 다시 말하지 않습니다. 답의 parts는 아래 절 열쇠 순서 그대로입니다.
- 블록마다 적힌 칸 수·불릿 줄 수를 늘리지 않고, 칸 글은 「글 한도」의 불릿 글자 수(T자 — 앱이 칸 폭으로 셈, 좁은 칸은 2~3줄)를 채운 한 명제(한 일 + 구체어 + 수치)로 줄 끝까지 채웁니다 — 한두 글자만 다음 줄로 넘어가거나 한 줄 조각으로 끝나면 칸이 비어 보입니다.
- 절의 「둔 이유」에 적힌 값 어긋남(자료끼리 같은 항목 값이 다름)은 더 최근 자료의 값으로 쓰고, 버린 값은 다른 블록에도 쓰지 않습니다.
- 핵심 메시지: {{message}}
- 평가 논점: {{points}}

<!-- @plan.conflict.head -->
{{> report-draft-mg/request.md#plan.conflict.head}}

<!-- @plan.conflict.item -->
{{> report-draft-mg/request.md#plan.conflict.item}}

<!-- @volume.plan -->
- 분량 목표: 이 지표에 배정된 {{pages}}쪽(앱이 화면 양식 높이로 환산한 약 {{height}}mm — 쪽 근거는 아래 줄). 이 구성안(절 {{parts}}개·블록 {{blocks}}개)은 머리(평가내용 상자·대주제 띠·절 제목 줄 약 {{headMm}}mm)를 빼면 블록 영역이 약 {{area}}mm — 절당 약 {{perPart}}mm, 블록 하나 평균 약 {{perBlock}}mm입니다.
  - 블록 높이 ≈ 머리·테두리 약 8mm + 가장 긴 칸의 줄 수 × 5.7mm. 블록 높이의 합이 블록 영역의 100~110%에 들게 칸 글 줄 수를 정합니다 — 집필은 어림보다 짧게 끝나기 쉬워 넉넉히 씁니다(칸 불릿은 칸마다 2~3개, 나란한 칸은 줄 수를 같게 하고 글 양도 비슷하게, 「문체 › 판면」). 평가내용별 쪽 목표를 넘겨도 되는지는 아래 「쪽 근거」 줄대로입니다.
  - 블록 종류별 어림 높이:
{{costs}}
  - 앱이 쓴 뒤 높이를 어림해 이 목표보다 25% 넘게 길거나 짧으면 경고합니다 — 다시 고쳐 쓰는 요청은 없으므로 이 답이 그대로 초안입니다.

<!-- @close.strict -->
- 닫기 관례: 이 지표(「{{indicator}}」)의 전년 보고서는 절 {{total}}개가 모두 라벨 「추진성과」 행으로 닫혔습니다 — 절마다 마지막 블록을 라벨 「추진성과」로 씁니다(「추진실적」 열이나 대주제 공용 추진성과로 대신하지 않음).

<!-- @close.majority -->
- 닫기 관례: 이 지표(「{{indicator}}」)의 전년 보고서는 절 {{total}}개 중 {{closed}}개가 「추진성과」 행으로 닫혔습니다 — 근거 있는 성과가 있는 절은 마지막 블록을 라벨 「추진성과」로 닫고, 성과가 없는 절만 추진내용으로 끝납니다.

<!-- @close.loose -->
- 닫기 관례: 이 지표(「{{indicator}}」)의 전년 보고서는 절마다 닫는 모양이 다릅니다 — 한 대주제에 절이 둘 이상이면 기본은 그 대주제 마지막 절 하나가 공용 「추진성과」로 닫고, 중간 절은 추진성과 행 없이 구성안의 실행 내용(추진내용·구분표)으로 끝나도 됩니다 — 중간 절에 추진성과를 되풀이해 쓰지 않습니다. 절이 하나뿐인 대주제는 그 절이 라벨 「추진성과」 블록이나 라벨에 「추진실적」이 든 구분표로 닫습니다.

<!-- @close.none -->
- 닫기 관례: 이 지표(「{{indicator}}」)의 전년 보고서 절 글이 없어 기본 규칙대로 — 한 대주제에 절이 둘 이상이면 기본은 그 대주제 마지막 절 하나가 공용 「추진성과」로 닫고 중간 절은 추진성과 행 없이 실행 내용으로 끝나도 되며, 절이 하나뿐인 대주제(또는 절 없는 대주제 본문)는 그 대주제가 라벨 「추진성과」 블록이나 라벨에 「추진실적」이 든 구분표로 닫습니다.

<!-- @plan.part -->
{{> report-draft-mg/request.md#plan.part}}

<!-- @plan.block -->
{{> report-draft-mg/request.md#plan.block}}

<!-- @plan.human -->
{{> report-draft-mg/request.md#plan.human}}

<!-- @plan.materialsHead -->
- 재료표(원문을 못 찾은 재료는 쓰지 않음, 자료 필요는 추진성과·결과 문장 줄에 쓰지 않고 표 칸·수치 띠 칸의 빈 값에만 【확인: …】 자리표시로 — 수치 띠는 라벨이 「추진성과」여도 올해 값이 없으면 그 띠의 한 칸만):

<!-- @plan.material -->
{{> report-draft-mg/request.md#plan.material}}

<!-- @plan.tail -->
{{> report-draft-mg/request.md#plan.tail}}

<!-- @plan.added -->
{{> report-draft-mg/request.md#plan.added}}

<!-- @plan.request -->
{{> report-draft-mg/request.md#plan.request}}

<!-- @kb.institution -->
{{> report-draft-mg/request.md#kb.institution}}

<!-- @kb.common -->
{{> report-draft-mg/request.md#kb.common}}

<!-- @kb.business -->
{{> report-draft-mg/request.md#kb.business}}

<!-- @kb.list -->
{{> report-draft-mg/request.md#kb.list}}

<!-- @kb.taskRow -->
{{> report-draft-mg/request.md#kb.taskRow}}

<!-- @kb.none -->
{{> report-draft-mg/request.md#kb.none}}

<!-- @kb.select.digestTrack -->
{{> report-draft-mg/request.md#kb.select.digestTrack}}

<!-- @kb.select.digestUnit -->
{{> report-draft-mg/request.md#kb.select.digestUnit}}

<!-- @kb.select.institution -->
{{> report-draft-mg/request.md#kb.select.institution}}

<!-- @kb.select.common -->
{{> report-draft-mg/request.md#kb.select.common}}

<!-- @kb.select.business -->
{{> report-draft-mg/request.md#kb.select.business}}

<!-- @kb.select.picked -->
{{> report-draft-mg/request.md#kb.select.picked}}

<!-- @kb.select.list -->
{{> report-draft-mg/request.md#kb.select.list}}

<!-- @kb.select.unpicked -->
{{> report-draft-mg/request.md#kb.select.unpicked}}

<!-- @kb.consult -->
{{> report-draft-mg/request.md#kb.consult}}

<!-- @close.themes -->
- 닫기 관례: 이 지표(「{{indicator}}」)는 평가내용마다 성과를 맡는 대주제가 따로 있습니다 — {{themes}}. 성과로 닫는 것은 그 대주제뿐입니다: 그 대주제는 라벨 「추진성과」 블록이나 라벨에 「추진실적」이 든 구분표로 성과를 보이고(절이 둘 이상이면 마지막 절이 닫음), 같은 평가내용의 다른 대주제(사업개요·추진내용·향후계획 등)는 추진성과 행 없이 그 대주제의 내용(개요·추진내용·계획)으로 끝냅니다 — 성과를 다른 대주제에 미리 쓰거나 되풀이하지 않습니다.{{rest}}

<!-- @close.themes.rest -->
 성과 대주제가 없는 평가내용({{evals}})은 다음 줄의 닫기 관례를 따릅니다.

<!-- @guide.kind -->
「평가구분 공통 지침」 — 평가담당이 이 평가구분의 모든 지표에 함께 적용하라고 적은 작성 지침입니다. 쓰는 방식(구성·분량·표기·강조)에 대한 지시로 따르되 근거가 아닙니다 — 지침에만 있는 사실·수치·예시를 이 지표 실적으로 쓰지 않습니다. 아래 「지표 작성 지침」과 다르면 지표 작성 지침을 따르고, 승인된 구성안과 부딪히면 구성안을 지킵니다.
{{kindGuide}}

<!-- @guide.indicator -->
「지표 작성 지침」 — 평가담당이 이 지표 보고서를 쓰는 방법으로 적은 주 작성 지시입니다. 위 재료를 이 지침대로 씁니다 — 구성(평가내용·대주제·절의 짜임)·분량·강조할 것·피할 것은 이 지침을 먼저 따르고, 평가구분 공통 지침과 다르면 이 지침이 앞섭니다. 쓰는 방식에 대한 지시일 뿐 근거가 아닙니다 — 지침에만 있는 사실·수치·예시·사례는 이 지표 실적으로 쓰지 않고, 근거에 없으면 「자료 필요」로 남깁니다. 승인된 구성안이 있으면 구성안이 정한 절·블록·라벨은 지키고 이 지침은 그 안에서 글의 강조·표현에 씁니다.
{{indicatorGuide}}

<!-- @guide.fill -->
「지표 작성 지침」 — 평가담당이 이 지표 보고서를 쓰는 방법으로 적은 주 작성 지시입니다. 아래 블록을 보강할 때도 강조할 것·피할 것·표기는 이 지침을 따릅니다. 근거가 아니므로 지침에만 있는 사실·수치·예시는 쓰지 않고, 아래 「이번 요청」이 정한 블록 모양·라벨·칸 수·글 한도와 승인된 구성안의 짜임은 그대로 지킵니다.
{{indicatorGuide}}

<!-- @files.common.head -->
「평가구분 공통 파일」 {{count}}건 — 이 평가구분의 모든 지표가 함께 쓰는 자료입니다. 이름 뒤의 표지대로 씁니다.

<!-- @files.unit.head -->
「지표 파일」 {{count}}건 — 이 지표에만 쓰는 자료입니다. 이름 뒤의 표지대로 씁니다.

<!-- @files.trimmed -->
(앱이 이 파일에서 다른 지표를 다룬 절 {{count}}개를 빼고 넣었습니다 — 이 지표를 다룬 절과 어느 지표에도 속하지 않는 절은 그대로입니다)

<!-- @files.item.part -->
[첨부 {{n}}] {{name}} — {{relation}} · {{part}}

<!-- @files.part.item -->
이 파일에서 평가내용 {{no}}을 다룬 절(앱이 절 머리로 나눔)

<!-- @files.part.rest -->
이 파일에서 평가내용별 절을 뺀 나머지(지표 공통)

<!-- @ledgers.head -->
「확정 매칭 과제 원장」 {{count}}건 — 평가담당이 이 지표에 맞다고 확정한 과제의 원장 글입니다. 그 과제가 한 일의 근거이고(추진내용의 일정은 계획, 월별 실적·추진성과 칸은 실적), 이 지표의 평가기준에 답하는 부분만 씁니다. 다른 과제·다른 평가내용의 실적으로 옮기지 않습니다.

<!-- @files.note.standard -->
기준 문서 — 근거 아님(무엇을 평가하고 어떻게 쓸지의 잣대, 사실·수치로 쓰지 않음)

<!-- @files.note.plan -->
계획(약속) — 실적 아님(이행 실적·사실·숫자의 근거로 쓰지 않음)

<!-- @files.note.planSubject -->
평가 대상 계획 — 목표·전략·실행계획을 계획으로 인용함(그 숫자는 목표로만 쓰고 달성한 실적으로 쓰지 않음)

<!-- @files.note.prior -->
전년 보고서 — 전년 값(시점을 붙여 쓰고 올해 값으로 쓰지 않음)

<!-- @files.note.review -->
전년 평가 결과 — 평가 관점(짚은 점으로 읽고 그 안의 수치는 근거로 쓰지 않음)

<!-- @files.note.peer -->
타 기관 사례 — 짜임 참고(사실·숫자 근거 아님, 그 기관의 문장을 쓰지 않음)

<!-- @files.note.peer.draft -->
타 기관 사례 — 구성안을 만들 때만 읽은 자료입니다(본문 생략, 사실·숫자 근거 아님)

<!-- @files.note.reference -->
참고 — 숫자 근거 아님(평가담당이 근거로 쓰지 않기로 했거나 스캔본이라 원문이 아닌 자료 — 맥락만 참고하고 그 수치를 이 지표 실적으로 쓰지 않음)

<!-- @items.group -->
「평가내용 {{no}} — {{title}}」 이 평가내용의 재료입니다(아래 파일·원장은 이 평가내용에만 씀).

<!-- @items.group.common -->
「지표 공통」 모든 평가내용에 걸친 재료입니다. 한 파일에 여러 평가내용(사업·성과지표)의 내용이 함께 들어 있을 수 있습니다 — 평가내용마다 이 재료에서 그 평가내용을 직접 다룬 부분(그 몫)을 찾아 쓰고, 다른 평가내용 몫의 수치·사실을 끌어오지 않습니다.

<!-- @items.group.shared -->
「평가내용 {{no}} — {{title}}」 이 평가내용 전용 파일·원장은 없습니다 — 위 「지표 공통」 재료에서 이 평가내용(사업·성과지표) 몫을 찾아 씁니다. 그 몫이 전년 값·계획뿐이어도 절을 세우고, 이 평가내용을 다룬 글이 공통 재료에 한 곳도 없을 때만 절을 세우지 않고 대응 점검(coverage)에 「자료 필요」로 남깁니다(지어내지 않음).

<!-- @items.group.none -->
「평가내용 {{no}} — {{title}}」 재료 없음 — 이 평가내용은 절을 세우지 않고 대응 점검(coverage)에 「자료 필요」로 남깁니다(지어내지 않음).

<!-- @mode.project -->
「사업 방식 지표」 이 지표는 평가내용 하나가 사업 한 건입니다(평가내용 번호 = 보고서에 싣는 순서).
- 평가내용마다 그 묶음(「평가내용 N — 사업명」)의 재료만 씁니다 — 다른 평가내용(사업)의 수치·사실을 끌어오지 않고, 사업을 바꾸거나 합치거나 새로 고르지 않습니다.
- 사업명이나 재료가 없는 평가내용(「재료 없음」 묶음)은 절을 세우지 않고 대응 점검(coverage)에 「자료 필요」로 남깁니다 — 사업을 지어내지 않습니다.
- 「지표 공통」 재료는 한 파일에 여러 평가내용 몫이 함께 든 자료일 수 있습니다. 평가내용마다 그 평가내용(사업·성과지표)을 직접 다룬 부분만 그 평가내용 재료로 쓰고, 여러 사업에 걸친 사실(추진체계·공통 성과)은 한 사업의 실적으로 돌리지 않습니다.

<!-- @mode.planSubject -->
「계획 평가 지표」 이 지표는 계획의 적정성을 평가합니다.
- 목표·전략·실행계획·전년 평가의견 반영을 계획으로 서술합니다(「…을 목표로 설정」·「…하도록 계획 수립」). 표지 「평가 대상 계획」 자료의 목표·계획 숫자는 계획으로 인용할 수 있습니다.
- 실적 문장(추진실적·추진성과·결과 줄)은 실적 근거(「수치를 근거로 씀」 자료·확정 매칭 과제 원장)에 그 실적이 있을 때만 씁니다.
- 목표값을 달성한 것처럼 쓰지 않습니다 — 계획 숫자를 「달성」·「완료」·「실시함」 같은 완료형 문장에 쓰지 않습니다(앱이 경고합니다).

<!-- @volume.items -->
- 평가내용별 쪽 목표(규정 — 평가구분 작성 기준의 쪽수, 넘으면 앱이 「규정 분량 초과」로 경고):

<!-- @volume.items.loose -->
- 평가내용별 쪽 목표({{basis}} — 규정이 아닌 어림 목표, 집필 뒤 ±25% 밖이면 앱이 경고):

<!-- @volume.limit.rule -->
  - 쪽 근거: {{pages}}쪽은 평가구분 작성 기준의 규정 쪽수라 평가내용별 쪽 목표를 넘기지 않습니다.

<!-- @volume.limit.loose -->
  - 쪽 근거: {{pages}}쪽은 규정이 아닌 {{basis}} 쪽수(어림 목표)라 넘기지 않는 것보다 목표의 ±25% 안에 드는 것이 기준입니다 — 평가내용별 쪽 목표도 같습니다.

<!-- @volume.item -->
  - 평가내용 {{no}}. {{title}}: {{pages}}쪽(약 {{height}}mm)

<!-- @volume.min -->
- 최소 짜임(배정 {{pages}}쪽 이하): 평가내용을 대주제 본문 {{themes}}개로만 쓰고 절(가.·나.)을 세우지 않습니다. 대주제마다 블록 1개이고, 시각 블록(표·도식)은 모두 합쳐 1개 이하(표는 2열까지, 칸 글은 한 줄 안팎), 나머지는 불릿 블록이 절당 분량(평가내용 상자·대주제 머리를 뺀 높이) 안에 드는 줄 수(보통 1~2줄)입니다. 대주제를 빠뜨리지 않습니다.
