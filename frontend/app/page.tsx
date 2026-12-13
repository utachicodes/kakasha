"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import MathEditor, { MathEditorHandle } from "@/components/MathEditor";
import { API_BASE } from "@/lib/env";
import { badgeClass, badgeLabel, loadJSON, masteryLevel, parseMatrix, saveJSON } from "@/lib/helpers";
const DEFAULT_UID = "kakasha-user";

type Step = {
  title: string;
  rule: string;
  expression_latex: string;
  detail?: string;
  verification_status: string;
  engine: string;
};

type Solution = {
  operation: string;
  classification: string;
  input_latex: string;
  result_latex: string;
  result_str: string;
  steps: Step[];
  verification_status: string;
  verification_evidence: string;
  assumptions: string[];
  alternatives: { method: string; result_latex: string }[];
  engine: string;
};

// Backend response shapes. backend/app/*.py (main.py endpoints, solver /
// assess / engines / research / knowledge / store helpers) is the source of
// truth for these fields; only the fields the UI reads are modelled.
type ConvertedLatex = {
  expression: string;
  kind: string | null;
  variable: string | null;
  lower: string | null;
  upper: string | null;
  index_variable: string | null;
  extra: { order?: number; [key: string]: unknown };
};

type ExploreResponse = {
  expression_latex: string;
  variable: string;
  points: { x: number; y: number }[];
  engine: string;
};

type QuestionChoice = { id: string; text: string; latex: string };

type Question = {
  id: string;
  topic: string;
  difficulty: string;
  prompt_latex: string;
  prompt_text: string;
  choices: QuestionChoice[];
};

type GenerateResponse = { questions: Question[]; question_ids: string[] };

type Recommendation = { id: string; title: string; reason: string };

type GradeResultItem = {
  question_id: string;
  status?: string;
  topic?: string;
  correct?: boolean;
  your_choice?: string | null;
  correct_choice?: string;
  correct_answer?: string;
  evidence?: string;
};

type GradeResult = {
  user_id: string;
  score: number;
  total: number;
  percent: number;
  results: GradeResultItem[];
  per_topic: Record<string, { attempts: number; correct: number }>;
  recommendations: Recommendation[];
};

type Theorem = {
  id: string;
  statement: string;
  lean_code: string;
  requires_mathlib: boolean;
};

type ProveResult = {
  theorem_id: string;
  lean_code: string;
  engine: string;
  status: string;
  detail: string;
  compiler_output?: string;
};

type EngineFactor = { prime: number; exponent: number };

type EngineUnavailable = {
  engine: string;
  available: false;
  status: string;
  detail: string;
};

type PariResult =
  | EngineUnavailable
  | {
      engine: string;
      available: true;
      operation: string;
      verification_status: string;
      evidence: string;
      n?: number;
      result?: boolean | number | null;
      gp_output?: string;
      factors?: EngineFactor[];
      coeffs?: number[];
      curve?: string;
      rank?: number | null;
    };

type GapResult =
  | EngineUnavailable
  | {
      engine: string;
      available: true;
      operation: string;
      group: string;
      order: number;
      structure: string;
      verification_status: string;
      evidence: string;
    };

type SageResult =
  | EngineUnavailable
  | {
      engine: string;
      available: true;
      operation: string;
      verification_status: string;
      evidence: string;
      n?: number;
      factors?: EngineFactor[];
      curve?: string;
      rank?: number | null;
    };

type AbcTriple = { a: number; b: number; c: number; radical: number; quality: number };

type AbcResult = {
  status_label: string;
  bound: number;
  triples_with_quality_above_1: number;
  top: AbcTriple[];
  note: string;
};

type DioSolution = { x: number; y: number; z: number };

type DiophantineResult = {
  status_label: string;
  equation: string;
  bound: number;
  solutions_found: DioSolution[];
  count: number;
};

type DistributionStatsResult = {
  distribution: string;
  kind: string;
  params: Record<string, string | number>;
  x: string | null;
  result_str: string;
  result_latex: string;
  numeric: number | null;
  verification_status: string;
  evidence: string;
  engine: string;
};

type StringNumberRecord = Record<string, string | number>;

type CurriculumTopic = {
  id: string;
  title: string;
  level: string;
  prerequisites: string[];
  support: string;
  description: string;
};

type CapabilityEngine = {
  name: string;
  role: string;
  available: boolean;
  version?: string;
};

type TopicMastery = { attempts: number; correct: number; score: number };

type MasteryResponse = {
  user_id: string;
  topics: Record<string, TopicMastery>;
  recent_solves: unknown[];
  backend: string;
  recommendations: Recommendation[];
};

type ReviewDueItem = {
  topic: string;
  score: number;
  attempts: number;
  interval_days: number;
  days_since: number;
  reason: string;
  question?: Question;
  question_id?: string;
};

type DailyChallenge = {
  date: string;
  topic: string;
  questions: Question[];
  question_ids: string[];
};

type SharePayload = {
  expression?: string;
  latex?: string;
  operation?: string;
  variable?: string;
};

type ShareResponse = { code: string; path: string };

type CheckWorkResult = {
  ok: boolean;
  first_wrong_index: number | null;
  message: string;
  correct_result?: string;
  your_final?: string;
};

type OcrResponse = {
  kind: string;
  engine: string;
  text: string;
  needs_confirmation: boolean;
  detail?: string;
};

// Mirrors backend SolveRequest (main.py) field-for-field.
type SolveBody = {
  user_id: string;
  variable: string;
  operation: string;
  limit_point: string;
  lower: string;
  upper: string;
  series_terms: number;
  latex?: string;
  expression?: string;
  matrix?: string[][];
  matrix_operation?: string;
  graph_source?: number;
  graph_target?: number;
  ode_rhs?: string;
  ode_dependent?: string;
  ode_x0?: string;
  ode_y0?: string;
};

type SolveOpts = {
  operation?: string;
  source?: "math" | "plain";
  latex?: string;
  plain?: string;
  variable?: string;
  limitPoint?: string;
  lower?: string;
  upper?: string;
  seriesTerms?: number;
  matrixRows?: string;
  matrixOp?: string;
  graphOp?: string;
  graphSource?: number;
  graphTarget?: number;
  odeRhs?: string;
  odeDependent?: string;
  odeX0?: string;
  odeY0?: string;
  plainOnly?: boolean;
};

type Mode = "solve" | "learn" | "check" | "explore" | "exam" | "prove" | "research";

const MODES: { id: Mode; label: string; desc: string }[] = [
  { id: "solve", label: "Solve", desc: "Exact and numeric solving with a checked derivation for every result." },
  { id: "learn", label: "Learn", desc: "The same derivation revealed step by step, with the rule named at each step." },
  { id: "check", label: "Check my work", desc: "Submit your steps and get the first incorrect transformation identified." },
  { id: "explore", label: "Explore", desc: "Sample an expression over an interval and inspect its graph." },
  { id: "exam", label: "Exam", desc: "Generated questions whose answer keys are computed by the engine before you see them." },
  { id: "prove", label: "Prove", desc: "Candidate Lean 4 proofs. Verified only when the Lean kernel accepts them." },
  { id: "research", label: "Research", desc: "Computational experiments, always labelled as observations rather than proofs." },
];

type PaletteItem = { label: string; insert: string; display: string };

const PALETTE: { group: string; items: PaletteItem[] }[] = [
  {
    group: "Structure",
    items: [
      { label: "Fraction", insert: "\\frac{}{}", display: "\\frac{a}{b}" },
      { label: "Square root", insert: "\\sqrt{}", display: "\\sqrt{x}" },
      { label: "Superscript", insert: "^{}", display: "x^{2}" },
      { label: "Squared", insert: "^2", display: "x^2" },
      { label: "Subscript", insert: "_{}", display: "x_{1}" },
      { label: "Parentheses", insert: "\\left(\\right)", display: "(x)" },
      { label: "Absolute value", insert: "\\left|\\right|", display: "|x|" },
      { label: "Factorial", insert: "!", display: "!" },
      { label: "Euler number power", insert: "e^{}", display: "e^{x}" },
    ],
  },
  {
    group: "Calculus templates (editable, ready to solve)",
    items: [
      { label: "Indefinite integral", insert: "\\int x \\,dx", display: "\\int x \\, dx" },
      { label: "Definite integral", insert: "\\int_{0}^{1} x^{2} \\,dx", display: "\\int_{0}^{1} x^{2} \\, dx" },
      { label: "Derivative", insert: "\\frac{d}{dx}\\left(x^{2}\\right)", display: "\\frac{d}{dx} x^{2}" },
      { label: "Second derivative", insert: "\\frac{d^{2}}{dx^{2}}\\left(x^{3}\\right)", display: "\\frac{d^{2}}{dx^{2}} x^{3}" },
      { label: "Summation", insert: "\\sum_{k=1}^{n} k", display: "\\sum_{k=1}^{n} k" },
      { label: "Limit", insert: "\\lim_{x\\to0}\\frac{\\sin(x)}{x}", display: "\\lim_{x\\to0} \\frac{\\sin x}{x}" },
    ],
  },
  {
    group: "Functions",
    items: [
      { label: "Sine", insert: "\\sin()", display: "\\sin(x)" },
      { label: "Cosine", insert: "\\cos()", display: "\\cos(x)" },
      { label: "Tangent", insert: "\\tan()", display: "\\tan(x)" },
      { label: "Exponential", insert: "\\exp()", display: "\\exp(x)" },
      { label: "Logarithm", insert: "\\log()", display: "\\log(x)" },
      { label: "Natural log", insert: "\\ln()", display: "\\ln(x)" },
      { label: "Arcsine", insert: "\\arcsin()", display: "\\arcsin(x)" },
    ],
  },
  {
    group: "Greek letters and constants",
    items: [
      { label: "Pi", insert: "\\pi", display: "\\pi" },
      { label: "Infinity", insert: "\\infty", display: "\\infty" },
      { label: "Alpha", insert: "\\alpha", display: "\\alpha" },
      { label: "Beta", insert: "\\beta", display: "\\beta" },
      { label: "Gamma", insert: "\\gamma", display: "\\gamma" },
      { label: "Theta", insert: "\\theta", display: "\\theta" },
      { label: "Lambda", insert: "\\lambda", display: "\\lambda" },
      { label: "Mu", insert: "\\mu", display: "\\mu" },
      { label: "Phi", insert: "\\phi", display: "\\phi" },
      { label: "Omega", insert: "\\omega", display: "\\omega" },
    ],
  },
  {
    group: "Operators",
    items: [
      { label: "Multiply", insert: "\\cdot", display: "\\cdot" },
      { label: "Times", insert: "\\times", display: "\\times" },
      { label: "Divide", insert: "\\div", display: "\\div" },
      { label: "Plus minus", insert: "\\pm", display: "\\pm" },
    ],
  },
];

type Example = {
  title: string;
  desc: string;
  latex: string;
  plain: string;
  operation: string;
  variable?: string;
  lower?: string;
  upper?: string;
  odeRhs?: string;
  odeDependent?: string;
  matrixRows?: string;
  matrixOp?: string;
  limitPoint?: string;
  seriesTerms?: number;
  graphOp?: string;
  graphSource?: number;
  graphTarget?: number;
};

const EXAMPLES: Example[] = [
  { title: "Integration by parts", desc: "∫ x·eˣ dx, traced and verified", latex: "x\\exp(x)", plain: "x*exp(x)", operation: "integrate" },
  { title: "Definite integral", desc: "∫₀¹ x² dx = 1/3, quadrature-checked", latex: "\\int_{0}^{1} x^{2} \\,dx", plain: "x**2", operation: "integrate_definite", lower: "0", upper: "1" },
  { title: "Product rule", desc: "d/dx of x²·sin(x)", latex: "\\frac{d}{dx}\\left(x^{2}\\sin(x)\\right)", plain: "x**2*sin(x)", operation: "differentiate" },
  { title: "Famous limit", desc: "sin(x)/x as x → 0", latex: "\\lim_{x\\to0}\\frac{\\sin(x)}{x}", plain: "sin(x)/x", operation: "limit", limitPoint: "0" },
  { title: "Eigenvalues", desc: "[[2,1],[0,3]] with residual checks", latex: "", plain: "", operation: "matrix", matrixRows: "2,1\n0,3", matrixOp: "eigen" },
  { title: "Summation", desc: "Σ k from 1 to n", latex: "\\sum_{k=1}^{n} k", plain: "k", operation: "summation", variable: "k", lower: "1", upper: "n" },
  { title: "Differential equation", desc: "dy/dx = 2xy, verified by substitution", latex: "", plain: "2*x*y", operation: "ode", odeRhs: "2*x*y", odeDependent: "y" },
  { title: "Taylor series", desc: "sin(x) around 0, with error evidence", latex: "\\sin(x)", plain: "sin(x)", operation: "series_expand", limitPoint: "0", seriesTerms: 6 },
  { title: "Laplace transform", desc: "exp(−2x) → 1/(s+2), round-trip verified", latex: "\\exp(-2x)", plain: "exp(-2*x)", operation: "laplace" },
  { title: "Optimization", desc: "Critical points of x³ − 3x, classified", latex: "x^{3}-3x", plain: "x**3-3*x", operation: "optimize" },
  { title: "Shortest path", desc: "Graph: cheapest route 0 → 2", latex: "", plain: "", operation: "graph", matrixRows: "0,2,5\n2,0,1\n5,1,0", graphOp: "shortest", graphSource: 0, graphTarget: 2 },
];

type Stats = { solves: number; exactSolves: number; checksOk: number; exams: number; examAces: number; plots: number; proves: number; research: number };

type Lang = "en" | "fr" | "ar";

const LANGS: Lang[] = ["en", "fr", "ar"];

