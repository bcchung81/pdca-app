import Link from "next/link";
import { imagePendingChip } from "../../../materials/image-model.ts";
import { BpToggle } from "../../../../../components/reports/section-draft-button";
import { Tag } from "../../../../../components/ui/kit";
import { FIT_TAG } from "../../../../../components/ui/status-tone.ts";
import { fmtDateTime } from "../../../../../lib/format.ts";
import { RECOUNT_FAIL_HEAD, recountFailWarning } from "../../../../../lib/reports/draft-recount.ts";
import { fitWord } from "../../../../../lib/reports/draft-thread.ts";
import type { Composition } from "../../../../../lib/reports/composition.ts";
import { FIT_RANGE_TEXT } from "../../../../../lib/reports/fit.ts";
import { storyLabel } from "../../../../../lib/reports/frameworks.ts";
import type { ReportSectionSpec } from "../../../../../lib/reports/section.ts";
import { unitUsedChip } from "../../../../../components/reports/unit-words.ts";
import { FinalTag } from "../../../../../components/reports/final-tag";
import { sourceGroups } from "./derive.ts";
import type { DraftRow } from "./load.ts";

const evalNos = (mg: NonNullable<ReportSectionSpec["mg"]>) => [...new Set(mg.parts.map((p) => p.evalNo))].join("·");

