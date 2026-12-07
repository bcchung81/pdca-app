첨부 그림 설명(describe-image) 요청 글의 고정 문구입니다. 이미지·PDF는 코드(lib/ai/run.ts callDescribe)가 이 글 앞에 붙입니다.
{{kind}} = 「이미지」(그림 파일)·「스캔 PDF」·「문서 속 그림」(한글·워드·PDF에서 꺼낸 그림 — lib/ai/describe.ts describeKindLabel).

<!-- @prompt -->
첨부 파일 「{{name}}」({{kind}})입니다. 위 지침대로 보이는 내용을 글로 옮겨 주세요.
