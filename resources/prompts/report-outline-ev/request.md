평가구분 지표 초안 「구성안」 요청 글의 고정 문구입니다(자료 블록은 report-draft-ev/request.md — 구성안·집필 공용). 경영관리 report-outline-mg/request.md와 같은 절(코드가 같은 값으로 채움 — 자리표시는 경영관리 절의 것만)이고, 카드·경영관리 낱말이 든 절은 일반 문구로 새로 썼으며 나머지는 끼웁니다.
siblings.*·inspection.*·storyHints.siblings·items.other는 지표 초안에서 코드가 내지 않을 것으로 보지만 같은 코드가 부르므로 절은 둡니다.

<!-- @task -->
「이번 요청 — 구성안」 위 자료로 이 지표 초안의 평가내용·대주제·절과 절마다의 이야기 틀·블록·재료(재료표·평가 논점·핵심 메시지)를 만듭니다. 보고서 문장은 쓰지 않습니다.
- 절은 {{maxParts}}개 이하, 블록은 모두 {{maxBlocks}}개 이하입니다. 절 하나는 블록 3~6개가 보통이고, 절은 아래 「닫기 관례」대로 성과로 닫습니다.
- 절의 여는 블록과 핵심 메시지는 이 일의 가치(왜 — 문제 정의·상위 요구·현장 문제)에서 시작합니다. 전년 평가의견은 그 의견을 실제로 해소하는 블록 하나에서만 다룹니다.
- 근거끼리 같은 항목 값(건수·유형 수·지표 구성)이 다르면 더 최근 자료의 값을 재료로 삼고, 어긋남을 conflicts에 한 건씩 적습니다(항목·쓰지 않을 값·쓸 값은 원문 구절 그대로, 출처·시점 한 줄). 앱이 집필에 「쓰지 않을 값 → 쓸 값」으로 넘기고 초안에 쓰지 않을 값이 남으면 경고합니다.
- 블록마다 PDCA 단계(stage)를 적고, 위 「PDCA 뼈대」에 재료가 있는 단계(P·D·C)가 평가내용마다 빠지지 않게 합니다(P는 보통 첫 절에 한 번).

<!-- @items.head -->
「평가 항목」 — 앱이 이 지표 설정에서 뽑은 평가내용 {{count}}개와 평가기준(착안사항)입니다. 평가내용 번호는 이 번호를 씁니다(위 「전년도 보고서 구성」도 이 번호). [E번호]는 항목 id, E번호.k는 착안사항 id입니다.

