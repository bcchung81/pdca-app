"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmEvalUnit } from "../../app/(app)/evals/confirm-actions";
import { useAsk } from "../ui/confirm-dialog";
import { imagePendingText } from "../../app/(app)/materials/image-model.ts";
import { T } from "../ui/kit";

/**
 * 지표 초안 확정·풀기 단추(평가담당·관리자 — 서버가 다시 막음). 확정하면 초안·구성안·자료 파일을 누구도 고치지 못하고(관리자도), 풀면 다시 고칠 수 있습니다.
 * 단추를 그릴지는 서버 화면이 unitUiState로 정함(canConfirm·canUnlock) — 여기서는 누르면 확인 창 → 액션 → 화면 새로 고침.
 * 자리는 작업대 도구줄 끝(한 줄 — 거절 글은 단추 앞에 줄여 보이고 전문은 title)
 */
export function UnitConfirm({ unitId, mode, imagePending }: { unitId: string; mode: "confirm" | "unlock"; /** 확인 안 한 그림 수치 수(그림 판독) — 있으면 확정 확인 창에 알림(막지 않음) */ imagePending?: number }) {
  const router = useRouter();
  const { ask, dialog } = useAsk();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const on = mode === "confirm";
  const run = () => {
    setMsg(null);
    start(async () => {
      const r = await confirmEvalUnit(unitId, on);
      if (!r.ok) {
        setMsg(r.message);
        return;
      }
      router.refresh();
    });
  };
  return (
    <div className="flex min-w-0 items-center gap-2">
      {msg && (
        <p role="alert" title={msg} className="max-w-64 truncate text-xs text-error">
          {msg}
        </p>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          ask(
            [
              on
                ? { title: "이 지표 초안을 확정할까요?", body: ["확정하면 초안·구성안·자료 파일을 고칠 수 없습니다(관리자도). 고치려면 확정을 풀어야 합니다.", ...[imagePendingText(imagePending)].filter((t): t is string => t !== null)], confirmLabel: "확정" }
                : { title: "확정을 풀까요?", body: ["풀면 다시 초안을 고칠 수 있습니다. 진행 중이던 AI 작업이 있으면 확정 시각이 바뀌어 저장이 충돌로 거절됩니다."], confirmLabel: "확정 풀기" },
            ],
            run,
          )
        }
        className={on ? T.btnPrimary : T.btn}
      >
        {pending ? "처리 중…" : on ? "이 지표 확정" : "확정 풀기"}
      </button>
      {dialog}
    </div>
  );
}
