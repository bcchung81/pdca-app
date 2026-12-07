// 큰 화면 단계 시간 한 줄 로그(2026-12-07 속도 P0 — .team/uxr/reports/PERF.md). 운영 5~7초 중 DB·콜드 스타트·렌더 몫을 나누려고
// 서버 컴포넌트가 단계마다 mark를 찍고 끝에 done()으로 한 줄 JSON(kind = page_timing)을 console.log — Vercel 로그에서 찾음(오류 로그 lib/ops/error-log.ts와 같은 꼴).
// 값에는 경로 틀과 ms만(글·사용자·식별자 없음): 경로의 uid·지표 id 같은 칸은 [id]로 바꿈(routeOf).

/** 경로 → 경로 틀: 쿼리·조각을 떼고, 소문자 영문·하이픈만인 칸과 [이름] 칸은 두고 나머지(숫자·대문자·한글이 섞인 식별자)는 [id] */
export function routeOf(path: string): string {
  const bare = path.split(/[?#]/)[0] || "/";
  return bare
    .split("/")
    .map((seg) => (seg === "" || /^[a-z-]+$/.test(seg) || /^\[[^\]]+\]$/.test(seg) ? seg : "[id]"))
    .join("/");
}

export interface PageTimer {
  /** 앞 표지(없으면 시작)부터 지금까지를 이 단계 ms로 */
  mark(step: string): void;
  /** 병렬·늦게 그리는 일: 부른 때부터 끝날 때까지를 이 단계 ms로(약속은 그대로 돌려줌). done() 뒤에 끝나면 그 단계만 따로 한 줄(late) */
  wrap<T>(step: string, p: Promise<T>): Promise<T>;
  /** 한 줄 남김(한 번만) */
  done(): void;
}

// 콜드 스타트 표지(2026-12-08): inst = 모듈을 처음 불러올 때 만든 무작위 값(사용자·요청과 무관), seq = 이 인스턴스의 page_timing 순번(1이면 첫 화면 = 콜드 후보), up = 모듈 적재 뒤 지난 초
const inst = Math.random().toString(36).slice(2, 8);
const loadedAt = performance.now();
let count = 0;

/** 단계 시간 기록기. now·log는 시험용 */
export function pageTimer(route: string, o: { now?: () => number; log?: (line: string) => void } = {}): PageTimer {
  const now = o.now ?? (() => performance.now());
  const log = o.log ?? ((line: string) => console.log(line));
  const r = routeOf(route);
  const start = now();
  let last = start;
  let ended = false;
  // 화면을 시작할 때 정함 — late 줄도 그 화면과 같은 값
  const seq = ++count;
  const up = Math.floor((performance.now() - loadedAt) / 1000);
  const steps: Record<string, number> = {};
  const line = (s: Record<string, number>, total: number, late = false) =>
    JSON.stringify({ t: new Date().toISOString(), kind: "page_timing", route: r, inst, seq, up, steps: s, total, ...(late ? { late: true } : {}) });
  return {
    mark(step) {
      const t = now();
      steps[step] = Math.round(t - last);
      last = t;
    },
    wrap(step, p) {
      const t0 = now();
      const end = () => {
        const ms = Math.round(now() - t0);
        if (ended) log(line({ [step]: ms }, Math.round(now() - start), true));
        else steps[step] = ms;
      };
      p.then(end, end);
      return p;
    },
    done() {
      if (ended) return;
      ended = true;
      log(line(steps, Math.round(now() - start)));
    },
  };
}