<!-- @items.item -->
{{> report-outline-mg/request.md#items.item}}

<!-- @items.point -->
{{> report-outline-mg/request.md#items.point}}

<!-- @items.mine -->
 · 이 초안 대상

<!-- @items.other -->
 · 다른 초안 대상({{cards}})

<!-- @items.candidates -->
{{> report-outline-mg/request.md#items.candidates}}

<!-- @items.none -->
 · 재료 없음

<!-- @items.taken -->
 · 이미 쓴 절: {{list}}

<!-- @items.ref -->
 · 전년 참고 절: {{label}}(짜임 참고일 뿐 근거 아님)

<!-- @items.tail -->
- 「이 초안 대상」 항목은 하나도 빠짐없이 coverage에 한 줄씩 적습니다: 절을 두었으면 state 「씀」과 그 절(part — parts의 몇 번째), 아래 규칙으로 절을 세우지 않은 항목만 state 「자료 필요」. 지표 초안은 평가내용 전부가 이 초안의 것이라 「다른 카드」는 쓰지 않습니다. item에는 항목 id(E2)를 적습니다.
- 재료가 있는 항목은 「자료 필요」로 비우지 않습니다 — 올해 실적이 아직 없어도 절을 세웁니다. 절을 세우지 않는 것은 앱이 위 재료에서 「재료 없음」으로 표시한 평가내용과, 「지표 공통」 재료에만 기대는데 그 평가내용을 다룬 글이 한 곳도 없는 평가내용뿐입니다. 이때만 절 대신 coverage 「자료 필요」와 need 재료 하나(무엇이 필요한지 — 그 착안사항·지표·기간, 글을 「평가내용 N(…)」으로 시작)로 남깁니다.
- 올해 실적이 아직 없는 항목은 설정 대주제의 절을 가장 최근 근거(전년 실적·진단 — 시점을 붙임)와 올해 계획(「계획」·「예정」으로 밝힘)으로 짭니다. 근거가 아닌 계획 자료는 할 일·일정만 사실 재료(글에 「계획」·「예정」을 적음)로 뽑고 수치는 뽑지 않으며, 계획을 실적·추진성과 재료로 쓰지 않습니다(「계획 평가 지표」는 그 절의 규칙대로). 올해 값은 전년 값·목표로 채우지 않고 need 재료(지표·단위·기간, 글을 「평가내용 N(…)」으로 시작)로 두어 그 값을 보일 표·수치 띠 블록 하나에 배정합니다 — 집필이 그 한 칸만 【확인: …】로 둡니다.
- 「자료 필요」는 빠진 착안사항이 있으면 그 착안사항 id(E2.1)로 한 줄씩 적어도 됩니다(착안사항 단위는 「자료 필요」일 때만 — 그 평가내용의 절은 그대로 세움).
- 절을 두는 평가내용마다 설정(전년 대주제·착안사항)의 대주제를 빠짐없이 세우고, 더하지 않습니다. 재료가 없는 대주제는 빼지 않고 대주제 본문(mark 빈 글) 하나에 need 재료로 「자료 필요」로 둡니다.
- 전년 보고서에 없는 항목에 절을 두면 대주제 하나(번호 1)를 새로 세우고, 대주제 제목은 재료의 사실로 「수단 + 결과」로 씁니다. 「전년 참고 절」은 짜임 참고일 뿐 근거가 아닙니다.

<!-- @storyHints -->
「틀 고르기」 — 앱이 이 지표 재료·첨부·전년 절 글의 신호로 뽑은 이야기 틀 후보입니다(지표 단위 — 앞이 먼저).
{{items}}
- 절마다 그 절의 성격에 맞는 주 틀(story)을 고르되, 후보부터 봅니다. 후보는 지표 전체의 신호라 모든 절에 맞지는 않고, 맞지 않는 절은 다른 틀(기본은 ② 배경·내용·성과형)로 둡니다. 후보 틀의 신호에 맞는 절이 있으면 그 절의 주 틀(꼭 한 행만이면 보조 틀)로 쓰고, 어느 절에도 쓰지 않으면 그 이유(근거에 그 틀의 재료가 없음 등)를 첫 절 why에 한 줄로 적습니다. 같은 평가내용 안의 절끼리 같은 주 틀은 피합니다.
- 「섞음」은 없습니다: 한 절에 두 틀이 함께 필요하면 뼈대 틀을 story에, 한 행·한 블록만 빌려 오는 틀을 subStory에 적습니다.

<!-- @storyHints.item -->
{{> report-outline-mg/request.md#storyHints.item}}

<!-- @storyHints.none -->
{{> report-outline-mg/request.md#storyHints.none}}

<!-- @storyHints.siblings -->
 · 다른 초안의 절 {{n}}개가 이미 주 틀로 씀

<!-- @part.head -->
「이번 요청 — 이 절만 다시 짜기」 담당자가 이 구성안의 한 절만 {{asked}} 다시 짜 달라고 했습니다. 위 자료로 그 절의 블록·재료만 다시 만듭니다(보고서 문장은 쓰지 않음).
- 다시 짤 절: [{{key}}] {{label}}
- 답의 parts에는 이 절 하나만 같은 평가내용·대주제·표지(evalNo {{evalNo}} · themeNo {{themeNo}} · 표지 {{mark}})로 내고 {{storyRule}} blocks는 모두 이 절(part 1)에 놓고 {{maxBlocks}}개 이하로 하며 성과는 아래 「닫기 관례」대로 닫습니다.
- materials에는 이 절 블록이 쓰는 재료만 냅니다. 앱이 이 절만 바꾸고 다른 절은 지금 구성안 그대로 둡니다 — 아래 다른 절과 같은 내용·같은 재료를 되풀이하지 않습니다.

<!-- @part.asked.story -->
{{> report-outline-mg/request.md#part.asked.story}}

<!-- @part.asked.free -->
{{> report-outline-mg/request.md#part.asked.free}}

<!-- @part.story -->
{{> report-outline-mg/request.md#part.story}}

<!-- @part.storyFree -->
{{> report-outline-mg/request.md#part.storyFree}}

<!-- @part.item -->
{{> report-outline-mg/request.md#part.item}}

<!-- @volume.head -->
「분량 목표」 — 이 지표에 배정된 {{pages}}쪽을 분량 목표로 삼습니다. 앱은 화면 양식 판면(한 쪽 {{pageMm}}mm)으로 어림하고, 규정 판형과의 차이를 환산해 이 지표는 약 {{height}}mm입니다 — 아래 블록 수·절 수는 배정 쪽 수가 아니라 이 높이를 화면 양식 판면({{pageMm}}mm)으로 나눈 쪽 수로 센 값입니다. 쪽 근거는 아래 「쪽 근거」 줄대로입니다.
- 머리: 평가내용 상자 {{evalMm}}mm·대주제 띠 {{themeMm}}mm(바뀔 때마다), 절 제목 줄 한 줄 약 {{titleMm}}mm(절마다 — 제목이 두 줄이면 두 배).
- 블록은 모두 {{blocks}}개 안팎입니다.
- 블록 높이 ≈ 머리·테두리 약 8mm + 가장 긴 칸의 줄 수 × 5.7mm. 블록 종류별 어림 높이:
{{costs}}
- 절 수에 따른 블록 영역(평가내용·대주제 하나에 절을 둘 때 — 머리를 뺀 높이)과 절당 분량:

<!-- @volume.limit.rule -->
- 쪽 근거: {{pages}}쪽은 평가구분 작성 기준의 규정 쪽수라 넘기지 않습니다.

<!-- @volume.limit.loose -->
- 쪽 근거: {{pages}}쪽은 규정이 아닌 {{basis}} 쪽수(어림 목표)라 넘기지 않는 것보다 목표의 ±25% 안에 드는 것이 기준입니다 — 재료가 있는데 모자라게 짜지 않습니다.

<!-- @volume.items.rule -->
- 평가내용별 쪽 목표와 블록 수 감(쪽은 규정 — 평가구분 작성 기준의 쪽수, 넘으면 앱이 「규정 분량 초과」로 경고. 블록 수 감은 위 블록 {{blocks}}개를 평가내용 쪽 비율로 나눈 값 — 평가내용마다 그 수 안팎으로 짜고, 다른 평가내용의 블록 수를 따르지 않습니다. 지표 작성 지침이 평가내용·대주제의 블록 수를 정했으면 그 수를 따르고 모자란 높이는 칸 수·칸 줄 수로 채웁니다(블록 약 N개는 지침이 정하지 않은 평가내용의 감)):

<!-- @volume.items.loose -->
- 평가내용별 쪽 목표와 블록 수 감(쪽은 {{basis}} — 어림 목표, 집필 뒤 ±25% 밖이면 앱이 경고. 블록 수 감은 위 블록 {{blocks}}개를 평가내용 쪽 비율로 나눈 값 — 평가내용마다 그 수 안팎으로 짜고, 다른 평가내용의 블록 수를 따르지 않습니다. 지표 작성 지침이 평가내용·대주제의 블록 수를 정했으면 그 수를 따르고 모자란 높이는 칸 수·칸 줄 수로 채웁니다(블록 약 N개는 지침이 정하지 않은 평가내용의 감)):

<!-- @volume.item -->
  - 평가내용 {{no}}. {{title}}: {{pages}}쪽(약 {{height}}mm) · 블록 약 {{blocks}}개

<!-- @volume.part -->
{{> report-outline-mg/request.md#volume.part}}

<!-- @volume.tail -->
- 최소 짜임이면 위 절당 분량(머리를 이미 뺀 높이)이 대주제 블록 하나의 높이 상한입니다 — 블록 종류별 어림 높이가 그 안에 들게 줄 수·모양을 정하고(최소 짜임의 불릿 줄 수보다 이 높이가 앞섬), 시각 블록은 그 높이가 남은 영역에 들 때만 둡니다.
- 블록 수·칸 수는 블록 종류별 어림 높이의 합이 이 영역의 약 80%(넘지 않게)에 들게 정합니다 — 집필 글은 이 어림보다 약 20% 길어집니다. 평가내용마다도 같은 비율로 그 평가내용 쪽 목표 높이의 약 80% 안에 두고, 한 평가내용에 블록을 몰지 않습니다. 평가내용 어림이 이 비율을 넘으면 앱이 닫는 추진성과·데이터 블록이 아닌 블록부터 덜어 내고, 그래도 쪽 목표를 넘으면 경고합니다. 앱은 집필 뒤에도 높이를 어림해 목표보다 25% 넘게 길거나 짧으면 경고합니다.

<!-- @close.strict -->
「닫기 관례」 이 지표(「{{indicator}}」)의 전년 보고서는 절 {{total}}개가 모두 라벨 「추진성과」 행으로 닫혔습니다 — 절마다 마지막 블록을 라벨 「추진성과」로 둡니다(「추진실적」 열이나 대주제 공용 추진성과로 대신하지 않음). 성과 재료가 없으면 지어내지 않고 「자료 필요」 재료로 남깁니다.

<!-- @close.majority -->
「닫기 관례」 이 지표(「{{indicator}}」)의 전년 보고서는 절 {{total}}개 중 {{closed}}개가 「추진성과」 행으로 닫혔습니다 — 근거 있는 성과가 있는 절은 마지막 블록을 라벨 「추진성과」로 닫고, 성과가 없는 절만 추진내용으로 끝납니다. 성과 재료가 없으면 지어내지 않고 「자료 필요」 재료로 남깁니다.

<!-- @close.loose -->
「닫기 관례」 이 지표(「{{indicator}}」)의 전년 보고서는 절마다 닫는 모양이 다릅니다 — 한 대주제에 절이 둘 이상이면 기본은 그 대주제 마지막 절 하나가 공용 「추진성과」로 닫고, 중간 절은 추진성과 행 없이 실행 내용(추진내용·구분표)으로 끝나도 됩니다. 절이 하나뿐인 대주제는 그 절이 라벨 「추진성과」 블록이나 라벨에 「추진실적」이 든 구분표로 닫습니다. 성과 재료가 없으면 지어내지 않고 「자료 필요」 재료로 남깁니다.

<!-- @close.none -->
「닫기 관례」 이 지표(「{{indicator}}」)의 전년 보고서 절 글이 없어 기본 규칙대로 — 한 대주제에 절이 둘 이상이면 기본은 그 대주제 마지막 절 하나가 공용 「추진성과」로 닫고 중간 절은 추진성과 행 없이 실행 내용으로 끝나도 되며, 절이 하나뿐인 대주제는 그 절이 라벨 「추진성과」 블록이나 라벨에 「추진실적」이 든 구분표로 닫습니다. 성과 재료가 없으면 지어내지 않고 「자료 필요」 재료로 남깁니다.

<!-- @outcomes.head -->
「절 성과 재료」 — 앱이 지표 재료(확정 매칭 과제 원장 등)에서 뽑은 성과 재료 {{count}}개(수치 있음 {{figured}}개)입니다. 절마다 닫는 「추진성과」 블록에 이 중 다른 절과 겹치지 않는 재료를 배정하고, 수치 있는 재료를 먼저 씁니다(작업 절차 2·5번). 재료표에 옮길 때는 줄 글을 원문 구절(quote)로 그대로 적습니다 — 앱이 이 구절로 절마다 어느 성과 재료로 닫는지 셉니다.

<!-- @outcomes.item -->
{{> report-outline-mg/request.md#outcomes.item}}

<!-- @outcomes.from.quantitative -->
{{> report-outline-mg/request.md#outcomes.from.quantitative}}

<!-- @outcomes.from.monthly -->
{{> report-outline-mg/request.md#outcomes.from.monthly}}

<!-- @outcomes.from.qualitative -->
{{> report-outline-mg/request.md#outcomes.from.qualitative}}

<!-- @outcomes.figure -->
{{> report-outline-mg/request.md#outcomes.figure}}

<!-- @outcomes.plain -->
{{> report-outline-mg/request.md#outcomes.plain}}

<!-- @outcomes.used -->
{{> report-outline-mg/request.md#outcomes.used}}

<!-- @outcomes.listed -->
{{> report-outline-mg/request.md#outcomes.listed}}

<!-- @bundles.head -->
「수치 묶음 재료」 — 앱이 지표 재료와 연결된 근거의 표에서 찾은 같은 단위 값 3개 이상의 묶음 {{count}}개입니다. 그 내용을 다루는 절에 이 묶음을 재료로 뽑아 데이터 블록 하나에 담습니다(작업 절차 5번 — 목록에 없는 파일 표의 묶음도 같음). 앱이 구성안에서 수치 묶음 재료를 맡은 절에 데이터 블록이 없으면 알립니다.

<!-- @bundles.item -->
{{> report-outline-mg/request.md#bundles.item}}

<!-- @bundles.from.kpi -->
{{> report-outline-mg/request.md#bundles.from.kpi}}

<!-- @bundles.from.monthly -->
{{> report-outline-mg/request.md#bundles.from.monthly}}

<!-- @bundles.from.linked -->
{{> report-outline-mg/request.md#bundles.from.linked}}

<!-- @bundles.more -->
{{> report-outline-mg/request.md#bundles.more}}

<!-- @bundles.cut -->
{{> report-outline-mg/request.md#bundles.cut}}

<!-- @memo -->
{{> report-outline-mg/request.md#memo}}

<!-- @diagram.head -->
「도식 고르기」 — 앱이 이 지표 재료·첨부에서 찾은 도식 후보입니다(블록 사전 › 도식 고르기대로 고름 — 이 과제만의 요소는 근거 원문이 있을 때만).

<!-- @diagram.item -->
{{> report-outline-mg/request.md#diagram.item}}

<!-- @siblings.head -->
「다른 초안의 짜임」 {{count}}건 — 다른 초안의 구성안이 이미 맡은 절입니다. 이 초안은 같은 절 열쇠(평가내용.대주제.표지)·같은 대주제 본문을 맡지 않습니다. 같은 대주제의 절이면 블록 순서·이야기 틀도 겹치지 않게 짜고, 각 절의 여는 시각 블록은 다른 초안이 이미 쓴 모양을 피합니다 — 다만 주 틀의 여는 블록이 먼저이고, 재료가 그 모양에만 맞으면 같게 둡니다.

<!-- @siblings.item -->
  - {{taskNo}} · 절 [{{key}}] {{label}} · {{story}} · {{signature}}{{chip}}

<!-- @siblings.axis -->
  - {{taskNo}} 갈래 축: 「{{axis}}」

<!-- @inspection.head -->
「점검 보완 요청」 — 이 초안의 재료를 점검한 최종 점검표({{period}} · {{status}})에서 미흡으로 짚은 {{count}}개 항목입니다{{focus}}. 평가 논점·블록 목적을 정할 때 이 약점을 메울 재료가 근거에 있는지 먼저 보고, 있으면 그 재료를 앞세우는 블록으로 짭니다(없으면 그 보완에 필요한 자료를 kind need 재료로 남김).

<!-- @inspection.focus -->
 — ★핵심 항목 2개 이상이 미흡한 집중보완 대상

<!-- @inspection.item -->
{{> report-outline-mg/request.md#inspection.item}}

<!-- @inspection.question -->
{{> report-outline-mg/request.md#inspection.question}}

<!-- @inspection.tail -->
{{> report-outline-mg/request.md#inspection.tail}}

<!-- @frame.head -->
{{> report-outline-mg/request.md#frame.head}}

<!-- @frame.pattern -->
{{> report-outline-mg/request.md#frame.pattern}}

<!-- @frame.example -->
{{> report-outline-mg/request.md#frame.example}}

<!-- @frame.images -->
{{> report-outline-mg/request.md#frame.images}}

<!-- @alt.auto -->
{{> report-outline-mg/request.md#alt.auto}}

<!-- @alt.rank -->
{{> report-outline-mg/request.md#alt.rank}}

<!-- @split.head -->
「갈래 축」(선택) — 이 초안의 절(가·나·다)을 무엇으로 나누는지 보이는 축과, 절마다 제목 앞에 붙일 칩([값])입니다(「가. [계획] …」·「나. [예방] …」). 축 사전:
{{axes}}
- 절들이 실제로 서로 다른 단계·국면·대상·가치 축을 맡을 때만 축을 고릅니다. 억지로 고르지 않습니다 — 맞는 축이 없거나 근거 조건이 안 되면 splitAxis와 절의 chip을 빈 글로 둡니다.
- splitAxis에는 위 축 이름을 글자 그대로(초안 하나에 축 하나), 절마다 chip에 그 절이 맡는 값 하나를 12자 안으로 적습니다(대괄호 없이, 절 표지가 없는 대주제 본문은 빈 글). 칩 값은 그 축의 표준 값이거나 재료·근거에 실제로 있는 낱말만 씁니다 — 「전략 이름 묶음」은 계획·재료에 적힌 전략 이름만(이름을 지어내지 않음). 앱이 근거에서 찾지 못한 칩은 뺍니다. 칩은 앱이 절 제목 앞에 붙여 그립니다 — 절 제목에 같은 값을 다시 적지 않습니다.

<!-- @split.axis -->
{{> report-outline-mg/request.md#split.axis}}

<!-- @split.values -->
{{> report-outline-mg/request.md#split.values}}

<!-- @part.split -->
- 이 초안의 갈래 축은 「{{axis}}」입니다 — 이 절의 chip은 그 축의 값 하나(지금 칩: {{chip}}, 바꿀 까닭이 없으면 그대로)이고 splitAxis는 빈 글로 둡니다(축은 초안 전체 것이라 앱이 그대로 둠).
