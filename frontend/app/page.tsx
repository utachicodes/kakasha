"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import MathEditor, { MathEditorHandle } from "@/components/MathEditor";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const USER_ID = "kakasha-user";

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

function Tex({ latex, block = false }: { latex: string; block?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex || "", { displayMode: block, throwOnError: false });
    } catch {
      return latex;
    }
  }, [latex, block]);
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

function badgeClass(status: string) {
  if (status === "exact_symbolic_verified") return "badge exact";
  if (status === "numerically_checked") return "badge numeric";
  if (status === "formal_proof_verified") return "badge formal";
  if (status === "unavailable") return "badge unavailable";
  return "badge unverified";
}

function badgeLabel(status: string) {
  switch (status) {
    case "exact_symbolic_verified":
      return "exact symbolic verification";
    case "numerically_checked":
      return "numerically checked (evidence, not a proof)";
    case "formal_proof_verified":
      return "formal proof verified (Lean kernel)";
    case "unavailable":
      return "unavailable";
    default:
      return "unverified";
  }
}

async function postJson(path: string, body: unknown) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || `request failed (${res.status})`);
  return data;
}

function parseMatrix(text: string): string[][] {
  return text
    .trim()
    .split("\n")
    .map((line) => line.split(",").map((v) => v.trim()).filter((v) => v !== ""));
}

function Plot({ points }: { points: { x: number; y: number }[] }) {
  if (points.length < 2) return <p className="muted">No plottable points returned yet. Enter an expression and plot its samples.</p>;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
  const W = 640, H = 300, pad = 30;
  const sx = (x: number) => pad + ((x - minX) / (maxX - minX || 1)) * (W - 2 * pad);
  const sy = (y: number) => H - pad - ((y - minY) / (maxY - minY || 1)) * (H - 2 * pad);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Graph of the sampled expression" style={{ width: "100%", height: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
      <line x1={sx(minX)} y1={sy(0)} x2={sx(maxX)} y2={sy(0)} stroke="var(--line-strong)" />
      <line x1={sx(0)} y1={sy(minY)} x2={sx(0)} y2={sy(maxY)} stroke="var(--line-strong)" />
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
    </svg>
  );
}