const STRINGS: Record<string, Record<Lang, string>> = {
  "mode.solve": { en: "Solve", fr: "Résoudre", ar: "حل" },
  "mode.learn": { en: "Learn", fr: "Apprendre", ar: "تعلّم" },
  "mode.check": { en: "Check my work", fr: "Vérifier mon travail", ar: "تحقق من عملي" },
  "mode.explore": { en: "Explore", fr: "Explorer", ar: "استكشف" },
  "mode.exam": { en: "Exam", fr: "Examen", ar: "امتحان" },
  "mode.prove": { en: "Prove", fr: "Démontrer", ar: "برهن" },
  "mode.research": { en: "Research", fr: "Recherche", ar: "بحث" },
  "desc.solve": { en: "Exact and numeric solving with a checked derivation for every result.", fr: "Résolution exacte et numérique avec une dérivation vérifiée pour chaque résultat.", ar: "حل دقيق وعددي مع اشتقاق موثّق لكل نتيجة." },
  "desc.learn": { en: "The same derivation revealed step by step, with the rule named at each step.", fr: "La même dérivation révélée étape par étape, avec la règle nommée à chaque étape.", ar: "نفس الاشتقاق يُكشف خطوة بخطوة مع تسمية القاعدة في كل خطوة." },
  "desc.check": { en: "Submit your steps and get the first incorrect transformation identified.", fr: "Soumettez vos étapes et recevez la première transformation incorrecte identifiée.", ar: "أرسل خطواتك واحصل على أول تحويل خاطئ محدّد." },
  "desc.explore": { en: "Sample an expression over an interval and inspect its graph.", fr: "Échantillonnez une expression sur un intervalle et inspectez son graphe.", ar: "عاين دالة على مجال وافحص رسمها البياني." },
  "desc.exam": { en: "Generated questions whose answer keys are computed by the engine before you see them.", fr: "Des questions générées dont les clés sont calculées par le moteur avant affichage.", ar: "أسئلة مُولّدة مفاتيحها محسوبة بالمحرك قبل عرضها." },
  "desc.prove": { en: "Candidate Lean 4 proofs. Verified only when the Lean kernel accepts them.", fr: "Preuves candidates en Lean 4. Vérifiées uniquement si le noyau Lean les accepte.", ar: "مسودات برهان Lean 4. موثّقة فقط إذا قبلها نواة Lean." },
  "desc.research": { en: "Computational experiments, always labelled as observations rather than proofs.", fr: "Expériences informatiques, toujours étiquetées comme observations et non comme preuves.", ar: "تجارب حاسوبية موسومة دائمًا كملاحظات لا كبراهين." },
  solveBtn: { en: "Solve", fr: "Résoudre", ar: "حل" },
  checkBtn: { en: "Check my work", fr: "Vérifier", ar: "تحقق" },
  plotBtn: { en: "Plot samples", fr: "Tracer", ar: "ارسم" },
  shareBtn: { en: "Share this problem", fr: "Partager ce problème", ar: "شارك هذه المسألة" },
  practiceBtn: { en: "Practice similar problems", fr: "Problèmes similaires", ar: "تدرب على مسائل مشابهة" },
  useResultBtn: { en: "Use result as a new problem", fr: "Utiliser le résultat", ar: "استخدم النتيجة كمسألة جديدة" },
  engines: { en: "Engines", fr: "Moteurs", ar: "المحركات" },
  curriculum: { en: "Curriculum", fr: "Programme", ar: "المنهج" },
  yourProgress: { en: "Your progress", fr: "Votre progression", ar: "تقدّمك" },
  todaysChallenge: { en: "Today's challenge", fr: "Défi du jour", ar: "تحدي اليوم" },
  dueReview: { en: "Due for review", fr: "À réviser", ar: "للمراجعة" },
  account: { en: "Account", fr: "Compte", ar: "الحساب" },
  signIn: { en: "Sign in", fr: "Se connecter", ar: "تسجيل الدخول" },
  createAccount: { en: "Create account", fr: "Créer un compte", ar: "إنشاء حساب" },
  signOut: { en: "Sign out", fr: "Se déconnecter", ar: "تسجيل الخروج" },
  email: { en: "Email", fr: "E-mail", ar: "البريد الإلكتروني" },
  password: { en: "Password", fr: "Mot de passe", ar: "كلمة المرور" },
  playgrounds: { en: "Playgrounds", fr: "Espaces d'exploration", ar: "ملاعب تفاعلية" },
  tryExample: { en: "Try an example (solves immediately)", fr: "Essayez un exemple (résolu immédiatement)", ar: "جرّب مثالًا (يُحل فورًا)" },
  derivation: { en: "Derivation", fr: "Dérivation", ar: "الاشتقاق" },
  result: { en: "Result", fr: "Résultat", ar: "النتيجة" },
  graph: { en: "Graph", fr: "Graphe", ar: "الرسم البياني" },
  photoBtn: { en: "Upload photo or PDF", fr: "Importer une photo ou un PDF", ar: "ارفع صورة أو PDF" },
};

function Tex({ latex, block = false }: { latex: string; block?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex || "", { displayMode: block, throwOnError: false });
    } catch {
      return null;
    }
  }, [latex, block]);
  // KaTeX failure path: render the raw string as a React text node (escaped
  // by React). Never inject unescaped LaTeX via dangerouslySetInnerHTML.
  if (html === null) return <span>{latex}</span>;
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function postJson<T>(path: string, body: unknown, extraHeaders: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  // Backend JSON is genuinely untyped at this boundary: hold the parsed value
  // as unknown, then make the single justified casts below to the
  // caller-declared T / detail shape (same pattern as loadJSON in
  // lib/helpers.ts). Non-JSON bodies keep the pre-existing tolerance: data
  // stays {}, so an error surfaces the status (or {} is returned on success).
  let data: unknown = {};
  try {
    data = JSON.parse(text);
  } catch {
    // Non-JSON body (e.g. a proxy 502 HTML page): fall through to the status error below.
  }
  if (!res.ok) {
    const detail =
      typeof data === "object" && data !== null && "detail" in data
        ? (data as { detail?: unknown }).detail
        : undefined;
    throw new Error(detail ? String(detail) : `request failed (${res.status})`);
  }
  return data as T;
}

function Plot({ points }: { points: { x: number; y: number }[] }) {
  const [trace, setTrace] = useState<number | null>(null);
  if (points.length < 2) return <p className="muted">No plottable points returned yet. Enter an expression and plot its samples.</p>;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
  const W = 640, H = 300, pad = 30;
  const sx = (x: number) => pad + ((x - minX) / (maxX - minX || 1)) * (W - 2 * pad);
  const sy = (y: number) => H - pad - ((y - minY) / (maxY - minY || 1)) * (H - 2 * pad);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  const traced = trace !== null ? points[trace] : null;
  let slope: number | null = null;
  if (trace !== null && trace > 0 && trace < points.length - 1) {
    const dx = points[trace + 1].x - points[trace - 1].x;
    slope = dx === 0 ? null : (points[trace + 1].y - points[trace - 1].y) / dx;
  }
  function handlePointer(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const xVal = minX + ratio * (maxX - minX);
    let best = 0, bestDist = Infinity;
    points.forEach((p, i) => { const d = Math.abs(p.x - xVal); if (d < bestDist) { bestDist = d; best = i; } });
    setTrace(best);
  }
  function handleKeys(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setTrace((t) => {
      const cur = t ?? Math.floor(points.length / 2);
      const next = e.key === "ArrowRight" ? cur + 1 : cur - 1;
      return Math.max(0, Math.min(points.length - 1, next));
    });
  }
  const tSpan = (maxX - minX) * 0.16;
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Graph of the sampled expression. Use arrow keys to trace points."
        tabIndex={0} onKeyDown={handleKeys} onPointerMove={handlePointer} onPointerLeave={() => setTrace(null)}
        style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10, touchAction: "none", cursor: "crosshair" }}
      >
        <line x1={sx(minX)} y1={sy(0)} x2={sx(maxX)} y2={sy(0)} stroke="var(--line-strong)" />
        <line x1={sx(0)} y1={sy(minY)} x2={sx(0)} y2={sy(maxY)} stroke="var(--line-strong)" />
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
        {traced && slope !== null && (
          <line
            x1={sx(traced.x - tSpan)} y1={sy(traced.y - slope * tSpan)}
            x2={sx(traced.x + tSpan)} y2={sy(traced.y + slope * tSpan)}
            stroke="var(--gold)" strokeWidth={2} strokeDasharray="5 4"
          />
        )}
        {traced && <circle cx={sx(traced.x)} cy={sy(traced.y)} r={5} fill="var(--gold)" stroke="var(--panel)" strokeWidth={2} />}
      </svg>
      <div className="trace-readout" aria-live="polite">
        {traced
          ? `x = ${traced.x.toFixed(3)} · f(x) = ${traced.y.toFixed(4)}${slope !== null ? ` · slope ≈ ${slope.toFixed(3)} (dashed gold tangent)` : ""}`
          : "Hover or use arrow keys to trace the curve."}
      </div>
    </div>
  );
}

function RiemannWidget() {
  const presets = [
    { label: "x² on [0, 1]", f: (x: number) => x * x, a: 0, b: 1, exact: 1 / 3, exactLabel: "1/3" },
    { label: "sin(x) on [0, π]", f: (x: number) => Math.sin(x), a: 0, b: Math.PI, exact: 2, exactLabel: "2" },
    { label: "eˣ on [0, 1]", f: (x: number) => Math.exp(x), a: 0, b: 1, exact: Math.E - 1, exactLabel: "e − 1" },
  ];
  const [presetIdx, setPresetIdx] = useState(0);
  const [n, setN] = useState(8);
  const [method, setMethod] = useState<"left" | "right" | "mid" | "trap">("mid");
  const p = presets[presetIdx];
  const w = (p.b - p.a) / n;
  let sum = 0;
  const rects: { x: number; h: number; x0: number }[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = p.a + i * w;
    const sampleX = method === "left" ? x0 : method === "right" ? x0 + w : method === "mid" ? x0 + w / 2 : x0;
    const hgt = p.f(sampleX);
    rects.push({ x: sampleX, h: hgt, x0 });
    if (method === "trap") {
      sum += (w * (p.f(x0) + p.f(x0 + w))) / 2;
    } else {
      sum += w * hgt;
    }
  }
  const W = 640, H = 280, pad = 34;
  let maxY = 0;
  for (let i = 0; i <= 60; i++) maxY = Math.max(maxY, Math.abs(p.f(p.a + ((p.b - p.a) * i) / 60)));
  maxY = Math.max(maxY * 1.15, 0.1);
  const sx = (x: number) => pad + ((x - p.a) / (p.b - p.a)) * (W - 2 * pad);
  const sy = (y: number) => H - pad - (y / maxY) * (H - 2 * pad);
  const curve = Array.from({ length: 81 }, (_, i) => {
    const x = p.a + ((p.b - p.a) * i) / 80;
    return `${i === 0 ? "M" : "L"}${sx(x).toFixed(1)},${sy(p.f(x)).toFixed(1)}`;
  }).join(" ");
  return (
    <div>
      <div className="chips">
        {presets.map((pr, i) => (
          <button key={pr.label} className="chip" aria-pressed={presetIdx === i} onClick={() => setPresetIdx(i)}>{pr.label}</button>
        ))}
        {(["left", "right", "mid", "trap"] as const).map((m) => (
          <button key={m} className="chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{m === "mid" ? "midpoint" : m === "trap" ? "trapezoid" : `${m} endpoints`}</button>
        ))}
      </div>
      <label className="field">
        <span>Rectangles n = {n}</span>
        <input type="range" min={1} max={48} step={1} value={n} onChange={(e) => setN(Number(e.target.value))} />
      </label>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Riemann sum rectangles" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        {rects.map((r, i) => (
          <rect key={i} x={sx(r.x0)} y={sy(Math.max(r.h, 0))} width={Math.max(sx(r.x0 + w) - sx(r.x0) - 1, 1)} height={Math.abs(sy(0) - sy(r.h))} fill="var(--accent)" opacity={0.28} stroke="var(--accent)" strokeWidth={0.7} />
        ))}
        <path d={curve} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
        <line x1={pad} y1={sy(0)} x2={W - pad} y2={sy(0)} stroke="var(--line-strong)" />
      </svg>
      <p className="trace-readout">
        Approximation: <strong>{sum.toFixed(5)}</strong> · Exact integral: <strong>{p.exactLabel}</strong> ({p.exact.toFixed(5)}) · Error: <strong>{Math.abs(sum - p.exact).toFixed(5)}</strong>
      </p>
      <p className="muted">Drag n upwards and watch the rectangles converge. Trapezoid counts partial end rectangles through the average rule.</p>
    </div>
  );
}

function ModularWidget() {
  const [N, setN] = useState(48);
  const [M, setM] = useState(19);
  const effM = M >= N ? 2 : M;
  const cx = 320, cy = 170, R = 132;
  const pt = (k: number) => {
    const ang = -Math.PI / 2 + (2 * Math.PI * k) / N;
    return { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) };
  };
  return (
    <div>
      <div className="row">
        <label className="field"><span>Points N = {N}</span><input type="range" min={8} max={96} step={1} value={N} onChange={(e) => setN(Number(e.target.value))} /></label>
        <label className="field"><span>Multiplier M = {effM}</span><input type="range" min={2} max={95} step={1} value={effM} onChange={(e) => setM(Number(e.target.value))} /></label>
      </div>
      <svg viewBox="0 0 640 340" role="img" aria-label="Modular multiplication circle" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        {Array.from({ length: N }, (_, k) => {
          const a = pt(k), b = pt((k * effM) % N);
          return <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--accent)" strokeWidth={0.7} opacity={0.35} />;
        })}
        {Array.from({ length: N }, (_, k) => { const a = pt(k); return <circle key={`p${k}`} cx={a.x} cy={a.y} r={2.2} fill="var(--gold)" />; })}
        <text x={pt(0).x} y={pt(0).y - 8} textAnchor="middle" fontSize={13} fill="var(--ink)">0</text>
      </svg>
      <p className="muted">Every point k is joined to k·{effM} mod {N}. Cardioid and star patterns appear and break as M changes. Try M near N/2, and M = N − 1.</p>
    </div>
  );
}

