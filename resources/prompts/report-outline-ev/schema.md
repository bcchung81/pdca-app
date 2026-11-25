평가구분 지표 초안 「구성안」 AI 답의 필드 설명 — 경영관리 report-outline-mg/schema.md와 같은 필드(경영관리 낱말이 든 절만 일반 문구로 새로 씀, 나머지는 끼움). coverage.state의 세 값은 코드가 대조하는 글자라 그대로 둡니다.

<!-- @message -->
이 지표 초안의 핵심 메시지 한 문장(60자 안팎 — 평가 논점을 모은 것, 이 지표에서 낸 변화·가치로 쓰고 전년 평가의견 문구로 세우지 않음, 새 사실·수치 없이)

<!-- @points -->
평가 논점 2~3개(이 지표 평가기준의 어느 항목·전년 대비 개선·전년 평가의견 해소 중 근거가 있는 것, 각 60자 안팎 한 줄). 1번은 이 지표에서 낸 변화·가치이고, 평가의견 해소는 넣더라도 1번이 아님

<!-- @parts -->
이 초안의 절 목록(평가내용 → 대주제 → 절 순서). 절 표지가 없는 대주제 본문도 한 칸

<!-- @part.evalNo -->
평가내용 번호(요청의 「평가 항목」 번호 — 「전년도 보고서 구성」도 이 번호. 항목표가 없으면 「전년도 보고서 구성」의 번호)

<!-- @part.themeNo -->
대주제 번호(그 평가내용 안의 1·2·3 — 전년 구성의 번호를 쓰고, 올해 새 대주제면 다음 번호, 전년에 없는 평가내용이면 1)

<!-- @part.themeTitle -->
대주제 제목 한 줄(전년 구성에 같은 대주제가 있으면 그 이름, 없으면 평가기준·재료의 사실로)