/** 왼쪽 도구줄 칩(과제원장 편집기 도구줄 자리): 과제 · 어느 길로 쓰였는지 · 판면 어림 · 반영 근거 · 상태 */
export function ReportToolbar({
  spec,
  draft,
  composition,
  stale,
  unknown,
  bizStale,
  changed,
  recountFail,
  broken,
  unit = false,
  imagePending,
}: {
  spec: ReportSectionSpec | null;
  draft: DraftRow | null;
  composition: Composition | null;
  stale: boolean;
  unknown: string[];
  bizStale?: { text: string; title: string } | null;
  /** 집필 뒤 첨부가 바뀜(lib/reports/draft-changed.ts — 참고 등급, 카드 초안만) */
  changed?: { text: string; title: string } | null;
  /** 없는 숫자를 다시 세지 못한 까닭(lib/reports/draft-recount.ts) — 있으면 막힘 표지를 맨 앞에 */
  recountFail?: string | null;
  /** 저장된 초안이 모양 검사에 걸려 그리지 않음 */
  broken?: boolean;
  /** 평가구분 지표 초안(「반영」 칩은 지표 파일·평가 기준 — components/reports/unit-words.ts). 글이면 범위 칩에 적을 공식 번호(예: 「2-5-1」) — 지표 이름은 머리에 있어 칩에 안 씀(좁은 폭 겹침) */
  unit?: boolean | string;
  /** 확인 전 그림 판독 수치 수와 확인 전 파일의 첫 확인 페이지(2026-12-07 #13) — count가 0보다 크면 「그림 판독 · 확인 전 N」 칩, 없으면 예전 출력 그대로 */
  imagePending?: { count: number; href: string | null };
}) {
  const failTag = recountFail ? (
    <Tag tone="warnSolid" title={recountFailWarning(recountFail)}>
      {RECOUNT_FAIL_HEAD}
    </Tag>
  ) : null;
  if (!spec) {
    if (broken) {
      return (
        <>
          {failTag}
          <span className="text-xs text-muted">저장된 초안을 그릴 수 없음</span>
        </>
      );
    }
    return <span className="text-xs text-muted">{composition ? `초안 없음 · 구성안 ${draft?.outline_status === "approved" ? "승인" : "확인 전"}` : "초안 없음"}</span>;
  }
  const { files, lensUsed, priorUsed } = sourceGroups(spec);
  const fit = spec.fit;
  // 판면 한 마디(「0.5쪽에 맞음」·「N줄쯤 빔」 — 판정은 fitVerdict 하나, %·mm는 title)
  const word = fitWord(fit, spec.module);
  // 보이는 글은 사람이 고른 첨부·전년 절만 — 자동으로 고른 평가 근거 조각 수는 title에만(2026-11-04 개발자용 문구 빼기)
  const usedParts = [files.length ? `첨부 ${files.length}` : "", priorUsed.length ? `전년 절 ${priorUsed.length}` : ""].filter(Boolean);
  const usedTitle = [
    files.length ? `첨부: ${files.map((s) => s.name).join(", ")}` : "첨부 없이 만든 초안",
    priorUsed.length ? `전년 보고서 절: ${priorUsed.map((s) => s.name).join(", ")}` : "",
    lensUsed.length ? `평가 근거:\n${lensUsed.map((s) => s.name).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const unitChip = unit ? unitUsedChip(spec.sources) : null;
  const imgChip = imagePendingChip(imagePending);
  // 주황 점선 견본(미리보기 k-img와 같은 점선 모양 — 색은 하드코딩 대신 warn 토큰) + 글
  const imgTag = imgChip ? (
    <Tag tone="warn" title={imgChip.title}>
      <span aria-hidden className="mr-1 underline decoration-warn decoration-dashed decoration-[length:1.5px] underline-offset-2">
        12
      </span>
      {imgChip.text}
    </Tag>
  ) : null;
  return (
    <>
      {/* 막힘 경고 칩은 맨 앞 — 칩이 많아 줄이 바뀌어도 첫 줄에 */}
      {failTag}
      {stale && (
        <Tag tone="warnSolid" title="초안을 만든 뒤 원장 카드가 바뀌었습니다">
          원장이 바뀜 — 다시 만들기 권장
        </Tag>
      )}
      {bizStale && (
        <Tag tone="warnSolid" title={bizStale.title}>
          {bizStale.text}
        </Tag>
      )}
      {changed && <Tag title={changed.title}>{changed.text}</Tag>}
      {unknown.length > 0 && (
        <Tag tone="warn" title={`미리보기의 붉은 점선: ${unknown.join(", ")}`}>
          근거에 없는 숫자 {unknown.length}
        </Tag>
      )}
      {imgChip?.href ? (
        <Link href={imgChip.href} className="no-underline">
          {imgTag}
        </Link>
      ) : (
        imgTag
      )}
      {/* 평가구분 지표는 지표 이름 대신 번호만(이름은 머리 h1) — 감싸기에 넘침 보호(min-w-0·truncate, 전체는 title). kit Tag는 다른 화면이 같이 써서 고치지 않음 */}
      {spec.mg && unit ? (
        <span
          title={`${spec.mg.indicator} · 평가내용 ${evalNos(spec.mg)} · 절 ${spec.mg.parts.length}\n지금 초안 · ${fmtDateTime(draft?.updated_at)}`}
          className="block h-5 max-w-full min-w-0 truncate rounded-chip border border-link px-[5px] text-xs leading-5 whitespace-nowrap text-link"
        >
          {[typeof unit === "string" ? unit : "", `평가내용 ${evalNos(spec.mg)}`, `절 ${spec.mg.parts.length}`].filter(Boolean).join(" · ")}
        </span>
      ) : (
        <Tag tone="link" title={`지금 초안 · ${fmtDateTime(draft?.updated_at)}`}>
          {spec.mg ? `${spec.mg.indicator} · 평가내용 ${evalNos(spec.mg)} · 절 ${spec.mg.parts.length}` : `${spec.task.no} ${spec.sub.mark}. · ${spec.module}쪽`}
        </Tag>
      )}
      {/* 이 초안이 어느 길로 쓰였는지(2026-09-28): 구성안대로(승인하고 집필) · 구성안 안 씀(바로 만들기) · 구성안보다 먼저 쓴 초안 */}
      {spec.plan ? (
        <Tag tone="navy" title={`승인한 구성안${spec.plan.story ? `(${storyLabel(spec.plan.story, spec.plan.subStory)})` : ""}의 틀·블록 순서·도식대로 쓴 초안 — 같은 순서로 맞은 블록 ${spec.plan.matched}/${spec.plan.total}`}>
          구성안대로 · 짜임 {spec.plan.matched}/{spec.plan.total}
        </Tag>
      ) : composition && draft?.outline_at && draft?.updated_at && draft.outline_at > draft.updated_at ? (
        <Tag tone="warn" title="지금 구성안을 만들기 전에 쓴 초안입니다 — 구성안대로 쓰려면 오른쪽 아래 요청 칸 「집필」">
          구성안보다 먼저 쓴 초안
        </Tag>
      ) : composition && draft?.outline_status !== "approved" ? (
        <Tag tone="warn" title={`바로 만들기로 쓴 초안 — 지금 구성안${composition.story ? `(${storyLabel(composition.story, composition.subStory)})` : ""}의 틀·도식을 쓰지 않았습니다. 구성안대로 쓰려면 오른쪽 아래 요청 칸 「집필」`}>
          구성안 안 씀
        </Tag>
      ) : null}
      {/* 판면: 한 마디(1쪽에 맞음·N줄쯤 빔·조금 넘침·넘침) — 판정은 fitVerdict 하나, 어림 %·mm는 title에 */}
      {fit && word && (
        <Tag tone={FIT_TAG[word.tone]} title={`${word.title}(${fit.total}/${fit.budget}mm) · ${FIT_RANGE_TEXT}`}>
          {word.text}
        </Tag>
      )}
      {unitChip ? (
        <Tag tone={unitChip.any ? "navy" : "muted"} title={unitChip.title}>
          {unitChip.text}
        </Tag>
      ) : (
        <Tag tone={usedParts.length ? "navy" : "muted"} title={usedTitle}>
          반영: {usedParts.length ? usedParts.join(" · ") : "카드만"}
        </Tag>
      )}
    </>
  );
}

/** 최종본 칩(2026-12-14 D7): 「최종본」(올린 때·파일 이름은 title) + 남은 【확인】 수(참고 톤) — 최종본은 시스템 점검(없는 숫자·판면·같은 문장) 제외 */
export function FinalChips({ fileName, createdAt, pending }: { fileName: string; createdAt: string; pending: number }) {
  return (
    <>
      <FinalTag title={`최종본 · ${fmtDateTime(createdAt)} 올림 · ${fileName}\n한글에서 다듬어 올린 파일 그대로 — 시스템 점검(없는 숫자·판면·같은 문장) 제외`} />
      {pending > 0 && <Tag title="최종본 글에 남은 【확인: …】 자리 — 한글에서 채운 뒤 다시 올리면 없어집니다">남은 【확인】 {pending}</Tag>}
    </>
  );
}

/** 도구줄 오른쪽 끝(보기·확대 단추 뒤): BP */
export function ReportToolbarEnd({ uid, spec, canWrite }: { uid: string; spec: ReportSectionSpec | null; canWrite: boolean }) {
  if (!spec) return null;
  return (
    <>
      {canWrite && <BpToggle uid={uid} on={spec.task.bp} />}
    </>
  );
}
