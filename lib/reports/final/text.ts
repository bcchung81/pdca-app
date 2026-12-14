// 경평 초안 최종본 글 — 추출 글(문단·표 칸·글상자 순서대로)과 남은 【확인: …】 수(설계 D7). 입출력 없음.

import type { HwpDoc, Obj, Para } from "../../hwp/model.ts";
import { NEED_RE } from "../actuals.ts";

/** 문단·표 칸·글상자 글(문서 순서, 줄바꿈 구분 — 빈 줄은 뺌) */
export function finalText(doc: HwpDoc): string {
  const out: string[] = [];
  const obj = (o: Obj) => {
    if (o.kind === "table") for (const c of o.cells) c.paras.forEach(para);
    else if (o.kind !== "pic") {
      if (o.text) o.text.paras.forEach(para);
      o.children.forEach(obj);
    }
  };
  function para(p: Para) {
    let line = "";
    for (const it of p.items) {
      if (it.kind === "text") line += it.text;
      else if (it.kind === "tab") line += "\t";
      else if (it.kind === "br") {
        out.push(line);
        line = "";
      }
    }
    out.push(line);
    for (const it of p.items) if (it.kind === "obj") obj(it.obj);
  }
  for (const s of doc.sections) s.paras.forEach(para);
  return out.filter((l) => l.trim()).join("\n");
}

/** 남은 「【확인: …】」 수 — 경평 초안 자리표시와 같은 모양(actuals.ts NEED_RE) */
export function pendingConfirms(text: string): number {
  return text.match(NEED_RE)?.length ?? 0;
}
