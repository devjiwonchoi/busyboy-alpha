export type WebSearchEvalCase = {
  id: string;
  message: string;
  expectCurrentDate: boolean;
};

export const WEB_SEARCH_EVAL_CASES: WebSearchEvalCase[] = [
  {
    id: "korea-news-today",
    message: "오늘 한국 주요 뉴스 3개",
    expectCurrentDate: true,
  },
  {
    id: "nextjs-stable-version",
    message: "Next.js 최신 안정 버전?",
    expectCurrentDate: true,
  },
];