function BinomialWidget() {
  const [n, setN] = useState(18);
  const [prob, setProb] = useState(0.35);
  const [overlay, setOverlay] = useState(true);
  const pmf: number[] = [Math.pow(1 - prob, n)];
  for (let k = 1; k <= n; k++) pmf.push((pmf[k - 1] * ((n - k + 1) / k) * (prob / (1 - prob))));
  const maxP = Math.max(...pmf) * 1.2;
  const mean = n * prob;
  const sd = Math.sqrt(n * prob * (1 - prob));
  const W = 640, H = 280, pad = 34;
  const bw = (W - 2 * pad) / (n + 1);
  const sx = (k: number) => pad + k * bw;
  const sy = (v: number) => H - pad - (v / maxP) * (H - 2 * pad);
  const normalPath = overlay && sd > 0
    ? Array.from({ length: 81 }, (_, i) => {
        const x = (i / 80) * n;
        const pdf = Math.exp(-((x - mean) ** 2) / (2 * sd * sd)) / (sd * Math.sqrt(2 * Math.PI));
        return `${i === 0 ? "M" : "L"}${(pad + (x + 0.5) * bw).toFixed(1)},${sy(pdf).toFixed(1)}`;
      }).join(" ")
    : null;
  return (
    <div>
      <div className="row">
        <label className="field"><span>Trials n = {n}</span><input type="range" min={1} max={40} step={1} value={n} onChange={(e) => setN(Number(e.target.value))} /></label>
        <label className="field"><span>Probability p = {prob.toFixed(2)}</span><input type="range" min={0.05} max={0.95} step={0.05} value={prob} onChange={(e) => setProb(Number(e.target.value))} /></label>
      </div>
      <label className="choice"><input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} /> Overlay normal curve</label>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Binomial distribution bars" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        {pmf.map((v, k) => (
          <rect key={k} x={sx(k) + 1} y={sy(v)} width={bw - 2} height={H - pad - sy(v)} fill="var(--accent)" opacity={0.85} rx={2} />
        ))}
        {normalPath && <path d={normalPath} fill="none" stroke="var(--gold)" strokeWidth={2.5} />}
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="var(--line-strong)" />
      </svg>
      <p className="trace-readout">Mean np = {mean.toFixed(2)} · Standard deviation √(npq) = {sd.toFixed(2)} · Most likely count: {pmf.indexOf(Math.max(...pmf))}</p>
    </div>
  );
}

function MatrixWidget() {
  const [a, setA] = useState(1.5);
  const [b, setB] = useState(0.5);
  const [c, setC] = useState(-0.5);
  const [d, setD] = useState(1);
  const det = a * d - b * c;
  const W = 640, H = 320, cx = 320, cy = 160, scale = 52;
  const T = (x: number, y: number) => ({ x: cx + (a * x + b * y) * scale, y: cy - (c * x + d * y) * scale });
  const gridLines: React.ReactNode[] = [];
  for (let gi = -2; gi <= 2; gi++) {
    if (gi === 0) continue;
    const v1 = T(gi, -2), v2 = T(gi, 2), h1 = T(-2, gi), h2 = T(2, gi);
    gridLines.push(<line key={`v${gi}`} x1={v1.x} y1={v1.y} x2={v2.x} y2={v2.y} stroke="var(--line)" strokeWidth={1} />);
    gridLines.push(<line key={`h${gi}`} x1={h1.x} y1={h1.y} x2={h2.x} y2={h2.y} stroke="var(--line)" strokeWidth={1} />);
  }
  const square = [T(0, 0), T(1, 0), T(1, 1), T(0, 1)].map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const arrow = (from: { x: number; y: number }, to: { x: number; y: number }, color: string, key: string) => (
    <g key={key}>
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={color} strokeWidth={3} />
      <circle cx={to.x} cy={to.y} r={4} fill={color} />
    </g>
  );
  const slider = (label: string, val: number, set: (v: number) => void) => (
    <label className="field"><span>{label} = {val.toFixed(2)}</span><input type="range" min={-2} max={2} step={0.25} value={val} onChange={(e) => set(Number(e.target.value))} /></label>
  );
  return (
    <div>
      <div className="row">{slider("a", a, setA)}{slider("b", b, setB)}{slider("c", c, setC)}{slider("d", d, setD)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Matrix transformation of the grid" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        {gridLines}
        <polygon points={square} fill="var(--accent)" opacity={0.25} stroke="var(--accent)" strokeWidth={2} />
        {arrow(T(0, 0), T(1, 0), "var(--gold)", "ihat")}
        {arrow(T(0, 0), T(0, 1), "#b3541e", "jhat")}
        <text x={T(1, 0).x + 6} y={T(1, 0).y} fontSize={14} fill="var(--gold)">î → first column</text>
        <text x={T(0, 1).x + 6} y={T(0, 1).y} fontSize={14} fill="#b3541e">ĵ → second column</text>
      </svg>
      <p className="trace-readout">
        Matrix [[{a.toFixed(2)}, {b.toFixed(2)}], [{c.toFixed(2)}, {d.toFixed(2)}]] · determinant = {det.toFixed(2)} · signed area scale{" "}
        {det === 0 ? "(zero: the grid collapses onto a line)" : det > 0 ? "(orientation preserved)" : "(orientation flipped)"}
      </p>
    </div>
  );
}

function EigenHuntWidget() {
  const [a, setA] = useState(2);
  const [b, setB] = useState(1);
  const [c, setC] = useState(0);
  const [d, setD] = useState(3);
  const [angle, setAngle] = useState(35);
  const th = (angle * Math.PI) / 180;
  const vx = Math.cos(th), vy = Math.sin(th);
  const avx = a * vx + b * vy, avy = c * vx + d * vy;
  const cross = vx * avy - vy * avx;
  const stretch = Math.hypot(avx, avy);
  const collinear = Math.abs(cross) < 1e-6 * Math.max(1, stretch);
  const lambda = vx * avx + vy * avy;
  const tr = a + d, det = a * d - b * c;
  const disc = tr * tr - 4 * det;
  const W = 640, H = 300, cx = 320, cy = 150, R = 105;
  const P = (x: number, y: number) => ({ x: cx + x * R, y: cy - y * R });
  const vEnd = P(vx, vy), avEnd = P(avx, avy);
  const slider = (label: string, val: number, set: (v: number) => void, min = -2, max = 3, step = 0.25) => (
    <label className="field"><span>{label} = {val.toFixed(2)}</span><input type="range" min={min} max={max} step={step} value={val} onChange={(e) => set(Number(e.target.value))} /></label>
  );
  return (
    <div>
      <div className="row">{slider("a", a, setA)}{slider("b", b, setB)}{slider("c", c, setC)}{slider("d", d, setD)}</div>
      <label className="field"><span>Direction angle = {angle}°</span><input type="range" min={0} max={179} step={1} value={angle} onChange={(e) => setAngle(Number(e.target.value))} /></label>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Eigenvector hunt" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--line-strong)" strokeDasharray="4 4" />
        <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="var(--line)" />
        <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="var(--line)" />
        <line x1={cx} y1={cy} x2={vEnd.x} y2={vEnd.y} stroke="var(--gold)" strokeWidth={3.5} />
        <circle cx={vEnd.x} cy={vEnd.y} r={6} fill="var(--gold)" />
        <line x1={cx} y1={cy} x2={avEnd.x} y2={avEnd.y} stroke={collinear ? "var(--ok)" : "var(--accent)"} strokeWidth={collinear ? 4.5 : 3} />
        <circle cx={avEnd.x} cy={avEnd.y} r={6} fill={collinear ? "var(--ok)" : "var(--accent)"} />
        <text x={vEnd.x + 8} y={vEnd.y - 6} fontSize={14} fill="var(--gold)">v</text>
        <text x={avEnd.x + 8} y={avEnd.y + 16} fontSize={14} fill={collinear ? "var(--ok)" : "var(--accent)"}>Av</text>
      </svg>
      <p className="trace-readout">
        {collinear
          ? `Eigenvector found: Av = λv with λ = ${lambda.toFixed(3)}. The image stayed on the same line.`
          : `Not an eigenvector here: Av points off the line of v (stretch ×${stretch.toFixed(2)}). Rotate the angle until gold and blue align.`}
        {" "}Eigenvalues of the matrix: {disc >= 0
          ? `${((tr + Math.sqrt(disc)) / 2).toFixed(3)}, ${((tr - Math.sqrt(disc)) / 2).toFixed(3)}`
          : "none real (rotation-like matrix)"}
      </p>
    </div>
  );
}

function TangentWidget() {
  const presets = [
    { label: "x²", f: (x: number) => x * x, fp: (x: number) => 2 * x },
    { label: "sin(x)", f: (x: number) => Math.sin(x), fp: (x: number) => Math.cos(x) },
    { label: "eˣ", f: (x: number) => Math.exp(x), fp: (x: number) => Math.exp(x) },
    { label: "x³", f: (x: number) => x ** 3, fp: (x: number) => 3 * x * x },
  ];
  const [idx, setIdx] = useState(0);
  const [x0, setX0] = useState(1.2);
  const p = presets[idx];
  const lo = -3, hi = 3;
  const W = 640, H = 300, pad = 34;
  let maxAbs = 0.1;
  for (let i = 0; i <= 60; i++) maxAbs = Math.max(maxAbs, Math.abs(p.f(lo + ((hi - lo) * i) / 60)));
  const sx = (x: number) => pad + ((x - lo) / (hi - lo)) * (W - 2 * pad);
  const sy = (y: number) => H / 2 - (y / (maxAbs * 1.25)) * (H / 2 - pad);
  const curve = Array.from({ length: 121 }, (_, i) => {
    const x = lo + ((hi - lo) * i) / 120;
    return `${i === 0 ? "M" : "L"}${sx(x).toFixed(1)},${sy(p.f(x)).toFixed(1)}`;
  }).join(" ");
  const slope = p.fp(x0);
  const y0 = p.f(x0);
  function onPointer(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    setX0(Math.max(lo, Math.min(hi, lo + ratio * (hi - lo))));
  }
  return (
    <div>
      <div className="chips">
        {presets.map((pr, i) => <button key={pr.label} className="chip" aria-pressed={idx === i} onClick={() => setIdx(i)}>{pr.label}</button>)}
      </div>
      <label className="field"><span>Point x₀ = {x0.toFixed(2)} (or drag on the curve)</span><input type="range" min={lo} max={hi} step={0.05} value={x0} onChange={(e) => setX0(Number(e.target.value))} /></label>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Tangent line at a point" onPointerMove={onPointer}
        style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10, touchAction: "none", cursor: "grab" }}>
        <line x1={pad} y1={sy(0)} x2={W - pad} y2={sy(0)} stroke="var(--line-strong)" />
        <line x1={sx(0)} y1={pad} x2={sx(0)} y2={H - pad} stroke="var(--line)" />
        <path d={curve} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
        <line x1={sx(x0 - 1.1)} y1={sy(y0 - slope * 1.1)} x2={sx(x0 + 1.1)} y2={sy(y0 + slope * 1.1)} stroke="var(--gold)" strokeWidth={2.5} strokeDasharray="6 4" />
        <circle cx={sx(x0)} cy={sy(y0)} r={6} fill="var(--gold)" stroke="var(--panel)" strokeWidth={2} />
      </svg>
      <p className="trace-readout">At x₀ = {x0.toFixed(2)}: f(x₀) = {y0.toFixed(3)}, slope f′(x₀) = {slope.toFixed(3)}. The dashed line is tangent there.</p>
    </div>
  );
}

function TaylorWidget() {
  const presets = [
    {
      label: "sin(x)", f: (x: number) => Math.sin(x),
      partial: (x: number, n: number) => { let s = 0, fact = 1; for (let k = 0; k <= n; k++) { fact = 1; for (let m = 2; m <= 2 * k + 1; m++) fact *= m; s += ((-1) ** k) * x ** (2 * k + 1) / fact; } return s; },
    },
    {
      label: "eˣ", f: (x: number) => Math.exp(x),
      partial: (x: number, n: number) => { let s = 0, fact = 1, pow = 1; for (let k = 0; k <= n; k++) { if (k > 0) { fact *= k; pow *= x; } s += pow / fact; } return s; },
    },
    {
      label: "1/(1−x)", f: (x: number) => 1 / (1 - x),
      partial: (x: number, n: number) => { let s = 0, pow = 1; for (let k = 0; k <= n; k++) { s += pow; pow *= x; } return s; },
    },
  ];
  const [idx, setIdx] = useState(0);
  const [terms, setTerms] = useState(3);
  const p = presets[idx];
  const lo = -1.5, hi = 1.5;
  const W = 640, H = 300, pad = 34;
  let maxAbs = 0.5;
  for (let i = 0; i <= 80; i++) {
    const x = lo + ((hi - lo) * i) / 80;
    if (Math.abs(p.f(x)) < 20) maxAbs = Math.max(maxAbs, Math.abs(p.f(x)));
    if (Math.abs(p.partial(x, terms)) < 20) maxAbs = Math.max(maxAbs, Math.abs(p.partial(x, terms)));
  }
  const sx = (x: number) => pad + ((x - lo) / (hi - lo)) * (W - 2 * pad);
  const sy = (y: number) => H / 2 - (y / (maxAbs * 1.15)) * (H / 2 - pad);
  const pathFor = (fn: (x: number) => number) => Array.from({ length: 121 }, (_, i) => {
    const x = lo + ((hi - lo) * i) / 120;
    const y = fn(x);
    const clamped = Math.max(-maxAbs * 1.3, Math.min(maxAbs * 1.3, y));
    return `${i === 0 ? "M" : "L"}${sx(x).toFixed(1)},${sy(clamped).toFixed(1)}`;
  }).join(" ");
  const errAt1 = Math.abs(p.f(1) - p.partial(1, terms));
  return (
    <div>
      <div className="chips">
        {presets.map((pr, i) => <button key={pr.label} className="chip" aria-pressed={idx === i} onClick={() => setIdx(i)}>{pr.label}</button>)}
      </div>
      <label className="field"><span>Highest term degree index n = {terms} (terms 0..n)</span><input type="range" min={0} max={9} step={1} value={terms} onChange={(e) => setTerms(Number(e.target.value))} /></label>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Taylor partial sums converging" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        <line x1={pad} y1={sy(0)} x2={W - pad} y2={sy(0)} stroke="var(--line-strong)" />
        <line x1={sx(0)} y1={pad} x2={sx(0)} y2={H - pad} stroke="var(--line)" />
        <path d={pathFor(p.f)} fill="none" stroke="var(--bad)" strokeWidth={2.5} />
        <path d={pathFor((x) => p.partial(x, terms))} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
      </svg>
      <p className="trace-readout">Red: f(x). Blue: partial sum. Error at x = 1: {errAt1.toFixed(5)}. More terms hug the curve longer near 0; 1/(1−x) breaks down at x = 1.</p>
    </div>
  );
}

