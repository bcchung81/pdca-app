import { BookOpen, Files, Link2 } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { UnitHeadButton } from "../../app/(app)/evals/[unit]/derive.ts";
import { T } from "../ui/kit";

const ICON = { guide: BookOpen, match: Link2, files: Files } as const;

/**
 * 지표 작업대 머리의 옆 창 단추(지침 · 과제 매칭 N · 자료 N) — 경평 초안 작업대 머리의 단추 자리(DraftWorkspace actions)에 들어가 「수정 이력」과 같은 모양.
 * 모두 주소로 여는 옆 창(derive.ts unitHeadButtons — 열려 있는 창은 눌린 모양, 다시 누르면 닫음). 서버 부품(링크만).
 * 1680px 미만에서는 이름을 감추고 아이콘 + 수만(머리 한 줄에서 긴 지표 이름이 잘리지 않게 — 이름은 aria-label·title)
 */
export function UnitHeadLinks({ buttons }: { buttons: readonly UnitHeadButton[] }) {
  return (
    <>
      {buttons.map((b) => {
        const Icon = ICON[b.key];
        const name = b.count === null ? b.label : `${b.label} ${b.count}`;
        return (
          <Link
            key={b.key}
            href={b.href}
            scroll={false}
            aria-current={b.on ? "true" : undefined}
            aria-label={name}
            title={b.title}
            className={`${T.iconLabelBtn} ${b.on ? "border-navy bg-navy text-white" : "border-field-line text-ink hover:border-navy"}`}
          >
            <Icon size={16} aria-hidden />
            <span className="max-[1679px]:hidden">{b.label}</span>
            {b.count !== null && <span className={`font-mono ${b.on ? "text-white" : "text-muted-2"}`}>{b.count}</span>}
          </Link>
        );
      })}
    </>
  );
}

/** 도구줄 경고 칩(누르면 옆 창 — 「집필 뒤 재료가 바뀜」·재료 크기 80% 넘음). 모양은 Tag(warn)와 같고 링크만 다름 */
export function PeekChip({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return (
    <Link href={href} scroll={false} title={title} className="inline-flex h-5 shrink-0 items-center rounded-chip border border-warn px-[5px] text-xs leading-5 whitespace-nowrap text-warn no-underline hover:bg-warn-bg">
      {children}
    </Link>
  );
}