<!-- @part.mark -->
{{> report-outline-mg/schema.md#part.mark}}

<!-- @part.title -->
절 제목 한 줄(재료의 사실로 쓴 「수단 + 결과」 명사구 — 결과 쪽에 바뀐 상태나 근거 수치 하나를 넣고 산출물 이름만으로 끝내지 않음, 공백 포함 30~38자 안팎, 명사로 끝남). 대주제 본문이면 빈 글

<!-- @part.story -->
이 절의 주 틀(뼈대) — 시스템 프롬프트의 이야기 틀 15종 중 하나(목록에 적힌 이름 글자 그대로, 섞음 없음)

<!-- @part.subStory -->
{{> report-outline-mg/schema.md#part.subStory}}

<!-- @part.why -->
이 절을 둔 이유 두세 문장(400자 안 — 넘으면 앱이 문장 끝에서 자름: 어느 재료(파일·과제 원장)가 어느 평가기준에 답하는지, 전년 어느 대주제와 이어지는지, 근거끼리 같은 항목 값이 다르면 「값 어긋남: 두 값·출처·시점 → 쓴 값」, 담당자가 고른 짜임이 있으면 그 짜임을 어떻게 따랐는지)

<!-- @part.chip -->
갈래 칩(선택) — 이 절이 맡는 갈래 축(splitAxis) 값 하나(12자 안, 대괄호 없이). 그 축의 표준 값이거나 재료·근거에 있는 낱말만. 축이 없거나 대주제 본문(표지 없음)이면 빈 글

<!-- @materials -->
재료표(m1부터 번호) — 이 초안의 절에 실제로 쓸 사실·수치·원문 인용·사례와 필요한데 근거에 없는 자료(need). 블록이 가리키는 것만, 절마다 6개 안팎 — 모두 「절 수 × 6개」까지(절이 셋 이하면 20개, 많아도 40개)

<!-- @material.kind -->
{{> report-outline-mg/schema.md#material.kind}}

<!-- @material.text -->
{{> report-outline-mg/schema.md#material.text}}

<!-- @material.when -->
{{> report-outline-mg/schema.md#material.when}}

<!-- @material.source -->
{{> report-outline-mg/schema.md#material.source}}

<!-- @material.quote -->
{{> report-outline-mg/schema.md#material.quote}}

<!-- @blocks -->
{{> report-outline-mg/schema.md#blocks}}

<!-- @block.part -->
{{> report-outline-mg/schema.md#block.part}}

<!-- @block.kind -->
{{> report-outline-mg/schema.md#block.kind}}

<!-- @block.variant -->
{{> report-outline-mg/schema.md#block.variant}}

<!-- @block.label -->
왼쪽 라벨 = 그 행이 다루는 주제 이름(제도·대상·수단 이름 10자 안팎, 기본). 주제 이름이 마땅치 않으면 단계 이름(추진배경·추진내용·추진체계·성과지표 등), 절을 닫는 블록은 「추진성과」(또는 「추진실적」이 든 라벨). 전폭 블록은 빈 글

<!-- @block.purpose -->
{{> report-outline-mg/schema.md#block.purpose}}

<!-- @block.cells -->
{{> report-outline-mg/schema.md#block.cells}}

<!-- @block.materials -->
{{> report-outline-mg/schema.md#block.materials}}

<!-- @block.figures -->
{{> report-outline-mg/schema.md#block.figures}}

<!-- @block.alts -->
{{> report-outline-mg/schema.md#block.alts}}

<!-- @block.layout -->
{{> report-outline-mg/schema.md#block.layout}}

<!-- @block.span -->
{{> report-outline-mg/schema.md#block.span}}

<!-- @block.stage -->
이 블록이 맡는 PDCA 단계 한 글자: P(문제·계획 — 현장 문제·전년 평가의견 → 목표·추진계획) · D(실행 — 추진내용) · C(점검·성과 — 모니터링·검증·산출근거, 닫는 「추진성과」) · A(올해 점검 결과로 바꾼 것 — 근거가 있을 때만). 띠·소제목처럼 단계가 없으면 빈 글

<!-- @splitAxis -->
갈래 축(선택) — 이 초안의 절을 나누는 축 하나, 요청 「갈래 축」 사전의 축 이름 글자 그대로. 절들이 실제로 다른 단계·국면·대상을 맡을 때만, 아니면 빈 글(절 다시 짜기에서는 늘 빈 글)

<!-- @conflicts -->
값 충돌(선택 목록) — 근거끼리(파일·과제 원장 등) 같은 항목의 값(건수·유형 수·지표 구성 등)이 다를 때 한 건씩. 없으면 빈 목록. 앱이 두 값의 수치를 근거와 대조해 확인된 것만 남기고, 집필 요청에 「쓰지 않을 값 → 쓸 값」으로 주며 초안에 쓰지 않을 값이 남으면 경고합니다

<!-- @conflict.item -->
{{> report-outline-mg/schema.md#conflict.item}}

<!-- @conflict.drop -->
{{> report-outline-mg/schema.md#conflict.drop}}

<!-- @conflict.keep -->
{{> report-outline-mg/schema.md#conflict.keep}}

<!-- @conflict.why -->
두 값의 출처·시점 한 줄(예: 과제 원장 판 · 파일 작성일 — 어느 쪽이 더 최근인지)

<!-- @coverage -->
평가 항목 대응(선택 목록 — 요청에 「평가 항목」이 있을 때): 「이 초안 대상」 항목마다 한 줄은 꼭(항목 단위), 착안사항 단위 줄은 「자료 필요」일 때만. 없으면 빈 목록. 앱이 항목표에 없는 항목·모르는 상태는 버립니다

<!-- @coverage.item -->
{{> report-outline-mg/schema.md#coverage.item}}

<!-- @coverage.part -->
{{> report-outline-mg/schema.md#coverage.part}}

<!-- @coverage.state -->
씀 · 자료 필요 · 다른 카드 중 하나(글자 그대로) — 씀 = 절을 둠(올해 실적, 아직 없으면 가장 최근 근거와 올해 계획으로), 자료 필요 = 재료가 없어(앱의 「재료 없음」 표시 등) 절을 세우지 않고 need 재료로 남김, 다른 카드 = 지표 초안에서는 쓰지 않음

<!-- @coverage.why -->
한 줄 이유(80자 안팎 — 어느 근거로 썼는지, 무엇이 없어 자료 필요인지)