export default function Home() {
  const [mode, setMode] = useState<Mode>("solve");
  const [source, setSource] = useState<"math" | "plain">("math");
  const [latex, setLatex] = useState("x\\exp(x)");
  const [plainExpression, setPlainExpression] = useState("x*exp(x)");
  const [converted, setConverted] = useState<any>(null);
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
  const [revealed, setRevealed] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [backendUp, setBackendUp] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");

  const [checkSteps, setCheckSteps] = useState("2*x*cos(x)");
  const [checkResult, setCheckResult] = useState<any>(null);

  const [explorePoints, setExplorePoints] = useState<{ x: number; y: number }[]>([]);
  const [exploreLo, setExploreLo] = useState(-5);
  const [exploreHi, setExploreHi] = useState(5);

  const [examTopic, setExamTopic] = useState("calculus-1");
  const [examDifficulty, setExamDifficulty] = useState("medium");
  const [examCount, setExamCount] = useState(5);
  const [questions, setQuestions] = useState<any[]>([]);
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [gradeResult, setGradeResult] = useState<any>(null);

  const [theorems, setTheorems] = useState<any[]>([]);
  const [proveResult, setProveResult] = useState<any>(null);

  const [abcBound, setAbcBound] = useState(200);
  const [abcResult, setAbcResult] = useState<any>(null);
  const [dioExp, setDioExp] = useState(2);
  const [dioBound, setDioBound] = useState(100);
  const [dioResult, setDioResult] = useState<any>(null);
  const [pariOp, setPariOp] = useState("factorint");
  const [pariN, setPariN] = useState("360");
  const [pariCoeffs, setPariCoeffs] = useState("1,0,-5,4");
  const [pariA, setPariA] = useState(-1);
  const [pariB, setPariB] = useState(0);
  const [pariResult, setPariResult] = useState<any>(null);
  const [gapKind, setGapKind] = useState("symmetric");
  const [gapN, setGapN] = useState(5);
  const [gapResult, setGapResult] = useState<any>(null);

  const [curriculum, setCurriculum] = useState<any[]>([]);
  const [capabilities, setCapabilities] = useState<any[]>([]);
  const [mastery, setMastery] = useState<any>(null);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem("kakasha-theme") : null;
    const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initial = saved === "dark" || saved === "light" ? saved : prefersDark ? "dark" : "light";
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { window.localStorage.setItem("kakasha-theme", next); } catch { /* private mode */ }
  }

  useEffect(() => {
    fetch(`${API}/health`).then((r) => { if (r.ok) setBackendUp(true); }).catch(() => setBackendUp(false));
    fetch(`${API}/api/curriculum`).then((r) => r.json()).then((d) => setCurriculum(d.topics || [])).catch(() => {});
    fetch(`${API}/api/capabilities`).then((r) => r.json()).then((d) => setCapabilities(d.engines || [])).catch(() => {});
    fetch(`${API}/api/mastery/${USER_ID}`).then((r) => r.json()).then(setMastery).catch(() => {});
    fetch(`${API}/api/prove/catalog`).then((r) => r.json()).then((d) => setTheorems(d.theorems || [])).catch(() => {});
  }, []);

  // Live LaTeX conversion preview: shows exactly what the engine receives.
  useEffect(() => {
    if (source !== "math") return;
    const timer = setTimeout(async () => {
      try {
        const data = await postJson("/api/convert-latex", { latex });
        setConverted(data);
        setConvertError("");
      } catch (e: any) {
        setConverted(null);
        setConvertError(e.message);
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

  async function runSolve() {
    setError(""); setBusy(true); setSolution(null);
    try {
      const body: any = { user_id: USER_ID, variable, operation, limit_point: limitPoint, lower, upper };
      if (operation === "matrix") {
        body.matrix = parseMatrix(matrixText);
        body.matrix_operation = matrixOp;
      } else if (operation === "ode") {
        body.ode_rhs = odeRhs;
        body.ode_dependent = odeDependent;
        body.ode_x0 = odeX0;
        body.ode_y0 = odeY0;
        body.expression = source === "plain" ? plainExpression : currentExpression();
      } else if (source === "math") {
        body.latex = latex;
        body.expression = currentExpression();
      } else {
        body.expression = plainExpression;
      }
      const data = await postJson("/api/solve", body);
      setSolution(data);
      setRevealed(data.steps ? data.steps.length : 0);
    } catch (e: any) {
      setError(e.message);
    } finally { setBusy(false); }
  }

  async function runCheck() {
    setError(""); setBusy(true); setCheckResult(null);
    try {
      const data = await postJson("/api/check-work", {
        operation: "differentiate",
        expression: currentExpression() || plainExpression,
        variable,
        steps: checkSteps.split("\n").map((s) => s.trim()).filter(Boolean),
      });
      setCheckResult(data);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runExplore() {
    setError(""); setBusy(true);
    try {
      const data = await postJson("/api/explore", {
        expression: currentExpression() || plainExpression,
        variable, lo: exploreLo, hi: exploreHi, count: 121,
      });
      setExplorePoints(data.points);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runGenerate() {
    setError(""); setBusy(true); setGradeResult(null);
    try {
      const data = await postJson("/api/generate", { topic: examTopic, difficulty: examDifficulty, count: examCount });
      setQuestions(data.questions);
      setQuestionIds(data.question_ids);
      setAnswers({});
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runGrade() {
    setError(""); setBusy(true);
    try {
      const data = await postJson("/api/grade", { question_ids: questionIds, answers, user_id: USER_ID });
      setGradeResult(data);
      fetch(`${API}/api/mastery/${USER_ID}`).then((r) => r.json()).then(setMastery).catch(() => {});
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runProve(theoremId: string) {
    setError(""); setBusy(true); setProveResult(null);
    try {
      setProveResult(await postJson("/api/prove", { theorem_id: theoremId }));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runPari() {
    setError(""); setBusy(true); setPariResult(null);
    try {
      const params: any = {};
      if (pariOp === "poldisc") params.coeffs = pariCoeffs.split(",").map((v) => Number(v.trim()));
      else if (pariOp === "ellrank") { params.a = pariA; params.b = pariB; }
      else params.n = Number(pariN);
      setPariResult(await postJson("/api/pari", { operation: pariOp, params }));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runGap() {
    setError(""); setBusy(true); setGapResult(null);
    try {
      setGapResult(await postJson("/api/gap", { operation: "group_info", params: { kind: gapKind, n: gapN } }));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  const visibleSteps = solution ? solution.steps.slice(0, mode === "learn" ? revealed : solution.steps.length) : [];
  const activeMode = MODES.find((m) => m.id === mode)!;
  const showEditor = !(mode === "solve" || mode === "learn") || operation !== "matrix";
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
              <button key={m.id} className="nav-item" aria-selected={mode === m.id} onClick={() => setMode(m.id)}>
                <span className="nav-num">{String(i + 1).padStart(2, "0")}</span>
                {m.label === "check" ? "Check my work" : m.label}
              </button>
            ))}
          </div>
        </nav>
        <div className="sidebar-foot">
          Answers come from SymPy, exact rational arithmetic, PARI/GP, GAP, or Lean when those engines are
          installed. Nothing is marked verified without an independent check.
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1>{activeMode.label === "check" ? "Check my work" : activeMode.label}</h1>
          <div className="mode-desc">{activeMode.desc}</div>
          <span className={backendUp ? "status-dot up" : "status-dot"}>
            {backendUp ? "backend connected" : `backend offline (${API})`}
          </span>
          <button className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </button>
        </header>

        <div className="content-grid">
          <div>
            {error && <p className="error panel" role="alert" style={{ padding: "0.8rem 1.1rem" }}>{error}</p>}

            {(mode === "solve" || mode === "learn" || mode === "check" || mode === "explore") && (
              <section className="panel">
                <h2>{mode === "check" ? "Check my work" : activeMode.label}</h2>
                <p className="lede">
                  Type the mathematics in the editor, or tap symbols from the palette to insert fractions, roots,
                  integrals, Greek letters and more. Switch to plain text any time to type expressions like
                  <code> x*exp(x)</code> directly.
                </p>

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
                      <span className="muted">Palette inserts at the cursor in this editor.</span>
                    </div>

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
                      <option value="integrate">Integrate (indefinite)</option>
                      <option value="integrate_definite">Definite integral</option>
                      <option value="differentiate">Differentiate</option>
                      <option value="differentiate2">Second derivative</option>
                      <option value="simplify">Simplify</option>
                      <option value="expand">Expand</option>
                      <option value="factor">Factor</option>
                      <option value="solve">Solve equation</option>
                      <option value="limit">Limit</option>
                      <option value="summation">Summation</option>
                      <option value="ode">Differential equation dy/dx = ...</option>
                      <option value="matrix">Matrix</option>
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
                    <button className="primary" onClick={runSolve} disabled={busy}>{busy ? "Computing…" : "Solve"}</button>
                  ) : mode === "check" ? (
                    <button className="primary" onClick={runCheck} disabled={busy}>{busy ? "Checking…" : "Check my work"}</button>
                  ) : (
                    <button className="primary" onClick={runExplore} disabled={busy}>{busy ? "Sampling…" : "Plot samples"}</button>
                  )}
                  {mode === "learn" && solution && revealed < solution.steps.length && (
                    <button className="secondary" onClick={() => setRevealed(revealed + 1)}>Reveal next step</button>
                  )}
                </div>
                {mode === "explore" && <div style={{ marginTop: "1rem" }}><Plot points={explorePoints} /></div>}
              </section>
            )}

            {solution && (mode === "solve" || mode === "learn") && (
              <section className="panel" aria-label="Solution">
                <h3>Result</h3>
                <div className="result-block"><Tex latex={solution.result_latex} block /></div>
                <p>
                  <span className={badgeClass(solution.verification_status)}>{badgeLabel(solution.verification_status)}</span>
                  <span className="muted">{solution.classification} · engine: SymPy</span>
                </p>
                <p className="evidence">Evidence: {solution.verification_evidence}</p>
                {solution.assumptions.map((a) => <p key={a} className="evidence">Assumption: {a}</p>)}
                <h3>Derivation</h3>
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
                {mode === "learn" && revealed < solution.steps.length && (
                  <p className="muted">Further steps stay hidden until you reveal them.</p>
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
                    {q.choices.map((c: any) => (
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
                    {gradeResult.results.map((r: any) => (
                      <p key={r.question_id}>
                        {r.correct ? "Correct." : "Incorrect."} Correct answer: <code>{r.correct_answer}</code>
                        <span className="evidence"> - {r.evidence}</span>
                      </p>
                    ))}
                    {gradeResult.recommendations?.length > 0 && (
                      <>
                        <h3>Suggested review</h3>
                        {gradeResult.recommendations.map((r: any) => <p key={r.id}>{r.title}: {r.reason}</p>)}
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
                  <button className="secondary" disabled={busy} onClick={async () => { setBusy(true); try { setAbcResult(await postJson("/api/research/abc", { bound: abcBound })); } catch (e: any) { setError(e.message); } finally { setBusy(false); } }}>Search abc triples</button>
                  {abcResult && (
                    <div>
                      <p><strong>{abcResult.status_label}</strong></p>
                      <p className="evidence">{abcResult.note}</p>
                      <p>Triples with quality above 1: {abcResult.triples_with_quality_above_1}</p>
                      <table className="results">
                        <thead><tr><th>a</th><th>b</th><th>c</th><th>radical</th><th>quality</th></tr></thead>
                        <tbody>
                          {abcResult.top.map((r: any) => (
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
                  <button className="secondary" disabled={busy} onClick={async () => { setBusy(true); try { setDioResult(await postJson("/api/research/diophantine", { exponent: dioExp, bound: dioBound })); } catch (e: any) { setError(e.message); } finally { setBusy(false); } }}>Search x^p + y^p = z^p</button>
                  {dioResult && (
                    <div>
                      <p><strong>{dioResult.status_label}</strong></p>
                      <p>Equation: {dioResult.equation} · bound: {dioResult.bound} · solutions found: {dioResult.count}</p>
                      {dioResult.solutions_found.slice(0, 20).map((s: any) => (
                        <p key={`${s.x}-${s.y}-${s.z}`}>({s.x}, {s.y}, {s.z})</p>
                      ))}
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
                          {pariResult.factors && <p>{pariResult.factors.map((f: any) => `${f.prime}^${f.exponent}`).join(" · ")}</p>}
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
              </>
            )}
          </div>

          <aside className="rail">
            <section className="panel" aria-label="Engines">
              <h3>Engines</h3>
              {capabilities.length === 0 && <p className="muted">Backend not reachable at {API}.</p>}
              {capabilities.map((e: any) => (
                <div className="engine-row" key={e.name}>
                  <span className={e.available ? "badge exact" : "badge unavailable"}>{e.available ? "available" : "not installed"}</span>
                  <span><strong>{e.name}</strong> <span className="muted">- {e.role}</span></span>
                </div>
              ))}
            </section>

            <section className="panel" aria-label="Curriculum">
              <h3>Curriculum</h3>
              <div className="rail-scroll">
                {curriculum.map((t: any) => (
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

            <section className="panel" aria-label="Your progress">
              <h3>Your progress</h3>
              {!mastery && <p className="muted">No attempts recorded yet. Generate an exam and submit it.</p>}
              {mastery && Object.keys(mastery.topics || {}).length === 0 && <p className="muted">No attempts recorded yet.</p>}
              {mastery && Object.entries(mastery.topics || {}).map(([topic, v]: any) => (
                <p key={topic}>{topic}: {v.correct}/{v.attempts} correct ({Math.round(v.score * 100)}%)</p>
              ))}
              {mastery?.recommendations?.length > 0 && (
                <>
                  <h4>Suggested next topics</h4>
                  {mastery.recommendations.map((r: any) => <p key={r.id}>{r.title} ({r.reason})</p>)}
                </>
              )}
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
