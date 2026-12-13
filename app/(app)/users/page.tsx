import { UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CopyEmails } from "../../../components/users/copy-emails";
import { PeekEscape } from "../../../components/shell/peek-escape";
import { LinkTabs, NoAccess, PageHeader, Screen, T, Toolbar } from "../../../components/ui/kit";
import { type AppRole, ROLE_LABEL, requireAtLeast } from "../../../lib/auth/dal.ts";
import { EVAL_KINDS } from "../../../lib/evals/kinds.ts";
import { visibleEvalKinds } from "../../../lib/tracks/current.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { listUsers } from "../../../lib/users/queries.ts";
import { assignmentView } from "../../../lib/users/service.ts";
import { scopeSummary } from "../../../lib/users/team-groups.ts";
import { ActiveToggle, AssignmentEditor, EvalManagerEditor, InviteForm, UserEditForm, ViewScopeEditor } from "./user-forms";

export const metadata: Metadata = { title: "사용자·담당 과제 · 경평AI비서" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit" }).format(new Date(iso)).replace(/\s/g, "").replace(/\.$/, "") : "—";
const ROLE_CLASS: Record<AppRole, string> = {
  admin: "border-navy text-navy",
  pmo: "border-link text-link",
  dept_user: "border-field-line text-muted-2",
};
/** 활성 부서 담당자 가운데 아직 한 번도 로그인하지 않은 사람 */
const isNeverSignedIn = (u: { role: AppRole; active: boolean; lastSignInAt: string | null }) => u.role === "dept_user" && u.active && !u.lastSignInAt;
const cell = "border-b border-row-line px-3 whitespace-nowrap";

export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  const me = await requireAtLeast("pmo", "/users");
  if (!me) return <NoAccess title="사용자·담당 과제" need="성과관리팀" />;
  const isAdmin = me.role === "admin";
  const sp = await searchParams;
  const roleFilter = (["dept_user", "pmo", "admin"] as AppRole[]).find((r) => r === one(sp.role));
  const inactiveOnly = one(sp.status) === "inactive";
  const neverOnly = one(sp.status) === "never";
  const editId = one(sp.edit);
  const creating = one(sp.new) === "1";
  const { users, teams } = await listUsers();
  const shown = users
    .filter((u) => (roleFilter ? u.role === roleFilter : true) && (inactiveOnly ? !u.active : true) && (neverOnly ? isNeverSignedIn(u) : true))
    .sort((a, b) => Number(b.active) - Number(a.active));
  const editing = editId ? users.find((u) => u.id === editId) : undefined;
  const href = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (roleFilter) p.set("role", roleFilter);
    if (inactiveOnly) p.set("status", "inactive");
    if (neverOnly) p.set("status", "never");
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    const s = p.toString();
    return s ? `/users?${s}` : "/users";
  };
  const closeHref = href({});
  const chips: Array<{ key: string; status?: string; label: string; n: number; on: boolean; to: string }> = [
    { key: "", label: "전체", n: users.length, on: !roleFilter && !inactiveOnly && !neverOnly, to: "/users" },
    ...(["dept_user", "pmo", "admin"] as AppRole[]).map((r) => ({
      key: r,
      label: ROLE_LABEL[r],
      n: users.filter((u) => u.role === r).length,
      on: roleFilter === r && !inactiveOnly && !neverOnly,
      to: `/users?role=${r}`,
    })),
    { key: "never", label: "첫 로그인 전", n: users.filter(isNeverSignedIn).length, on: neverOnly, to: "/users?status=never" },
    { key: "inactive", label: "사용 중지", n: users.filter((u) => !u.active).length, on: inactiveOnly, to: "/users?status=inactive" },
  ];
  const panelOpen = creating || Boolean(editing);
  const createLabel = isAdmin ? "계정 만들기" : "담당자 추가";

  // 옆 창에서 담당 과제를 고르는 대상: 활성 부서 담당자(팀이 있는 사람)
  const canAssign = Boolean(editing && editing.role === "dept_user" && editing.active && editing.teamId !== null);
  const supabase = await createClient();
  const cards = canAssign ? await assignmentView(supabase, editing!.id, editing!.teamId) : [];
  const readOnlyTarget = Boolean(editing && !isAdmin && editing.role !== "dept_user");
  // 평가담당 체크: 보이는 평가구분(지표가 있는 것) + 이미 지정된 것만 — 보이는 평가구분이 없으면 이 칸 자체가 없음
  const visibleKinds = await visibleEvalKinds();
  const evalOptions = editing ? EVAL_KINDS.filter((k) => visibleKinds.has(k) || editing.evalKinds.includes(k)).map((k) => ({ kind: k, on: editing.evalKinds.includes(k) })) : [];
  const evalSection = editing && evalOptions.length ? (
    <EvalManagerEditor
      key={`${editing.id}:${editing.evalKinds.join(",")}`}
      userId={editing.id}
      options={evalOptions}
      isAdmin={isAdmin}
      canAdd={editing.active && editing.teamId !== null}
      note={
        !isAdmin
          ? "평가담당 지정·해제는 관리자만 합니다. 평가담당은 그 평가구분의 모든 지표를 쓰고, 성과관리팀은 보기만 합니다."
          : !editing.active
            ? "사용 중지된 계정에는 새로 지정할 수 없습니다(해제는 할 수 있습니다)."
            : editing.teamId === null
              ? "팀이 지정된 계정만 평가담당이 될 수 있습니다(해제는 할 수 있습니다)."
              : "평가담당은 그 평가구분의 모든 지표에 자료·지침·초안을 씁니다. 눌러서 바로 저장합니다."
      }
    />
  ) : null;

  // 열람 범위(관리자만): 팀 없는 부서 담당자(열람 전용 후보)나 이미 범위가 있는 계정에만
  const viewSection =
    isAdmin && editing && editing.role === "dept_user" && (editing.teamId === null || editing.viewScope) ? (
      <ViewScopeEditor
        key={`${editing.id}:${JSON.stringify(editing.viewScope)}`}
        userId={editing.id}
        teams={teams}
        value={editing.viewScope}
        canAdd={editing.active && editing.teamId === null}
        note={
          editing.teamId !== null
            ? "팀이 있는 계정에는 새로 지정할 수 없습니다(해제는 할 수 있습니다)."
            : !editing.active
              ? "사용 중지된 계정에는 새로 지정할 수 없습니다(해제는 할 수 있습니다)."
              : "부서장·기관장 같은 열람 전용 계정: 고른 팀(전체면 모든 팀)의 과제원장·경평 초안을 읽기만 합니다. 쓰기·AI·점검·공통 지식은 없습니다."
        }
      />
    ) : null;

  const peek = panelOpen ? (
    <aside
      role="dialog"
      aria-label={creating ? createLabel : "사용자 수정"}
      className="peek-sheet flex w-full max-w-[440px] flex-col border-l border-line-strong bg-paper shadow-peek"
    >
      <PeekEscape closeHref={closeHref} />
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line px-6 py-4 max-md:px-4">
        <h2 className="truncate font-serif text-lg font-bold text-navy">{creating ? createLabel : editing!.displayName || "이름 미입력"}</h2>
        <Link href={closeHref} scroll={false} aria-label="닫기 (Esc)" title="닫기 (Esc)" className="flex size-8 shrink-0 items-center justify-center rounded-md border border-field-line text-muted no-underline hover:border-navy max-md:size-10">
          ✕
        </Link>
      </div>
      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto p-6 max-md:p-4">
        {creating ? (
          <InviteForm teams={teams} isAdmin={isAdmin} />
        ) : readOnlyTarget ? (
          <div className="flex flex-col gap-2 text-sm text-muted-2">
            <p className="truncate" title={editing!.email}>
              {editing!.email}
            </p>
            <p>
              {ROLE_LABEL[editing!.role]} 계정입니다. 성과관리팀·관리자 계정은 관리자만 바꿀 수 있습니다.
            </p>
            {evalSection}
          </div>
        ) : (
          <>
            <UserEditForm
              key={editing!.id}
              teams={teams}
              isMe={editing!.id === me.id}
              isAdmin={isAdmin}
              user={{ id: editing!.id, email: editing!.email, displayName: editing!.displayName, role: editing!.role, teamId: editing!.teamId }}
            />
            {evalSection}
            {viewSection}
            {editing!.role === "dept_user" && editing!.teamId ? (
              <Link href={`/my?team=${editing!.teamId}`} className={`${T.btnSm} w-fit`}>
                이 팀 담당자 화면 보기
              </Link>
            ) : null}
            {canAssign && <AssignmentEditor key={`${editing!.id}:${cards.filter((c) => c.assigned).map((c) => c.id).join(",")}`} userId={editing!.id} teamName={editing!.teamName ?? ""} cards={cards} />}
            {editing!.id !== me.id && <ActiveToggle key={`${editing!.id}:${editing!.active}`} id={editing!.id} active={editing!.active} name={editing!.displayName || editing!.email} />}
          </>
        )}
      </div>
    </aside>
  ) : undefined;

  return (
    <Screen
      peek={peek}
      header={
        <PageHeader title="사용자·담당 과제" />
      }
    >
      <Toolbar>
        <LinkTabs label="역할" tabs={chips.map((c) => ({ href: c.to, label: c.label, n: c.n, on: c.on }))} />
        {neverOnly && <CopyEmails emails={shown.map((u) => u.email)} />}
        <Link
          href={href({ new: "1" })}
          scroll={false}
          aria-label={createLabel}
          title={createLabel}
          className="ml-auto flex h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-navy px-3 text-xs font-medium whitespace-nowrap text-white no-underline hover:opacity-90 max-md:hidden"
        >
          <UserPlus size={16} aria-hidden />
          {createLabel}
        </Link>
      </Toolbar>

        <section aria-label="사용자 목록" className="min-w-0 overflow-hidden rounded-lg border border-line bg-paper">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] table-fixed border-collapse text-sm">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[24%]" />
                <col />
                <col className="w-[104px]" />
                <col className="w-[92px]" />
                <col className="w-[76px]" />
              </colgroup>
              <thead>
                <tr className="h-10 bg-thead text-left text-xs font-semibold text-muted">
                  {["이름", "메일", "팀", "역할", "담당 과제", "최근 로그인"].map((h, i) => (
                    <th key={h} scope="col" title={h === "최근 로그인" ? "메일 링크로 마지막 로그인한 시각입니다. 로그인한 채로 다시 들어온 것은 관리 › 접속 기록에서 봅니다." : undefined} className={`border-b border-line px-3 whitespace-nowrap ${i === 0 ? T.stickTh : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => {
                  const selected = u.id === editId;
                  return (
                    <tr key={u.id} className={`h-12 ${selected ? "bg-row-hover" : "hover:bg-row-hover"} ${u.active ? "" : "text-muted"}`}>
                      <td className={`${cell} ${T.stickTd}`}>
                        <Link prefetch={false} href={href({ edit: u.id })} scroll={false} className={`block truncate no-underline hover:underline ${u.displayName && u.active ? "font-semibold text-navy" : "text-muted"}`} title="눌러서 수정">
                          {u.displayName || "이름 미입력"}
                          {u.id === me.id ? <span className="ml-1 text-xs font-normal text-muted">(나)</span> : null}
                          {!u.active ? <span className="ml-1 rounded-chip border border-field-line px-[5px] text-xs font-normal">중지</span> : null}
                        </Link>
                      </td>
                      <td className={`${cell} truncate text-muted-2`} title={u.email}>
                        {u.email}
                      </td>
                      <td className={`${cell} truncate text-muted-2`} title={[u.hq, u.teamName].filter(Boolean).join(" · ")}>
                        {u.teamName ? (
                          <>
                            {u.teamName}
                            {u.hq ? <span className="ml-1 text-xs text-muted">{u.hq}</span> : null}
                          </>
                        ) : (
                          <span className="text-muted">팀 없음</span>
                        )}
                      </td>
                      <td className={cell}>
                        <span className={`rounded-chip border px-[5px] text-xs leading-5 ${ROLE_CLASS[u.role]}`}>{ROLE_LABEL[u.role]}</span>
                        {u.evalKinds.length > 0 && (
                          <span className="ml-1 rounded-chip border border-field-line px-[5px] text-xs leading-5 text-muted-2" title={`평가담당: ${u.evalKinds.join("·")}`}>
                            평가담당
                          </span>
                        )}
                        {u.viewScope && (
                          <span className="ml-1 rounded-chip border border-field-line px-[5px] text-xs leading-5 text-muted-2" title={`열람 전용 — 과제원장·경평 초안 읽기만\n${scopeSummary(u.viewScope, teams).title}`}>
                            열람 전용 · {scopeSummary(u.viewScope, teams).text}
                          </span>
                        )}
                      </td>
                      <td className={`${cell} font-mono text-ui text-muted-2`} title={u.cardCount === null ? undefined : `담당 지정 ${u.assignedCount}장 · 팀 과제 ${u.cardCount}장`}>
                        {u.cardCount === null ? "전체" : u.teamId ? `${u.assignedCount}/${u.cardCount}장` : "—"}
                      </td>
                      <td className={`${cell} font-mono text-xs text-muted`}>{fmt(u.lastSignInAt)}</td>
                    </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted">
                      해당하는 사용자가 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
    </Screen>
  );
}
