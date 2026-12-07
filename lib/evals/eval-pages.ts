// 지표 설정 창의 평가내용별 쪽 합 알림(순수 — 클라이언트 양식과 서버 옆 창이 같이 씀, 무거운 import 없음).
// 평가내용 쪽 합이 지표 쪽수와 다르면 알리기만 하고 저장은 막지 않음(적재 검산은 할당 쪽수와 견줌 — lib/evals/load.ts checkLoad).

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * 평가내용별 쪽 합 ≠ 지표 쪽수면 알림 글, 같거나 견줄 수 없으면(지표 쪽수 없음·평가내용 쪽이 하나도 없음) null.
 * 할당 쪽수(assigned)가 지표 쪽수와 다르고 합이 할당과 같으면 그 사정(본문 밖 장 몫)을 덧붙임
 */
export function evalPagesNotice(itemPages: ReadonlyArray<number | null>, unitPages: number | null, assigned: number | null = null): string | null {
  if (unitPages === null) return null;
  const known = itemPages.filter((p): p is number => p !== null);
  if (!known.length) return null;
  const sum = round(known.reduce((a, b) => a + b, 0));
  if (sum === unitPages) return null;
  const blank = itemPages.length - known.length;
  const extra = [
    blank ? `쪽이 빈 평가내용 ${blank}개` : "",
    assigned !== null && assigned !== unitPages && sum === assigned ? `할당 ${assigned}쪽과는 같음 — 본문 밖 장 몫` : "",
  ].filter(Boolean);
  return `평가내용별 쪽 합 ${sum}쪽이 지표 쪽수 ${unitPages}쪽과 다릅니다${extra.length ? `(${extra.join(" · ")})` : ""}.`;
}
