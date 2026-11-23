평가구분 지표 초안 「블록 고치기」 요청 글의 고정 문구입니다. 경영관리 report-block-mg/request.md와 같은 절(코드가 같은 값으로 채움 — 자리표시는 경영관리 절의 것만, fill.*은 집필 뒤 분량 채움 보강 — lib/reports/mg-fill.ts)이고, 과제·원장 낱말이 든 절만 일반 문구로 새로 썼으며 나머지는 끼웁니다.

<!-- @edit -->
「이번 요청 — 블록 고치기」 「{{title}}」 초안의 {{n}}번 블록(전체 {{total}}개)을 담당자 요청대로 고칩니다.
- 블록 자리: {{around}}
- 글 한도(코드가 칸 폭으로 셈 — 반드시 지킴): {{room}}
- 고른 글: {{quote}}
- 요청: {{request}}
- 모양 바꾸기(요청이 모양을 말할 때만 — 아니면 지금 모양 그대로): 바꿀 수 있는 모양 {{shapes}} / 쓸 수 없는 모양 {{blocked}}

<!-- @ask -->
「이번 요청 — 질문」 「{{title}}」 초안의 {{n}}번 블록(전체 {{total}}개)에 대한 담당자 질문입니다. 초안은 고치지 않고 답만 합니다.
- 블록 자리: {{around}}
- 글 한도: {{room}}
- 고른 글: {{quote}}
- 질문: {{request}}

<!-- @shapes -->
「이번 요청 — 다른 모양으로」 「{{title}}」 초안의 {{n}}번 블록(전체 {{total}}개)의 같은 내용을 지금 모양({{current}})과 다른 모양 {{count}}안으로 다시 씁니다. 안마다 모양이 서로 달라야 합니다.
- 블록 자리: {{around}}
- 지금 모양의 글 한도: {{room}}
- 바꿀 수 있는 모양(모양마다 칸 수 · 새 모양의 칸 폭으로 코드가 센 한 줄 글자 수): {{shapes}}
- 쓸 수 없는 모양(근거 없음 — 고르지 않음): {{blocked}}
- 원하는 모양: {{want}}
- 덧붙인 요청: {{request}}

<!-- @block -->
{{> report-block-mg/request.md#block}}

<!-- @evidence -->
{{> report-block-mg/request.md#evidence}}

<!-- @fill -->
분량 채움 보강 — 앱이 집필 뒤 자동으로 보낸 요청입니다(담당자 글이 아님). {{why}} 이 블록에 쓸 수 있는 아직 안 쓴 재료 사실(초안 어디에도 그 수치가 없음): {{facts}}.{{refs}}{{avoid}} 블록 높이: {{height}}. 짜임·라벨·칸 수·모양·그림 자리는 그대로 두고 칸·불릿 글만 보탭니다 — 위 사실을 이 블록 주제에 맞는 칸에 먼저 넣고, 그다음 근거에 있는 이 블록 주제의 사실로 채웁니다. 「글 한도」를 지키고, 근거에 없는 숫자·사실을 만들지 않고, 계획을 한 일처럼 쓰지 않고, 다른 블록에 이미 쓴 성과를 되풀이하지 않습니다. 줄을 줄이지 않습니다. 보탤 사실이 없으면(위 「같은 수치 되풀이」·「비슷한 문장 되풀이」를 고치는 것 말고는) 지금 글을 그대로 둡니다.

<!-- @fill.refs -->
 이 지표에 연결된 근거의 아직 안 쓴 사실(초안 어디에도 그 수치가 없음 — 재료 사실 다음으로 씀): {{items}}. 전년 보고서·지난해 자료의 사실이면 그 해 시점을 밝혀(’25년 등) 쓰고, 올해 실적처럼 쓰지 않으며, 계획·목표를 한 일처럼 쓰지 않습니다.

<!-- @fill.refs.item -->
{{> report-block-mg/request.md#fill.refs.item}}

<!-- @fill.avoid -->
{{> report-block-mg/request.md#fill.avoid}}

<!-- @fill.hollow -->
{{> report-block-mg/request.md#fill.hollow}}

<!-- @fill.short -->
{{> report-block-mg/request.md#fill.short}}

<!-- @fill.room -->
{{> report-block-mg/request.md#fill.room}}

<!-- @fill.room.cell -->
{{> report-block-mg/request.md#fill.room.cell}}

<!-- @fill.room.bullet -->
{{> report-block-mg/request.md#fill.room.bullet}}

<!-- @fill.room.line -->
{{> report-block-mg/request.md#fill.room.line}}

<!-- @fill.keep -->
{{> report-block-mg/request.md#fill.keep}}

<!-- @fill.none -->
{{> report-block-mg/request.md#fill.none}}

<!-- @fill.repeat -->
같은 수치 되풀이 — 이 블록의 {{items}}. 이 블록에서는 그 수치를 빼고 뒤의 「아직 안 쓴 재료 사실」로 바꿉니다. 바꿀 사실이 없으면 그 수치만 빼고 문장은 살려 줄 수를 유지합니다.

<!-- @fill.repeat.item -->
{{> report-block-mg/request.md#fill.repeat.item}}

<!-- @fill.sentence -->
비슷한 문장 되풀이 — 이 블록의 {{items}}. 같은 주장을 되풀이하지 말고 뒤의 「아직 안 쓴 재료 사실」이나 근거 사실로 바꿉니다. 바꿀 사실이 없으면 이 블록 고유의 구체(대상·수단·시점)로 다시 씁니다. 줄 수는 줄이지 않습니다.

<!-- @fill.sentence.item -->
{{> report-block-mg/request.md#fill.sentence.item}}

<!-- @fill.conflict -->
{{> report-block-mg/request.md#fill.conflict}}

<!-- @fill.conflict.item -->
{{> report-block-mg/request.md#fill.conflict.item}}

<!-- @fill.missing -->
{{> report-block-mg/request.md#fill.missing}}

<!-- @fill.missing.item -->
{{> report-block-mg/request.md#fill.missing.item}}

<!-- @fill.missing.quote -->
{{> report-block-mg/request.md#fill.missing.quote}}

<!-- @fill.missing.none -->
{{> report-block-mg/request.md#fill.missing.none}}