function SurfaceWidget() {
  const presets = [
    { label: "Saddle x² − y²", f: (x: number, y: number) => (x * x - y * y) / 2 },
    { label: "Bowl x² + y²", f: (x: number, y: number) => (x * x + y * y) / 3 },
    { label: "Wave sin(x)cos(y)", f: (x: number, y: number) => Math.sin(x * 1.6) * Math.cos(y * 1.6) * 1.4 },
    { label: "Gaussian hill", f: (x: number, y: number) => Math.exp(-(x * x + y * y)) * 2 },
  ];
  const [idx, setIdx] = useState(2);
  const [az, setAz] = useState(35);
  const [el, setEl] = useState(35);
  const p = presets[idx];
  const azR = (az * Math.PI) / 180, elR = (el * Math.PI) / 180;
  const N = 12, lim = 2;
  const proj = (x: number, y: number, z: number) => {
    const x1 = x * Math.cos(azR) - y * Math.sin(azR);
    const y1 = x * Math.sin(azR) + y * Math.cos(azR);
    const y2 = y1 * Math.cos(elR) - z * Math.sin(elR);
    const depth = y1 * Math.sin(elR) + z * Math.cos(elR);
    return { X: 320 + x1 * 62, Y: 165 - y2 * 62, depth, z };
  };
  const faces: { pts: string; depth: number; z: number }[] = [];
  let minZ = Infinity, maxZ = -Infinity;
  const grid: { X: number; Y: number; depth: number; z: number }[][] = [];
  for (let i = 0; i <= N; i++) {
    grid.push([]);
    for (let j = 0; j <= N; j++) {
      const x = -lim + (2 * lim * i) / N;
      const y = -lim + (2 * lim * j) / N;
      const z = p.f(x, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      grid[i].push(proj(x, y, z));
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const quad = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
      faces.push({
        pts: quad.map((q) => `${q.X.toFixed(1)},${q.Y.toFixed(1)}`).join(" "),
        depth: quad.reduce((s, q) => s + q.depth, 0) / 4,
        z: quad.reduce((s, q) => s + q.z, 0) / 4,
      });
    }
  }
  faces.sort((a, b2) => a.depth - b2.depth);
  return (
    <div>
      <div className="chips">
        {presets.map((pr, i) => <button key={pr.label} className="chip" aria-pressed={idx === i} onClick={() => setIdx(i)}>{pr.label}</button>)}
      </div>
      <div className="row">
        <label className="field"><span>Azimuth = {az}°</span><input type="range" min={0} max={360} step={1} value={az} onChange={(e) => setAz(Number(e.target.value))} /></label>
        <label className="field"><span>Elevation = {el}°</span><input type="range" min={5} max={85} step={1} value={el} onChange={(e) => setEl(Number(e.target.value))} /></label>
      </div>
      <svg viewBox="0 0 640 330" role="img" aria-label="Rotatable 3D surface mesh" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
        {faces.map((fc, i) => {
          const t = maxZ === minZ ? 0.5 : (fc.z - minZ) / (maxZ - minZ);
          return <polygon key={i} points={fc.pts} fill="var(--accent)" opacity={0.25 + 0.65 * t} stroke="var(--panel)" strokeWidth={0.6} />;
        })}
      </svg>
      <p className="muted">A projected mesh (no 3D library): rotate to inspect the surface from any side. Colour depth follows height.</p>
    </div>
  );
}

export default function Home() {
  const [mode, setMode] = useState<Mode>("solve");
  const [source, setSource] = useState<"math" | "plain">("math");
  const [latex, setLatex] = useState("x\\exp(x)");
  const [plainExpression, setPlainExpression] = useState("x*exp(x)");
  const [converted, setConverted] = useState<ConvertedLatex | null>(null);
  const [convertError, setConvertError] = useState("");
  const editorRef = useRef<MathEditorHandle>(null);

  const [operation, setOperation] = useState("integrate");
  const [variable, setVariable] = useState("x");
  const [limitPoint, setLimitPoint] = useState("0");
  const [lower, setLower] = useState("0");
  const [upper, setUpper] = useState("1");
  const [odeRhs, setOdeRhs] = useState("2*x*y");
  const [odeDependent, setOdeDependent] = useState("y");
  const [odeX0, setOdeX0] = useState("");
  const [odeY0, setOdeY0] = useState("");
  const [matrixText, setMatrixText] = useState("2,1\n0,3");
  const [matrixOp, setMatrixOp] = useState("eigen");
  const [solution, setSolution] = useState<Solution | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [backendUp, setBackendUp] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");

  const [checkSteps, setCheckSteps] = useState("2*x*cos(x)");
  const [checkResult, setCheckResult] = useState<CheckWorkResult | null>(null);

  const [explorePoints, setExplorePoints] = useState<{ x: number; y: number }[]>([]);
  const [exploreLo, setExploreLo] = useState(-5);
  const [exploreHi, setExploreHi] = useState(5);

  const [examTopic, setExamTopic] = useState("calculus-1");
  const [examDifficulty, setExamDifficulty] = useState("medium");
  const [examCount, setExamCount] = useState(5);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [gradeResult, setGradeResult] = useState<GradeResult | null>(null);

  const [theorems, setTheorems] = useState<Theorem[]>([]);
  const [proveResult, setProveResult] = useState<ProveResult | null>(null);

  const [abcBound, setAbcBound] = useState(200);
  const [abcResult, setAbcResult] = useState<AbcResult | null>(null);
  const [dioExp, setDioExp] = useState(2);
  const [dioBound, setDioBound] = useState(100);
  const [dioResult, setDioResult] = useState<DiophantineResult | null>(null);
  const [pariOp, setPariOp] = useState("factorint");
  const [pariN, setPariN] = useState("360");
  const [pariCoeffs, setPariCoeffs] = useState("1,0,-5,4");
  const [pariA, setPariA] = useState(-1);
  const [pariB, setPariB] = useState(0);
  const [pariResult, setPariResult] = useState<PariResult | null>(null);
  const [gapKind, setGapKind] = useState("symmetric");
  const [gapN, setGapN] = useState(5);
  const [gapResult, setGapResult] = useState<GapResult | null>(null);
  const [sageOp, setSageOp] = useState("factorint");
  const [sageResult, setSageResult] = useState<SageResult | null>(null);

  const [curriculum, setCurriculum] = useState<CurriculumTopic[]>([]);
  const [capabilities, setCapabilities] = useState<CapabilityEngine[]>([]);
  const [mastery, setMastery] = useState<MasteryResponse | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [predictPending, setPredictPending] = useState(false);
  const [predictWrong, setPredictWrong] = useState<string[]>([]);
  const [solvePoints, setSolvePoints] = useState<{ x: number; y: number }[]>([]);
  const [exploreTab, setExploreTab] = useState<"expression" | "riemann" | "modular" | "binomial" | "matrix" | "eigen" | "tangent" | "taylor" | "surface">("expression");
  const [seriesTerms, setSeriesTerms] = useState(6);
  const [daily, setDaily] = useState<DailyChallenge | null>(null);
  const [recent, setRecent] = useState<string[]>(() => loadJSON<string[]>("kakasha-recent", []));
  const [activityDates, setActivityDates] = useState<string[]>(() => loadJSON<string[]>("kakasha-activity", []));
  const [stats, setStats] = useState<Stats>(() =>
    loadJSON<Stats>("kakasha-stats", { solves: 0, exactSolves: 0, checksOk: 0, exams: 0, examAces: 0, plots: 0, proves: 0, research: 0 })
  );

  // No accounts: identity is an opaque id generated once in this browser
  // and stored in localStorage. History/attempts group under it server-side.
  const [uid] = useState<string>(() => {
    const existing = loadJSON<string>("kakasha-uid", "");
    if (existing && existing !== DEFAULT_UID && !/^u\d+$/.test(existing)) return existing;
    const fresh = "browser-" + (typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36));
    saveJSON("kakasha-uid", fresh);
    return fresh;
  });
  const [lang, setLang] = useState<Lang>(() => loadJSON<Lang>("kakasha-lang", "en"));
  const [shareUrl, setShareUrl] = useState("");
  const [shareNotice, setShareNotice] = useState("");
  const [reviewDue, setReviewDue] = useState<ReviewDueItem[]>([]);
  const [graphKind, setGraphKind] = useState("shortest");
  const [graphSource, setGraphSource] = useState(0);
  const [graphTarget, setGraphTarget] = useState(2);
  const [statsDist, setStatsDist] = useState("normal");
  const [statsKind, setStatsKind] = useState("pdf");
  const [statsX, setStatsX] = useState("0");
  const [statsMu, setStatsMu] = useState("0");
  const [statsSigma, setStatsSigma] = useState("1");
  const [statsN, setStatsN] = useState("10");
  const [statsP, setStatsP] = useState("1/3");
  const [statsLam, setStatsLam] = useState("3");
  const [statsRate, setStatsRate] = useState("1");
  const [statsResult, setStatsResult] = useState<DistributionStatsResult | null>(null);
  const [ocrNotice, setOcrNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function t(key: string): string {
    return STRINGS[key]?.[lang] || STRINGS[key]?.en || key;
  }

  function authHeaders(): Record<string, string> {
    return {};
  }

  const refreshProgress = useCallback(async (forUid?: string) => {
    const useUid = forUid ?? uid;
    fetch(`${API_BASE}/api/mastery/${useUid}`).then((r) => r.json()).then((d: MasteryResponse) => setMastery(d)).catch(() => {});
    fetch(`${API_BASE}/api/review-queue/${useUid}`)
      .then((r) => r.json())
      .then((d: { due?: ReviewDueItem[] }) => setReviewDue(d.due || []))
      .catch(() => {});
  }, [uid]);

  async function shareProblem() {
    setError("");
    try {
      const payload: SharePayload = {
        expression: source === "plain" ? plainExpression : (converted?.expression || plainExpression),
        latex: source === "math" ? latex : "",
        operation, variable,
      };
      const data = await postJson<ShareResponse>("/api/share", { payload }, authHeaders());
      const url = `${window.location.origin}${window.location.pathname}#share=${data.code}`;
      setShareUrl(url);
      try { await navigator.clipboard.writeText(url); } catch { /* clipboard unavailable; link shown below */ }
    } catch (e: unknown) {
      setError(errorMessage(e));
    }
  }

  async function runStats() {
    setError(""); setBusy(true); setStatsResult(null);
    try {
      const params: StringNumberRecord = statsDist === "normal" ? { mu: statsMu, sigma: statsSigma }
        : statsDist === "binomial" ? { n: Number(statsN), p: statsP }
        : statsDist === "poisson" ? { lam: statsLam }
        : { rate: statsRate };
      const data = await postJson<DistributionStatsResult>("/api/stats", { distribution: statsDist, kind: statsKind, params, x: statsX }, authHeaders());
      setStatsResult(data);
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function handleOcrFile(file: File) {
    setError(""); setOcrNotice("");
    const isImage = file.type.startsWith("image/");
    if (isImage) {
      // Browser-side OCR: works on every deployment, including serverless
      // where no tesseract binary exists. Falls back to /api/ocr below.
      try {
        setOcrNotice("Reading image in your browser (first run downloads the OCR engine, about 10MB)…");
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker("eng", 1, {
          logger: (m: { status: string; progress: number }) => {
            if (m.status === "recognizing text") setOcrNotice(`Reading image in your browser… ${Math.round((m.progress || 0) * 100)}%`);
          },
        });
        const { data } = await worker.recognize(file);
        await worker.terminate();
        const text = (data.text || "").trim();
        if (!text) throw new Error("Browser OCR found no text in this image. Try a clearer, larger photo.");
        setSource("plain");
        setPlainExpression(text);
        setOcrNotice("Loaded browser OCR draft (tesseract.js). Check and edit it below before solving; OCR often mistakes mathematical notation.");
        return;
      } catch (e: unknown) {
        setOcrNotice("");
        // Fall through to the server endpoint (works in local/Docker installs).
        try {
          const form = new FormData();
          form.append("file", file);
          const res = await fetch(`${API_BASE}/api/ocr`, { method: "POST", body: form });
          const data: OcrResponse = await res.json();
          if (!res.ok) throw new Error(data.detail || `OCR failed (${res.status})`);
          setSource("plain");
          setPlainExpression(data.text);
          setOcrNotice(`Loaded ${data.kind} draft via ${data.engine}. Check and edit it below before solving; OCR often mistakes mathematical notation.`);
          return;
        } catch (e2: unknown) {
          setError(`Browser OCR failed (${errorMessage(e)}). Server OCR also failed: ${errorMessage(e2)}`);
          return;
        }
      }
    }
    // PDFs: server-side text extraction (works on the deployed API).
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch(`${API_BASE}/api/ocr`, { method: "POST", body: form });
      const data: OcrResponse = await res.json();
      if (!res.ok) throw new Error(data.detail || `OCR failed (${res.status})`);
      setSource("plain");
      setPlainExpression(data.text);
      setOcrNotice(`Loaded ${data.kind} draft via ${data.engine}. Check and edit it below before solving; OCR often mistakes mathematical notation.`);
    } catch (e: unknown) {
      setError(errorMessage(e));
    }
  }

  function markActive() {
    const today = new Date().toISOString().slice(0, 10);
    setActivityDates((prev) => {
      if (prev.includes(today)) return prev;
      const next = [...prev, today].sort();
      saveJSON("kakasha-activity", next);
      return next;
    });
  }

  function bumpStats(patch: Partial<Stats>, active = false) {
    setStats((prev) => {
      const next: Stats = { ...prev };
      (Object.keys(patch) as (keyof Stats)[]).forEach((k) => { next[k] = prev[k] + (patch[k] || 0); });
      saveJSON("kakasha-stats", next);
      return next;
    });
    if (active) markActive();
  }

  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem("kakasha-theme") : null;
    const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initial = saved === "dark" || saved === "light" ? saved : prefersDark ? "dark" : "light";
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    saveJSON("kakasha-lang", lang);
  }, [lang]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { window.localStorage.setItem("kakasha-theme", next); } catch { /* private mode */ }
  }

  useEffect(() => {
    fetch(`${API_BASE}/health`).then((r) => { if (r.ok) setBackendUp(true); }).catch(() => setBackendUp(false));
    fetch(`${API_BASE}/api/curriculum`).then((r) => r.json()).then((d: { topics?: CurriculumTopic[] }) => setCurriculum(d.topics || [])).catch(() => {});
    fetch(`${API_BASE}/api/capabilities`).then((r) => r.json()).then((d: { engines?: CapabilityEngine[] }) => setCapabilities(d.engines || [])).catch(() => {});
    refreshProgress();
    fetch(`${API_BASE}/api/prove/catalog`).then((r) => r.json()).then((d: { theorems?: Theorem[] }) => setTheorems(d.theorems || [])).catch(() => {});
    fetch(`${API_BASE}/api/daily-challenge`).then((r) => r.json()).then((d: DailyChallenge) => setDaily(d)).catch(() => {});
    try {
      const shareMatch = window.location.hash.match(/share=([A-Za-z0-9_-]+)/);
      if (shareMatch) {
        fetch(`${API_BASE}/api/share/${shareMatch[1]}`)
          .then((r) => r.json())
          .then((d: { payload?: SharePayload }) => {
            const p: SharePayload = d.payload || {};
            if (p.operation) setOperation(p.operation);
            if (p.variable) setVariable(p.variable);
            if (p.latex) { setSource("math"); setLatex(p.latex); }
            if (p.expression) { setPlainExpression(p.expression); if (!p.latex) setSource("plain"); }
            setShareNotice("Loaded a shared problem. Press Solve when ready.");
          })
          .catch(() => setShareNotice("This share link could not be loaded."));
      } else {
        const m = window.location.hash.match(/expr=([^&]+)/);
        if (m) {
          setPlainExpression(decodeURIComponent(m[1]));
          setSource("plain");
        }
      }
    } catch { /* malformed hash */ }
  }, [refreshProgress]);

  // Step playback for the derivation scrubber (Solve mode).
  useEffect(() => {
    if (!playing || !solution) return;
    if (stepIndex >= solution.steps.length) { setPlaying(false); return; }
    const timer = setTimeout(() => setStepIndex((i) => Math.min(i + 1, solution.steps.length)), 1500);
    return () => clearTimeout(timer);
  }, [playing, stepIndex, solution]);

  // Keyboard shortcuts: 1-7 switch modes, Cmd/Ctrl+Enter runs the mode action,
  // arrows scrub derivation steps. Ignored while typing in any field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable || target?.closest?.("math-field")) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        if (mode === "solve" || mode === "learn") void runSolve();
        else if (mode === "check") void runCheck();
        else if (mode === "explore") void runExplore();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= 7) { setMode(MODES[num - 1].id); return; }
      if (solution && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        e.preventDefault();
        setStepIndex((i) => Math.max(0, Math.min(solution.steps.length, i + (e.key === "ArrowRight" ? 1 : -1))));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Handlers close over current state; re-registering per render is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, solution, stepIndex, operation, source, latex, plainExpression, converted, variable, limitPoint, lower, upper, checkSteps, exploreLo, exploreHi]);

  // Live LaTeX conversion preview: shows exactly what the engine receives.
  useEffect(() => {
    if (source !== "math") return;
    const timer = setTimeout(async () => {
      try {
        const data = await postJson<ConvertedLatex>("/api/convert-latex", { latex });
        setConverted(data);
        setConvertError("");
      } catch (e: unknown) {
        setConverted(null);
        setConvertError(errorMessage(e));
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [latex, source]);

  function currentExpression(): string {
    if (source === "plain") return plainExpression;
    return converted?.expression || "";
  }

  function insertSymbol(item: PaletteItem) {
    editorRef.current?.insert(item.insert);
    editorRef.current?.focus();
  }

  async function doSolve(opts: SolveOpts = {}) {
    setError(""); setBusy(true); setSolution(null); setSolvePoints([]); setPlaying(false); setPredictPending(false); setPredictWrong([]);
    const op: string = opts.operation ?? operation;
    const src: string = opts.source ?? source;
    const lat: string = opts.latex ?? latex;
    const pl: string = opts.plain ?? plainExpression;
    const vr: string = opts.variable ?? variable;
    try {
      const body: SolveBody = {
        user_id: uid, variable: vr, operation: op,
        limit_point: opts.limitPoint ?? limitPoint,
        lower: opts.lower ?? lower, upper: opts.upper ?? upper,
        series_terms: opts.seriesTerms ?? seriesTerms,
      };
      if (op === "graph") {
        body.matrix = opts.matrixRows ? parseMatrix(opts.matrixRows) : parseMatrix(matrixText);
        body.matrix_operation = opts.graphOp ?? graphKind;
        body.graph_source = opts.graphSource ?? graphSource;
        body.graph_target = opts.graphTarget ?? graphTarget;
      } else if (op === "matrix") {
        body.matrix = opts.matrixRows ? parseMatrix(opts.matrixRows) : parseMatrix(matrixText);
        body.matrix_operation = opts.matrixOp ?? matrixOp;
      } else if (op === "ode") {
        body.ode_rhs = opts.odeRhs ?? odeRhs;
        body.ode_dependent = opts.odeDependent ?? odeDependent;
        body.ode_x0 = opts.odeX0 ?? odeX0;
        body.ode_y0 = opts.odeY0 ?? odeY0;
        body.expression = src === "plain" ? pl : currentExpression() || pl;
      } else if (src === "math" && !opts.plainOnly) {
        body.latex = lat;
        body.expression = opts.plain ?? currentExpression();
      } else {
        body.expression = pl;
      }
      const data = await postJson<Solution>("/api/solve", body, authHeaders());
      setSolution(data);
      const total = data.steps ? data.steps.length : 0;
      setStepIndex(mode === "learn" ? Math.min(1, total) : total);
      const verified = data.verification_status === "exact_symbolic_verified" || data.verification_status === "formal_proof_verified";
      bumpStats({ solves: 1, exactSolves: verified ? 1 : 0 }, verified);
      if (pl) {
        setRecent((prev) => {
          const next = [pl, ...prev.filter((r) => r !== pl)].slice(0, 6);
          saveJSON("kakasha-recent", next);
          return next;
        });
        try { window.history.replaceState(null, "", `#expr=${encodeURIComponent(pl)}`); } catch { /* noop */ }
      }
      if (op !== "matrix" && op !== "graph") {
        try {
          const exprForGraph = src === "plain" ? pl : currentExpression() || pl;
          if (exprForGraph) {
            const sampled = await postJson<ExploreResponse>("/api/explore", { expression: exprForGraph, variable: vr, lo: -5, hi: 5, count: 121 });
            setSolvePoints(sampled.points || []);
          }
        } catch { /* graph is optional decoration */ }
      }
      return data;
    } catch (e: unknown) {
      setError(errorMessage(e));
      return null;
    } finally { setBusy(false); }
  }

  function runSolve() { return doSolve(); }

  async function loadExample(ex: Example) {
    setError("");
    if (ex.lower) setLower(ex.lower);
    if (ex.upper) setUpper(ex.upper);
    if (ex.limitPoint) setLimitPoint(ex.limitPoint);
    if (ex.seriesTerms) setSeriesTerms(ex.seriesTerms);
    if (ex.graphOp) setGraphKind(ex.graphOp);
    if (ex.graphSource !== undefined) setGraphSource(ex.graphSource);
    if (ex.graphTarget !== undefined) setGraphTarget(ex.graphTarget);
    if (ex.odeRhs) setOdeRhs(ex.odeRhs);
    if (ex.odeDependent) setOdeDependent(ex.odeDependent);
    if (ex.variable) setVariable(ex.variable); else setVariable("x");
    setOperation(ex.operation);
    setMode("solve");
    if (ex.latex) { setSource("math"); setLatex(ex.latex); }
    else setSource("plain");
    setPlainExpression(ex.plain);
    await doSolve({
      operation: ex.operation, source: ex.latex ? "math" : "plain",
      latex: ex.latex, plain: ex.plain, variable: ex.variable || "x",
      lower: ex.lower, upper: ex.upper, limitPoint: ex.limitPoint,
      odeRhs: ex.odeRhs, odeDependent: ex.odeDependent,
      matrixRows: ex.matrixRows, matrixOp: ex.matrixOp, seriesTerms: ex.seriesTerms,
      graphOp: ex.graphOp, graphSource: ex.graphSource, graphTarget: ex.graphTarget,
    });
  }

  async function generateExam(topic: string, count: number, difficulty: string, seed?: number) {
    const data = await postJson<GenerateResponse>("/api/generate", { topic, difficulty, count, ...(seed !== undefined ? { seed } : {}) });
    setQuestions(data.questions);
    setQuestionIds(data.question_ids);
    setAnswers({});
    setGradeResult(null);
    return data;
  }

  function practiceSimilar() {
    if (!solution) return;
    const map: Record<string, string> = {
      integrate: "calculus-2", integrate_definite: "calculus-2", differentiate: "calculus-1",
      differentiate2: "calculus-1", limit: "calculus-1", matrix: "linear-algebra",
      ode: "calculus-2", series_expand: "calculus-2", summation: "algebra",
      laplace: "calculus-2", inverse_laplace: "calculus-2", fourier: "calculus-2", inverse_fourier: "calculus-2",
      optimize: "calculus-1", graph: "linear-algebra",
    };
    const topic = map[solution.operation] || "algebra";
    setExamTopic(topic);
    setMode("exam");
    setBusy(true);
    generateExam(topic, 5, "medium")
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  }

  function useResultAsProblem() {
    if (!solution || !solution.result_str) return;
    setSource("plain");
    setPlainExpression(solution.result_str);
    setMode("solve");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function runCheck() {
    setError(""); setBusy(true); setCheckResult(null);
    try {
      const data = await postJson<CheckWorkResult>("/api/check-work", {
        operation: "differentiate",
        expression: currentExpression() || plainExpression,
        variable,
        steps: checkSteps.split("\n").map((s) => s.trim()).filter(Boolean),
      });
      setCheckResult(data);
      if (data.ok) bumpStats({ checksOk: 1 }, true);
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runExplore() {
    setError(""); setBusy(true);
    try {
      const data = await postJson<ExploreResponse>("/api/explore", {
        expression: currentExpression() || plainExpression,
        variable, lo: exploreLo, hi: exploreHi, count: 121,
      });
      setExplorePoints(data.points);
      bumpStats({ plots: 1 });
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runGenerate() {
    setError(""); setBusy(true);
    try {
      await generateExam(examTopic, examCount, examDifficulty);
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runGrade() {
    setError(""); setBusy(true);
    try {
      const data = await postJson<GradeResult>("/api/grade", { question_ids: questionIds, answers, user_id: uid }, authHeaders());
      setGradeResult(data);
      bumpStats({ exams: 1, examAces: data.percent === 100 ? 1 : 0 }, data.percent > 0);
      refreshProgress();
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runProve(theoremId: string) {
    setError(""); setBusy(true); setProveResult(null);
    try {
      const res = await postJson<ProveResult>("/api/prove", { theorem_id: theoremId });
      setProveResult(res);
      bumpStats({ proves: 1 }, res.status === "formal_proof_verified");
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runPari() {
    setError(""); setBusy(true); setPariResult(null);
    try {
      const params: Record<string, unknown> = {};
      if (pariOp === "poldisc") params.coeffs = pariCoeffs.split(",").map((v) => Number(v.trim()));
      else if (pariOp === "ellrank") { params.a = pariA; params.b = pariB; }
      else params.n = Number(pariN);
      const res = await postJson<PariResult>("/api/pari", { operation: pariOp, params });
      setPariResult(res);
      bumpStats({ research: 1 }, res.available && res.verification_status === "exact_symbolic_verified");
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runGap() {
    setError(""); setBusy(true); setGapResult(null);
    try {
      const res = await postJson<GapResult>("/api/gap", { operation: "group_info", params: { kind: gapKind, n: gapN } });
      setGapResult(res);
      bumpStats({ research: 1 }, res.available && res.verification_status === "exact_symbolic_verified");
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function runSage() {
    setError(""); setBusy(true); setSageResult(null);
    try {
      const params: StringNumberRecord = sageOp === "ellrank" ? { a: pariA, b: pariB } : { n: Number(pariN) };
      const res = await postJson<SageResult>("/api/sage", { operation: sageOp, params });
      setSageResult(res);
      bumpStats({ research: 1 }, res.available && res.verification_status === "exact_symbolic_verified");
    } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  const visibleSteps = solution ? solution.steps.slice(0, stepIndex) : [];
  const predictChoices = (() => {
    if (!solution || stepIndex >= solution.steps.length) return [] as string[];
    const correct = solution.steps[stepIndex].rule;
    const others = solution.steps.map((s) => s.rule).filter((r) => r !== correct);
    const generic = ["Product rule", "Power rule", "Chain rule", "Substitution back into the equation", "Algebraic simplification"];
    const pool = [...others, ...generic.filter((g) => g !== correct)];
    const picks = [pool[stepIndex % pool.length], pool[(stepIndex + 2) % pool.length]].filter((v, i, a) => a.indexOf(v) === i);
    const all = [correct, ...picks].slice(0, 3);
    const rotate = stepIndex % 3;
    return [...all.slice(rotate), ...all.slice(0, rotate)];
  })();
  const streakDays = (() => {
    if (!activityDates.length) return 0;
    const set = new Set(activityDates);
    let count = 0;
    const cursor = new Date();
    if (!set.has(cursor.toISOString().slice(0, 10))) cursor.setDate(cursor.getDate() - 1);
    while (set.has(cursor.toISOString().slice(0, 10))) {
      count += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return count;
  })();
  const stamps = [
    { label: "First verified solve", earned: stats.exactSolves >= 1 },
    { label: "Ten verified solves", earned: stats.exactSolves >= 10 },
    { label: "Sharp checker", earned: stats.checksOk >= 1 },
    { label: "Exam ace (100%)", earned: stats.examAces >= 1 },
    { label: "Explorer (3 plots)", earned: stats.plots >= 3 },
    { label: "Prover (first Lean check)", earned: stats.proves >= 1 },
    { label: "Researcher (PARI/GAP run)", earned: stats.research >= 1 },
    { label: "Seven active days", earned: streakDays >= 7 },
  ];
  const supportedTopics = curriculum.filter((t) => t.support === "supported");
  const courseMasteryPct = supportedTopics.length && mastery
    ? Math.round(100 * supportedTopics.filter((t) => {
        const m = mastery.topics?.[t.id];
        return m && masteryLevel(m.score, m.attempts) !== "Attempted" && masteryLevel(m.score, m.attempts) !== "Not started" && m.score >= 1;
      }).length / supportedTopics.length)
    : 0;
  const masteryRecommendations = mastery?.recommendations ?? [];
  const showEditor = !(mode === "solve" || mode === "learn") || (operation !== "matrix" && operation !== "graph");
  const needsBounds = operation === "integrate_definite" || operation === "summation";

  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <div className="wordmark">Kakasha<span className="dot">.</span></div>
          <div className="tagline">Mathematical intelligence workspace. Every result carries its verification evidence.</div>
        </div>
        <nav aria-label="Workspace modes">
          <div className="nav-label">Workspace</div>
          <div className="modes-nav">
            {MODES.map((m, i) => (
              <button key={m.id} className="nav-item" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
                <span className="nav-num">{String(i + 1).padStart(2, "0")}</span>
                {t(`mode.${m.id}`)}
              </button>
            ))}
          </div>
        </nav>
        <div>
          <div className="nav-label">Language / Langue / اللغة</div>
          <div className="chips" style={{ marginBottom: 0 }}>
            {LANGS.map((l) => (
              <button key={l} className="chip" aria-pressed={lang === l} onClick={() => setLang(l)}>

                {l === "en" ? "English" : l === "fr" ? "Français" : "العربية"}
              </button>
            ))}
          </div>
        </div>
        <div className="sidebar-foot">
          Answers come from SymPy, exact rational arithmetic, PARI/GP, GAP, or Lean when those engines are
          installed. Nothing is marked verified without an independent check.
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1>{t(`mode.${mode}`)}</h1>
          <div className="mode-desc">{t(`desc.${mode}`)}</div>
          <span className={backendUp ? "status-dot up" : "status-dot"}>
            {backendUp ? "backend connected" : `backend offline (${API_BASE})`}
          </span>
          <button className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </button>
        </header>

        <div className="content-grid">
          <div>
            {error && <p className="error panel" role="alert" style={{ padding: "0.8rem 1.1rem" }}>{error}</p>}
            {shareNotice && <p className="panel evidence" style={{ padding: "0.7rem 1rem" }}>{shareNotice}</p>}

            {(mode === "solve" || mode === "learn" || mode === "check" || mode === "explore") && (
              <section className="panel">
                <h2>{t(`mode.${mode}`)}</h2>
                <p className="lede">
                  Type the mathematics in the editor, or tap symbols from the palette to insert fractions, roots,
                  integrals, Greek letters and more. Switch to plain text any time to type expressions like
                  <code> x*exp(x)</code> directly.
                </p>

                {(mode === "solve" || mode === "learn") && (
                  <div style={{ marginBottom: "1.1rem" }}>
                    <div className="nav-label">{t("tryExample")}</div>
                    <div className="example-grid">
                      {EXAMPLES.map((ex) => (
                        <button key={ex.title} className="example-card" onClick={() => loadExample(ex)} disabled={busy}>
                          <span className="example-title">{ex.title}</span>
                          <span className="example-math">{ex.latex ? <Tex latex={ex.latex} /> : <code>{ex.plain || ex.matrixRows?.replace(/\n/g, "; ")}</code>}</span>
                          <span className="muted">{ex.desc}</span>
                        </button>
                      ))}
                    </div>
                    {recent.length > 0 && (
                      <div style={{ marginTop: "0.7rem" }}>
                        <span className="muted">Recent: </span>
                        {recent.map((r) => (
                          <button key={r} className="chip mono" onClick={() => { setSource("plain"); setPlainExpression(r); }}>{r.length > 34 ? r.slice(0, 34) + "…" : r}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="chips" role="group" aria-label="Input source">
                  <button className="chip" aria-pressed={source === "math"} onClick={() => setSource("math")}>Math editor</button>
                  <button className="chip" aria-pressed={source === "plain"} onClick={() => setSource("plain")}>Plain text</button>
                </div>

                {showEditor && (
                  <>
                    <label className="field">
                      <span>Problem (math editor: type, paste LaTeX, or use the palette)</span>
                    </label>
                    <div className="editor-shell">
                      <MathEditor ref={editorRef} initialValue={latex} value={latex} onChange={setLatex} ariaLabel="Mathematical expression editor" />
                    </div>
                    <div className="editor-tools">
                      <button className="secondary" onClick={() => editorRef.current?.toggleVirtualKeyboard()}>
                        On-screen symbol keyboard
                      </button>
                      <button className="secondary" onClick={() => fileRef.current?.click()}>
                        {t("photoBtn")}
                      </button>
                      <input
                        ref={fileRef} type="file" accept="image/*,.pdf" hidden
                        aria-label="Upload a photo or PDF of a problem"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleOcrFile(f);
                          e.target.value = "";
                        }}
                      />
                      <span className="muted">Palette inserts at the cursor in this editor.</span>
                    </div>
                    {ocrNotice && <p className="evidence" role="status">{ocrNotice}</p>}

                    <div className="palette" aria-label="Symbol palette">
                      {PALETTE.map((group) => (
                        <div className="palette-group" key={group.group}>
                          <div className="palette-label">{group.group}</div>
                          <div className="palette-buttons">
                            {group.items.map((item) => (
                              <button
                                key={item.label}
                                className="symbol-btn"
                                title={`Insert ${item.label}: ${item.insert}`}
                                aria-label={`Insert ${item.label}`}
                                onClick={() => insertSymbol(item)}
                              >
                                <Tex latex={item.display} />
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    {source === "math" && convertError && (
                      <div className="engine-preview error">Conversion: {convertError}</div>
                    )}
                    {source === "math" && converted && !convertError && (
                      <div className="engine-preview">
                        Engine receives: {converted.expression}
                        {converted.kind === "integral" && converted.lower && converted.upper
                          ? ` · definite integral from ${converted.lower} to ${converted.upper}`
                          : converted.kind === "integral"
                            ? " · indefinite integral"
                            : converted.kind === "summation"
                              ? ` · sum over ${converted.index_variable} from ${converted.lower} to ${converted.upper}`
                              : converted.kind === "derivative"
                                ? ` · derivative operator (order ${converted.extra?.order ?? 1})`
                                : converted.kind === "limit"
                                  ? ` · limit as ${converted.variable} approaches ${converted.lower}`
                                  : ""}
                      </div>
                    )}
                  </>
                )}

                {source === "plain" && (
                  <label className="field">
                    <span>Plain text expression</span>
                    <input type="text" value={plainExpression} onChange={(e) => setPlainExpression(e.target.value)} placeholder="x*exp(x), x^2*sin(x), sin(x)/x, 2θ, x²" />
                  </label>
                )}
                {source === "math" && (
                  <label className="field">
                    <span>Plain text mirror (editable; used when you switch the toggle above)</span>
                    <input type="text" value={plainExpression} onChange={(e) => setPlainExpression(e.target.value)} />
                  </label>
                )}

                <div className="row">
                  <label className="field">
                    <span>Operation</span>
                    <select value={operation} onChange={(e) => setOperation(e.target.value)} disabled={mode === "check" || mode === "explore"}>
                      <optgroup label="Calculus">
                        <option value="integrate">Integrate (indefinite)</option>
                        <option value="integrate_definite">Definite integral</option>
                        <option value="differentiate">Differentiate</option>
                        <option value="differentiate2">Second derivative</option>
                        <option value="limit">Limit</option>
                        <option value="series_expand">Taylor series expansion</option>
                        <option value="summation">Summation</option>
                      </optgroup>
                      <optgroup label="Algebra and equations">
                        <option value="simplify">Simplify</option>
                        <option value="expand">Expand</option>
                        <option value="factor">Factor</option>
                        <option value="solve">Solve equation</option>
                        <option value="ode">Differential equation dy/dx = ...</option>
                        <option value="optimize">Optimization (critical points)</option>
                      </optgroup>
                      <optgroup label="Transforms">
                        <option value="laplace">Laplace transform</option>
                        <option value="inverse_laplace">Inverse Laplace transform</option>
                        <option value="fourier">Fourier transform</option>
                        <option value="inverse_fourier">Inverse Fourier transform</option>
                      </optgroup>
                      <optgroup label="Linear algebra and graphs">
                        <option value="matrix">Matrix</option>
                        <option value="graph">Graph (shortest path / spanning tree)</option>
                      </optgroup>
                    </select>
                  </label>
                  <label className="field">
                    <span>Variable</span>
                    <input type="text" value={variable} onChange={(e) => setVariable(e.target.value)} />
                  </label>
                  {operation === "limit" && (
                    <label className="field">
                      <span>Limit point</span>
                      <input type="text" value={limitPoint} onChange={(e) => setLimitPoint(e.target.value)} />
                    </label>
                  )}
                </div>

                {needsBounds && (
                  <div className="row">
                    <label className="field"><span>Lower bound</span><input type="text" value={lower} onChange={(e) => setLower(e.target.value)} /></label>
                    <label className="field"><span>Upper bound</span><input type="text" value={upper} onChange={(e) => setUpper(e.target.value)} /></label>
                  </div>
                )}

                {operation === "series_expand" && (
                  <div className="row">
                    <label className="field"><span>Expansion centre</span><input type="text" value={limitPoint} onChange={(e) => setLimitPoint(e.target.value)} /></label>
                    <label className="field"><span>Terms (1 to 12)</span><input type="number" min={1} max={12} value={seriesTerms} onChange={(e) => setSeriesTerms(Number(e.target.value))} /></label>
                  </div>
                )}

                {operation === "ode" && (
                  <>
                    <label className="field">
                      <span>Right-hand side f(x, y) for dy/dx = f(x, y)</span>
                      <input type="text" value={odeRhs} onChange={(e) => setOdeRhs(e.target.value)} placeholder="2*x*y" />
                    </label>
                    <div className="row">
                      <label className="field"><span>Dependent variable</span><input type="text" value={odeDependent} onChange={(e) => setOdeDependent(e.target.value)} /></label>
                      <label className="field"><span>Initial x0 (optional)</span><input type="text" value={odeX0} onChange={(e) => setOdeX0(e.target.value)} placeholder="0" /></label>
                      <label className="field"><span>Initial y(x0) (optional)</span><input type="text" value={odeY0} onChange={(e) => setOdeY0(e.target.value)} placeholder="5" /></label>
                    </div>
                  </>
                )}

                {operation === "graph" && (mode === "solve" || mode === "learn") && (
                  <>
                    <label className="field">
                      <span>Adjacency matrix (one row per line, comma separated; 0 means no edge)</span>
                      <textarea value={matrixText} onChange={(e) => setMatrixText(e.target.value)} />
                    </label>
                    <div className="row">
                      <label className="field">
                        <span>Graph task</span>
                        <select value={graphKind} onChange={(e) => setGraphKind(e.target.value)}>
                          <option value="shortest">Shortest path</option>
                          <option value="mst">Minimum spanning tree</option>
                        </select>
                      </label>
                      {graphKind === "shortest" && (
                        <>
                          <label className="field"><span>Source node</span><input type="number" value={graphSource} onChange={(e) => setGraphSource(Number(e.target.value))} /></label>
                          <label className="field"><span>Target node</span><input type="number" value={graphTarget} onChange={(e) => setGraphTarget(Number(e.target.value))} /></label>
                        </>
                      )}
                    </div>
                  </>
                )}

                {operation === "matrix" && (mode === "solve" || mode === "learn") && (
                  <>
                    <label className="field">
                      <span>Matrix (one row per line, comma separated exact entries)</span>
                      <textarea value={matrixText} onChange={(e) => setMatrixText(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>Matrix operation</span>
                      <select value={matrixOp} onChange={(e) => setMatrixOp(e.target.value)}>
                        <option value="eigen">Eigenvalues and eigenvectors</option>
                        <option value="inverse">Inverse</option>
                        <option value="determinant">Determinant</option>
                        <option value="rank">Rank</option>
                      </select>
                    </label>
                  </>
                )}

                {mode === "check" && (
                  <label className="field">
                    <span>Your differentiation steps (one expression per line)</span>
                    <textarea value={checkSteps} onChange={(e) => setCheckSteps(e.target.value)} />
                  </label>
                )}
                {mode === "explore" && (
                  <div className="row">
                    <label className="field"><span>Interval low</span><input type="number" value={exploreLo} onChange={(e) => setExploreLo(Number(e.target.value))} /></label>
                    <label className="field"><span>Interval high</span><input type="number" value={exploreHi} onChange={(e) => setExploreHi(Number(e.target.value))} /></label>
                  </div>
                )}

                <div className="row" style={{ alignItems: "center" }}>
                  {mode === "solve" || mode === "learn" ? (
                    <button className="primary" onClick={runSolve} disabled={busy}>{busy ? "Computing…" : t("solveBtn")}</button>
                  ) : mode === "check" ? (
                    <button className="primary" onClick={runCheck} disabled={busy}>{busy ? "Checking…" : t("checkBtn")}</button>
                  ) : (
                    <button className="primary" onClick={runExplore} disabled={busy}>{busy ? "Sampling…" : t("plotBtn")}</button>
                  )}
                  {mode === "learn" && solution && stepIndex < solution.steps.length && (
                    <button className="secondary" onClick={() => { setPredictPending(true); setPredictWrong([]); }}>Predict the next rule</button>
                  )}
                </div>
                {mode === "explore" && <div style={{ marginTop: "1rem" }}><Plot points={explorePoints} /></div>}
              </section>
            )}

            {mode === "explore" && (
              <section className="panel" aria-label="Interactive playgrounds">
                <h2>{t("playgrounds")}</h2>
                <p className="lede">Four hands-on widgets. Drag the sliders and watch the mathematics change.</p>
                <div className="chips" role="group" aria-label="Playground choice">
                  {([
                    ["expression", "Your expression"],
                    ["riemann", "Riemann sums"],
                    ["modular", "Modular circle"],
                    ["binomial", "Binomial shape"],
                    ["matrix", "Matrix transformation"],
                    ["eigen", "Eigenvector hunt"],
                    ["tangent", "Tangent tracer"],
                    ["taylor", "Taylor convergence"],
                    ["surface", "3D surface"],
                  ] as const).map(([id, label]) => (
                    <button key={id} className="chip" aria-pressed={exploreTab === id} onClick={() => setExploreTab(id)}>{label}</button>
                  ))}
                </div>
                {exploreTab === "riemann" && <RiemannWidget />}
                {exploreTab === "modular" && <ModularWidget />}
                {exploreTab === "binomial" && <BinomialWidget />}
                {exploreTab === "matrix" && <MatrixWidget />}
                {exploreTab === "eigen" && <EigenHuntWidget />}
                {exploreTab === "tangent" && <TangentWidget />}
                {exploreTab === "taylor" && <TaylorWidget />}
                {exploreTab === "surface" && <SurfaceWidget />}
                {exploreTab === "expression" && <p className="muted">The graph above traces your expression. Hover it or focus it and use the arrow keys; the gold dashed line is the tangent at the traced point.</p>}
              </section>
            )}

            {solution && (mode === "solve" || mode === "learn") && (
              <section className="panel" aria-label="Solution">
                <h3>{t("result")}</h3>
                <div className="result-block"><Tex latex={solution.result_latex} block /></div>
                <p>
                  <span className={badgeClass(solution.verification_status)}>{badgeLabel(solution.verification_status)}</span>
                  <span className="muted">{solution.classification} · engine: SymPy</span>
                </p>
                <p className="evidence">Evidence: {solution.verification_evidence}</p>
                {solution.assumptions.map((a) => <p key={a} className="evidence">Assumption: {a}</p>)}
                <div className="row" style={{ marginBottom: "0.4rem" }}>
                  {solution.result_str && solution.operation !== "matrix" && (
                    <button className="secondary" onClick={useResultAsProblem}>{t("useResultBtn")}</button>
                  )}
                  <button className="secondary" onClick={practiceSimilar} disabled={busy}>{t("practiceBtn")}</button>
                  <button className="secondary" onClick={() => void shareProblem()} disabled={busy}>{t("shareBtn")}</button>
                </div>
                {shareUrl && (
                  <p className="evidence">
                    Share link (copied when your browser allows it): <a href={shareUrl}>{shareUrl}</a>
                  </p>
                )}
                {solvePoints.length > 1 && solution.operation !== "matrix" && (
                  <>
                    <h3>{t("graph")}</h3>
                    <Plot points={solvePoints} />
                  </>
                )}
                <h3>{t("derivation")}</h3>
                {solution.steps.length > 0 && (
                  <div className="scrubber" aria-label="Derivation step controls">
                    <button className="secondary" disabled={stepIndex <= 0} onClick={() => { setStepIndex(Math.max(0, stepIndex - 1)); setPredictPending(false); }}>← Prev</button>
                    {mode === "solve" && (
                      <button className="secondary" disabled={stepIndex >= solution.steps.length && !playing} onClick={() => { if (stepIndex >= solution.steps.length) setStepIndex(0); setPlaying(!playing); }}>
                        {playing ? "Pause" : stepIndex >= solution.steps.length ? "Replay" : "Play"}
                      </button>
                    )}
                    <input
                      type="range" min={0} max={solution.steps.length} step={1} value={stepIndex}
                      disabled={mode === "learn"}
                      aria-label="Number of derivation steps shown"
                      onChange={(e) => { setStepIndex(Number(e.target.value)); setPlaying(false); }}
                    />
                    <span className="muted">Step {stepIndex} of {solution.steps.length}</span>
                    <button
                      className="secondary" disabled={stepIndex >= solution.steps.length}
                      onClick={() => {
                        if (mode === "learn") { setPredictPending(true); setPredictWrong([]); }
                        else setStepIndex(Math.min(solution.steps.length, stepIndex + 1));
                      }}
                    >
                      {mode === "learn" ? "Predict next →" : "Next →"}
                    </button>
                  </div>
                )}
                {predictPending && mode === "learn" && stepIndex < solution.steps.length && (
                  <div className="predict-card" role="group" aria-label="Predict the next rule">
                    <strong>Predict first:</strong> which rule produces the next step?
                    <div className="chips" style={{ marginTop: "0.5rem", marginBottom: 0 }}>
                      {predictChoices.map((choice) => (
                        <button
                          key={choice}
                          className="chip"
                          disabled={predictWrong.includes(choice)}
                          aria-pressed={predictWrong.includes(choice)}
                          onClick={() => {
                            if (choice === solution.steps[stepIndex].rule) {
                              setStepIndex(Math.min(solution.steps.length, stepIndex + 1));
                              setPredictPending(false);
                              setPredictWrong([]);
                            } else {
                              setPredictWrong((w) => [...w, choice]);
                            }
                          }}
                        >
                          {choice.replace(/[$]/g, "")}
                        </button>
                      ))}
                    </div>
                    {predictWrong.length > 0 && <p className="muted" style={{ marginBottom: 0 }}>Not that one. Look at the shape of the current expression, then try again.</p>}
                  </div>
                )}
                <div className="timeline">
                  {visibleSteps.map((s, i) => (
                    <div className="timeline-step" key={i}>
                      <div className="step-title">{s.title}</div>
                      <div className="step-rule">{s.rule}</div>
                      <div className="step-expr"><Tex latex={s.expression_latex} /></div>
                      {s.detail && <div className="step-detail">{s.detail}</div>}
                      <span className={badgeClass(s.verification_status)}>{badgeLabel(s.verification_status)}</span>
                      <span className="muted">engine: {s.engine}</span>
                    </div>
                  ))}
                </div>
                {mode === "learn" && stepIndex < solution.steps.length && (
                  <p className="muted">Further steps stay hidden. Predict the rule to reveal each one.</p>
                )}
              </section>
            )}

            {mode === "check" && checkResult && (
              <section className="panel">
                <h3>{checkResult.ok ? "Correct" : "First problem found"}</h3>
                <p>{checkResult.message}</p>
                {checkResult.correct_result && <p>Correct result: <code>{checkResult.correct_result}</code></p>}
                {checkResult.your_final && <p>Your final step: <code>{checkResult.your_final}</code></p>}
              </section>
            )}

            {mode === "exam" && (
              <section className="panel">
                <h2>Exam generator</h2>
                <p className="lede">Every answer key is computed by the engine before the question is shown. Grading returns the key and its verification evidence, and updates your mastery record.</p>
                <div className="row">
                  <label className="field">
                    <span>Topic</span>
                    <select value={examTopic} onChange={(e) => setExamTopic(e.target.value)}>
                      <option value="calculus-1">Calculus I: derivatives</option>
                      <option value="calculus-2">Calculus II: integrals</option>
                      <option value="linear-algebra">Linear algebra: eigenvalues</option>
                      <option value="probability">Probability: binomial</option>
                      <option value="algebra">Algebra: linear equations</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Difficulty</span>
                    <select value={examDifficulty} onChange={(e) => setExamDifficulty(e.target.value)}>
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Questions</span>
                    <input type="number" min={1} max={25} value={examCount} onChange={(e) => setExamCount(Number(e.target.value))} />
                  </label>
                </div>
                <button className="primary" onClick={runGenerate} disabled={busy}>Generate exam</button>

                {questions.map((q, qi) => (
                  <div className="question-card" key={q.id}>
                    <h3>Question {qi + 1}</h3>
                    <p>{q.prompt_text}</p>
                    <p><Tex latex={q.prompt_latex} /></p>
                    {q.choices.map((c) => (
                      <label key={c.id} className="choice">
                        <input type="radio" name={q.id} checked={answers[q.id] === c.id}
                          onChange={() => setAnswers({ ...answers, [q.id]: c.id })} />{" "}
                        {c.id}. <Tex latex={c.latex} />
                      </label>
                    ))}
                  </div>
                ))}
                {questions.length > 0 && (
                  <button className="primary" onClick={runGrade} disabled={busy} style={{ marginTop: "1.1rem" }}>Submit and grade</button>
                )}
                {gradeResult && (
                  <div style={{ marginTop: "1.25rem" }}>
                    <h3>Score: {gradeResult.score} / {gradeResult.total} ({gradeResult.percent}%)</h3>
                    {gradeResult.results.map((r) => (
                      <p key={r.question_id}>
                        {r.correct ? "Correct." : "Incorrect."} Correct answer: <code>{r.correct_answer}</code>
                        <span className="evidence"> - {r.evidence}</span>
                      </p>
                    ))}
                    {gradeResult.recommendations?.length > 0 && (
                      <>
                        <h3>Suggested review</h3>
                        {gradeResult.recommendations.map((r) => <p key={r.id}>{r.title}: {r.reason}</p>)}
                      </>
                    )}
                  </div>
                )}
              </section>
            )}

            {mode === "prove" && (
              <section className="panel">
                <h2>Formal proofs (Lean 4)</h2>
                <p className="lede">
                  Core theorems compile with the plain Lean binary. Mathlib theorems need
                  KAKASHA_LEAN_PROJECT set on the server. Verified means the kernel accepted the file with no errors and no sorry.
                </p>
                {theorems.map((t) => (
                  <div key={t.id} style={{ marginBottom: "1.4rem" }}>
                    <h3>{t.id} <span className="badge numeric">{t.requires_mathlib ? "needs Mathlib project" : "Lean core"}</span></h3>
                    <p>{t.statement}</p>
                    <pre className="code">{t.lean_code}</pre>
                    <button className="secondary" onClick={() => runProve(t.id)} disabled={busy}>Ask Lean to check</button>
                  </div>
                ))}
                {proveResult && (
                  <div>
                    <h3>Result for {proveResult.theorem_id}</h3>
                    <p><span className={badgeClass(proveResult.status)}>{badgeLabel(proveResult.status)}</span></p>
                    <p className="evidence">{proveResult.detail}</p>
                    {proveResult.compiler_output && <pre className="code">{proveResult.compiler_output}</pre>}
                  </div>
                )}
              </section>
            )}

            {mode === "research" && (
              <>
                <section className="panel">
                  <h2>Research laboratory</h2>
                  <p className="lede">Computational searches are labelled as observations. A finite search is never presented as a proof.</p>
                  <h3>abc triples</h3>
                  <label className="field"><span>Bound for c</span><input type="number" value={abcBound} onChange={(e) => setAbcBound(Number(e.target.value))} /></label>
                  <button className="secondary" disabled={busy} onClick={async () => { setBusy(true); try { setAbcResult(await postJson<AbcResult>("/api/research/abc", { bound: abcBound })); bumpStats({ research: 1 }); } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); } }}>Search abc triples</button>
                  {abcResult && (
                    <div>
                      <p><strong>{abcResult.status_label}</strong></p>
                      <p className="evidence">{abcResult.note}</p>
                      <p>Triples with quality above 1: {abcResult.triples_with_quality_above_1}</p>
                      <table className="results">
                        <thead><tr><th>a</th><th>b</th><th>c</th><th>radical</th><th>quality</th></tr></thead>
                        <tbody>
                          {abcResult.top.map((r) => (
                            <tr key={`${r.a}-${r.b}-${r.c}`}><td>{r.a}</td><td>{r.b}</td><td>{r.c}</td><td>{r.radical}</td><td>{r.quality}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <h3 style={{ marginTop: "1.5rem" }}>Diophantine search</h3>
                  <div className="row">
                    <label className="field"><span>Exponent</span><input type="number" value={dioExp} onChange={(e) => setDioExp(Number(e.target.value))} /></label>
                    <label className="field"><span>Bound</span><input type="number" value={dioBound} onChange={(e) => setDioBound(Number(e.target.value))} /></label>
                  </div>
                  <button className="secondary" disabled={busy} onClick={async () => { setBusy(true); try { setDioResult(await postJson<DiophantineResult>("/api/research/diophantine", { exponent: dioExp, bound: dioBound })); bumpStats({ research: 1 }); } catch (e: unknown) { setError(errorMessage(e)); } finally { setBusy(false); } }}>Search x^p + y^p = z^p</button>
                  {dioResult && (
                    <div>
                      <p><strong>{dioResult.status_label}</strong></p>
                      <p>Equation: {dioResult.equation} · bound: {dioResult.bound} · solutions found: {dioResult.count}</p>
                      {dioResult.solutions_found.slice(0, 20).map((s) => (
                        <p key={`${s.x}-${s.y}-${s.z}`}>({s.x}, {s.y}, {s.z})</p>
                      ))}
                    </div>
                  )}
                </section>

                <section className="panel">
                  <h2>Statistics distributions</h2>
                  <p className="lede">Exact symbolic pdf/cdf/mean/variance for normal, binomial, Poisson, and exponential distributions, cross-checked with independent float arithmetic.</p>
                  <div className="row">
                    <label className="field">
                      <span>Distribution</span>
                      <select value={statsDist} onChange={(e) => setStatsDist(e.target.value)}>
                        <option value="normal">Normal</option>
                        <option value="binomial">Binomial</option>
                        <option value="poisson">Poisson</option>
                        <option value="exponential">Exponential</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Quantity</span>
                      <select value={statsKind} onChange={(e) => setStatsKind(e.target.value)}>
                        <option value="pdf">pdf</option>
                        <option value="cdf">cdf</option>
                        <option value="mean">mean</option>
                        <option value="variance">variance</option>
                      </select>
                    </label>
                    {(statsKind === "pdf" || statsKind === "cdf") && (
                      <label className="field"><span>x (exact, e.g. 1/2)</span><input type="text" value={statsX} onChange={(e) => setStatsX(e.target.value)} /></label>
                    )}
                  </div>
                  {statsDist === "normal" && (
                    <div className="row">
                      <label className="field"><span>mu</span><input type="text" value={statsMu} onChange={(e) => setStatsMu(e.target.value)} /></label>
                      <label className="field"><span>sigma</span><input type="text" value={statsSigma} onChange={(e) => setStatsSigma(e.target.value)} /></label>
                    </div>
                  )}
                  {statsDist === "binomial" && (
                    <div className="row">
                      <label className="field"><span>n</span><input type="text" value={statsN} onChange={(e) => setStatsN(e.target.value)} /></label>
                      <label className="field"><span>p (exact, e.g. 1/3)</span><input type="text" value={statsP} onChange={(e) => setStatsP(e.target.value)} /></label>
                    </div>
                  )}
                  {statsDist === "poisson" && (
                    <label className="field"><span>lambda</span><input type="text" value={statsLam} onChange={(e) => setStatsLam(e.target.value)} /></label>
                  )}
                  {statsDist === "exponential" && (
                    <label className="field"><span>rate</span><input type="text" value={statsRate} onChange={(e) => setStatsRate(e.target.value)} /></label>
                  )}
                  <button className="secondary" onClick={() => void runStats()} disabled={busy}>Compute</button>
                  {statsResult && (
                    <div style={{ marginTop: "1rem" }}>
                      <p><Tex latex={statsResult.result_latex} block /></p>
                      <p><span className={badgeClass(statsResult.verification_status)}>{badgeLabel(statsResult.verification_status)}</span>
                        {statsResult.numeric !== null && statsResult.numeric !== undefined && <span className="muted"> numeric approximation: {statsResult.numeric}</span>}</p>
                      <p className="evidence">{statsResult.evidence}</p>
                    </div>
                  )}
                </section>

                <section className="panel">
                  <h2>PARI/GP number theory</h2>
                  <p className="lede">Runs the installed gp binary. Factorizations, primality and discriminants are cross-checked in Python; elliptic curve rank is reported as single-engine output.</p>
                  <div className="row">
                    <label className="field">
                      <span>Operation</span>
                      <select value={pariOp} onChange={(e) => setPariOp(e.target.value)}>
                        <option value="factorint">Factor integer</option>
                        <option value="isprime">Is prime</option>
                        <option value="poldisc">Polynomial discriminant</option>
                        <option value="ellrank">Elliptic curve rank y^2 = x^3 + ax + b</option>
                      </select>
                    </label>
                    {(pariOp === "factorint" || pariOp === "isprime") && (
                      <label className="field"><span>n</span><input type="text" value={pariN} onChange={(e) => setPariN(e.target.value)} /></label>
                    )}
                    {pariOp === "poldisc" && (
                      <label className="field"><span>Coefficients, highest first, comma separated</span><input type="text" value={pariCoeffs} onChange={(e) => setPariCoeffs(e.target.value)} /></label>
                    )}
                    {pariOp === "ellrank" && (
                      <>
                        <label className="field"><span>a</span><input type="number" value={pariA} onChange={(e) => setPariA(Number(e.target.value))} /></label>
                        <label className="field"><span>b</span><input type="number" value={pariB} onChange={(e) => setPariB(Number(e.target.value))} /></label>
                      </>
                    )}
                  </div>
                  <button className="secondary" onClick={runPari} disabled={busy}>Run in PARI/GP</button>
                  {pariResult && (
                    <div style={{ marginTop: "1rem" }}>
                      {pariResult.available ? (
                        <>
                          <p><span className={badgeClass(pariResult.verification_status)}>{badgeLabel(pariResult.verification_status)}</span></p>
                          {pariResult.result !== undefined && <p>Result: <code>{String(pariResult.result)}</code></p>}
                          {pariResult.factors && <p>{pariResult.factors.map((f) => `${f.prime}^${f.exponent}`).join(" · ")}</p>}
                          {pariResult.rank !== undefined && pariResult.rank !== null && <p>Rank: <code>{pariResult.rank}</code> ({pariResult.curve})</p>}
                          <p className="evidence">{pariResult.evidence}</p>
                        </>
                      ) : (
                        <p className="error">{pariResult.detail}</p>
                      )}
                    </div>
                  )}
                </section>

                <section className="panel">
                  <h2>GAP group theory</h2>
                  <p className="lede">Runs the installed gap binary for standard finite group families. Orders are cross-checked against closed forms.</p>
                  <div className="row">
                    <label className="field">
                      <span>Family</span>
                      <select value={gapKind} onChange={(e) => setGapKind(e.target.value)}>
                        <option value="symmetric">Symmetric S(n)</option>
                        <option value="alternating">Alternating A(n)</option>
                        <option value="cyclic">Cyclic C(n)</option>
                        <option value="dihedral">Dihedral D(n)</option>
                      </select>
                    </label>
                    <label className="field"><span>n</span><input type="number" value={gapN} onChange={(e) => setGapN(Number(e.target.value))} /></label>
                  </div>
                  <button className="secondary" onClick={runGap} disabled={busy}>Run in GAP</button>
                  {gapResult && (
                    <div style={{ marginTop: "1rem" }}>
                      {gapResult.available ? (
                        <>
                          <p><span className={badgeClass(gapResult.verification_status)}>{badgeLabel(gapResult.verification_status)}</span></p>
                          <p>{gapResult.group}: order <code>{gapResult.order}</code>, structure <code>{gapResult.structure}</code></p>
                          <p className="evidence">{gapResult.evidence}</p>
                        </>
                      ) : (
                        <p className="error">{gapResult.detail}</p>
                      )}
                    </div>
                  )}
                </section>

                <section className="panel">
                  <h2>SageMath</h2>
                  <p className="lede">Runs the installed sage binary when present. Factorizations are product-verified in Python; elliptic curve rank is single-engine output.</p>
                  <div className="row">
                    <label className="field">
                      <span>Operation</span>
                      <select value={sageOp} onChange={(e) => setSageOp(e.target.value)}>
                        <option value="factorint">Factor integer</option>
                        <option value="ellrank">Elliptic curve rank y^2 = x^3 + ax + b</option>
                      </select>
                    </label>
                    {sageOp === "factorint" && (
                      <label className="field"><span>n</span><input type="text" value={pariN} onChange={(e) => setPariN(e.target.value)} /></label>
                    )}
                    {sageOp === "ellrank" && (
                      <>
                        <label className="field"><span>a</span><input type="number" value={pariA} onChange={(e) => setPariA(Number(e.target.value))} /></label>
                        <label className="field"><span>b</span><input type="number" value={pariB} onChange={(e) => setPariB(Number(e.target.value))} /></label>
                      </>
                    )}
                  </div>
                  <button className="secondary" onClick={() => void runSage()} disabled={busy}>Run in SageMath</button>
                  {sageResult && (
                    <div style={{ marginTop: "1rem" }}>
                      {sageResult.available ? (
                        <>
                          <p><span className={badgeClass(sageResult.verification_status)}>{badgeLabel(sageResult.verification_status)}</span></p>
                          {sageResult.factors && <p>{sageResult.factors.map((f) => `${f.prime}^${f.exponent}`).join(" · ")}</p>}
                          {sageResult.rank !== undefined && sageResult.rank !== null && <p>Rank: <code>{sageResult.rank}</code> ({sageResult.curve})</p>}
                          <p className="evidence">{sageResult.evidence}</p>
                        </>
                      ) : (
                        <p className="error">{sageResult.detail}</p>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>

          <aside className="rail">
            <section className="panel" aria-label="Engines">
              <h3>{t("engines")}</h3>
              {capabilities.length === 0 && <p className="muted">Backend not reachable at {API_BASE}.</p>}
              {capabilities.map((e) => (
                <div className="engine-row" key={e.name}>
                  <span className={e.available ? "badge exact" : "badge unavailable"}>{e.available ? "available" : "not installed"}</span>
                  <span><strong>{e.name}</strong> <span className="muted">- {e.role}</span></span>
                </div>
              ))}
            </section>

            <section className="panel" aria-label="Curriculum">
              <h3>{t("curriculum")}</h3>
              <div className="rail-scroll">
                {curriculum.map((t) => (
                  <div className="curriculum-topic" key={t.id}>
                    <strong>{t.title}</strong>{" "}
                    <span className="muted">({t.level} · {t.support})</span>
                    <div className="evidence">
                      {t.prerequisites.length ? `Prerequisites: ${t.prerequisites.join(", ")}.` : "No prerequisites."}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel" aria-label="Due for review">
              <h3>{t("dueReview")} ({reviewDue.length})</h3>
              {reviewDue.length === 0 && <p className="muted">Nothing due. Topics come back on a schedule (1, 3, or 7 days by recent score) as fresh generated questions.</p>}
              {reviewDue.map((d) => (
                <div key={d.topic} className="level-row">
                  <div className="level-head"><span>{d.topic}</span><span className="muted">{d.reason}</span></div>
                  {d.question && (
                    <button
                      className="secondary"
                      onClick={() => {
                        const question = d.question;
                        const questionId = d.question_id;
                        if (!question || !questionId) return;
                        setMode("exam");
                        setQuestions([question]);
                        setQuestionIds([questionId]);
                        setAnswers({});
                        setGradeResult(null);
                      }}
                    >
                      Start review question
                    </button>
                  )}
                </div>
              ))}
            </section>

            <section className="panel" aria-label="Daily challenge">
              <h3>{t("todaysChallenge")}</h3>
              {daily ? (
                <>
                  <p className="muted" style={{ marginTop: 0 }}>{daily.date} · {daily.topic} · 3 questions, same set for everyone today.</p>
                  <button
                    className="secondary" disabled={busy}
                    onClick={async () => {
                      setExamTopic(daily.topic);
                      setMode("exam");
                      setError("");
                      try {
                        const seed = Number(String(daily.date).replace(/-/g, ""));
                        await generateExam(daily.topic, 3, "medium", seed);
                      } catch (e: unknown) { setError(errorMessage(e)); }
                    }}
                  >
                    Open today&apos;s 3 questions
                  </button>
                </>
              ) : (
                <p className="muted">Daily challenge unavailable (backend offline).</p>
              )}
            </section>

            <section className="panel" aria-label="Your progress">
              <h3>{t("yourProgress")}</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                Course mastery: <strong>{courseMasteryPct}%</strong> of supported topics at Proficient or Verified.
                Active today counts days with at least one verified solve, correct check, or scored exam.
              </p>
              <div className="week-dots" aria-label={`Active ${streakDays} days in a row`}>
                {Array.from({ length: 7 }, (_, i) => {
                  const d = new Date();
                  d.setDate(d.getDate() - (6 - i));
                  const iso = d.toISOString().slice(0, 10);
                  return <span key={iso} className={activityDates.includes(iso) ? "week-dot on" : "week-dot"} title={iso} />;
                })}
                <span className="muted">{streakDays > 0 ? `${streakDays} day${streakDays === 1 ? "" : "s"} active` : "no active streak yet"}</span>
              </div>
              <div className="stamps" aria-label="Stamps">
                {stamps.map((s) => (
                  <span key={s.label} className={s.earned ? "stamp earned" : "stamp"} title={s.earned ? "Earned" : "Not yet earned"}>{s.label}</span>
                ))}
              </div>
              {!mastery && <p className="muted">No attempts recorded yet. Generate an exam and submit it.</p>}
              {mastery && Object.keys(mastery.topics || {}).length === 0 && <p className="muted">No attempts recorded yet.</p>}
              {mastery && Object.entries(mastery.topics || {}).map(([topic, v]) => (
                <div key={topic} className="level-row">
                  <div className="level-head">
                    <span>{topic}</span>
                    <span className="badge numeric">{masteryLevel(v.score, v.attempts)}</span>
                  </div>
                  <div className="level-bar"><span style={{ width: `${Math.round(v.score * 100)}%` }} /></div>
                  <div className="muted">{v.correct}/{v.attempts} correct</div>
                </div>
              ))}
              {masteryRecommendations.length > 0 && (
                <>
                  <h4>Suggested next topics</h4>
                  {masteryRecommendations.map((r) => <p key={r.id}>{r.title} ({r.reason})</p>)}
                </>
              )}
              <p className="muted">Keys: 1 to 7 switch modes, Cmd/Ctrl+Enter runs, arrow keys scrub steps.</p>
            </section>
          </aside>
        </div>

        <footer className="footer">
          Kakasha computes with SymPy, exact rational arithmetic, PARI/GP and GAP when installed. Integral and
          matrix results are verified symbolically; limits and derivatives carry numeric cross-check evidence;
          formal proof status comes only from the Lean kernel.
        </footer>
      </div>
    </div>
  );
}
