import { revalidatePath } from "next/cache";

/**
 * 평가구분 설정·매칭을 저장한 뒤 다시 그릴 화면: 설정(/evals/settings)·지표 목록(/evals)·지표 초안 작업대(/evals/<지표>).
 * 고치는 곳이 작업대 옆 창·목록 옆 창·설정 셋으로 나뉘어, 어디서 고쳐도 지금 보는 화면이 새 값으로 다시 그려지게 함(지침을 고치면 작업대의 「집필 뒤 재료가 바뀜」 알림도).
 * unitId가 null이면(평가구분 공통 지침 — 모든 지표에 들어감) 작업대 전부(동적 경로 '/evals/[unit]' + 'page')
 */
export function revalidateEvalScreens(unitId: string | null): void {
  revalidatePath("/evals/settings");
  revalidatePath("/evals");
  if (unitId) revalidatePath(`/evals/${unitId}`);
  else revalidatePath("/evals/[unit]", "page");
}
