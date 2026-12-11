"use client";

import { useEffect, useMemo, useState } from "react";
import katex from "katex";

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
  return "badge unverified";
}

function badgeLabel(status: string) {
  switch (status) {
    case "exact_symbolic_verified":
      return "exact symbolic verification";
    case "numerically_checked":
      return "numerically checked (not a proof)";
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
  if (points.length < 2) return <p className="muted">No plottable points returned.</p>;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
  const W = 640, H = 300, pad = 30;
  const sx = (x: number) => pad + ((x - minX) / (maxX - minX || 1)) * (W - 2 * pad);
  const sy = (y: number) => H - pad - ((y - minY) / (maxY - minY || 1)) * (H - 2 * pad);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Graph of the sampled expression" style={{ width: "100%", height: "auto", border: "1px solid var(--line)" }}>
      <line x1={sx(minX)} y1={sy(0)} x2={sx(maxX)} y2={sy(0)} stroke="var(--line)" />
      <line x1={sx(0)} y1={sy(minY)} x2={sx(0)} y2={sy(maxY)} stroke="var(--line)" />
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} />
    </svg>
  );
}

export default function Home() {
  const [mode, setMode] = useState<Mode>("solve");
  const [expression, setExpression] = useState("x*exp(x)");
  const [operation, setOperation] = useState("integrate");
  const [variable, setVariable] = useState("x");
  const [limitPoint, setLimitPoint] = useState("0");
  const [matrixText, setMatrixText] = useState("2,1\n0,3");
  const [matrixOp, setMatrixOp] = useState("eigen");
  const [solution, setSolution] = useState<Solution | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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

  const [curriculum, setCurriculum] = useState<any[]>([]);
  const [capabilities, setCapabilities] = useState<any[]>([]);
  const [mastery, setMastery] = useState<any>(null);

  useEffect(() => {
    fetch(`${API}/api/curriculum`).then((r) => r.json()).then((d) => setCurriculum(d.topics || [])).catch(() => {});
    fetch(`${API}/api/capabilities`).then((r) => r.json()).then((d) => setCapabilities(d.engines || [])).catch(() => {});
    fetch(`${API}/api/mastery/${USER_ID}`).then((r) => r.json()).then(setMastery).catch(() => {});
    fetch(`${API}/api/prove/catalog`).then((r) => r.json()).then((d) => setTheorems(d.theorems || [])).catch(() => {});
  }, []);

  async function runSolve() {
    setError(""); setBusy(true); setSolution(null);
    try {
      const body: any = { user_id: USER_ID, variable, operation };
      if (operation === "matrix") {
        body.matrix = parseMatrix(matrixText);
        body.matrix_operation = matrixOp;
      } else if (operation === "limit") {
        body.expression = expression;
        body.limit_point = limitPoint;
      } else {
        body.expression = expression;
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
        expression,
        variable,
        steps: checkSteps.split("\n").map((s) => s.trim()).filter(Boolean),
      });
      setCheckResult(data);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function runExplore() {
    setError(""); setBusy(true);
    try {
      const data = await postJson("/api/explore", { expression, variable, lo: exploreLo, hi: exploreHi, count: 121 });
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

  const visibleSteps = solution ? solution.steps.slice(0, mode === "learn" ? revealed : solution.steps.length) : [];

  return (
    <main>
      <header className="topbar">
        <div className="wordmark">Kakasha</div>
        <div className="tagline">Mathematical intelligence workspace. Every result carries its verification evidence.</div>
      </header>

      <div className="layout">
        <div>
          <nav className="tabs" aria-label="Workspace modes">
            {(["solve", "learn", "check", "explore", "exam", "prove", "research"] as Mode[]).map((m) => (
              <button key={m} className="tab" aria-selected={mode === m} onClick={() => setMode(m)}>
                {m === "check" ? "Check my work" : m[0].toUpperCase() + m.slice(1)}
              </button>
            ))}
          </nav>

          {error && <p className="error" role="alert">{error}</p>}

          {(mode === "solve" || mode === "learn" || mode === "check" || mode === "explore") && (
            <section className="panel">
              <h2>{mode === "solve" ? "Solve" : mode === "learn" ? "Learn" : mode === "check" ? "Check my work" : "Explore"}</h2>
              <p className="muted">
                {mode === "solve" && "Enter an expression. The engine computes the result and verifies it independently where the operation permits."}
                {mode === "learn" && "Solve step by step. Reveal one derivation step at a time and read the rule before continuing."}
                {mode === "check" && "Enter a differentiation problem and your steps, one per line. The tutor compares each step with the engine result."}
                {mode === "explore" && "Sample an expression over an interval and inspect the graph."}
              </p>
              <label className="field">
                <span>Expression (for example x*exp(x), x^2*sin(x), sin(x)/x)</span>
                <input type="text" value={expression} onChange={(e) => setExpression(e.target.value)} />
              </label>
              <div className="row">
                <label className="field">
                  <span>Operation</span>
                  <select value={operation} onChange={(e) => setOperation(e.target.value)} disabled={mode === "check" || mode === "explore"}>
                    <option value="integrate">Integrate (indefinite)</option>
                    <option value="differentiate">Differentiate</option>
                    <option value="simplify">Simplify</option>
                    <option value="expand">Expand</option>
                    <option value="factor">Factor</option>
                    <option value="solve">Solve equation = 0</option>
                    <option value="limit">Limit</option>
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
              {operation === "matrix" && mode !== "check" && mode !== "explore" && (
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
                  <span>Your steps (one expression per line)</span>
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
                  <button className="primary" onClick={runSolve} disabled={busy}>{busy ? "Computing..." : "Solve"}</button>
                ) : mode === "check" ? (
                  <button className="primary" onClick={runCheck} disabled={busy}>{busy ? "Checking..." : "Check my work"}</button>
                ) : (
                  <button className="primary" onClick={runExplore} disabled={busy}>{busy ? "Sampling..." : "Plot samples"}</button>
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
              <p><Tex latex={solution.result_latex} block /></p>
              <p>
                <span className={badgeClass(solution.verification_status)}>{badgeLabel(solution.verification_status)}</span>
                <span className="muted">{solution.classification} · engine: SymPy</span>
              </p>
              <p className="evidence">Evidence: {solution.verification_evidence}</p>
              {solution.assumptions.map((a) => <p key={a} className="evidence">Assumption: {a}</p>)}
              <h3>Derivation</h3>
              {visibleSteps.map((s, i) => (
                <div className="step" key={i}>
                  <div><strong>{s.title}</strong></div>
                  <div className="rule">{s.rule}</div>
                  <div className="expr"><Tex latex={s.expression_latex} /></div>
                  {s.detail && <div className="evidence">{s.detail}</div>}
                  <span className={badgeClass(s.verification_status)}>{badgeLabel(s.verification_status)}</span>
                  <span className="muted">engine: {s.engine}</span>
                </div>
              ))}
              {mode === "learn" && revealed < solution.steps.length && (
                <p className="muted">Further steps are hidden until you reveal them.</p>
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
              <p className="muted">Every answer key is computed by the engine before the question is shown. Grading returns the key and its verification evidence.</p>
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
                <div key={q.id} style={{ marginTop: "1.25rem" }}>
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
                <button className="primary" onClick={runGrade} disabled={busy} style={{ marginTop: "1rem" }}>Submit and grade</button>
              )}
              {gradeResult && (
                <div style={{ marginTop: "1.25rem" }}>
                  <h3>Score: {gradeResult.score} / {gradeResult.total} ({gradeResult.percent}%)</h3>
                  {gradeResult.results.map((r: any) => (
                    <p key={r.question_id}>
                      {r.correct ? "Correct." : "Incorrect."} Correct answer: <code>{r.correct_answer}</code>
                      <span className="evidence"> — {r.evidence}</span>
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
              <p className="muted">
                A proof is only reported as verified when the Lean kernel accepts it in a configured
                Mathlib project. If Lean is unavailable on the server, the status says so.
              </p>
              {theorems.map((t) => (
                <div key={t.id} style={{ marginBottom: "1.25rem" }}>
                  <h3>{t.id}</h3>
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
            <section className="panel">
              <h2>Research laboratory</h2>
              <p className="muted">Computational searches are labelled as observations. A finite search is never presented as a proof.</p>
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
          )}
        </div>

        <aside>
          <section className="panel" aria-label="Engines">
            <h3>Engines</h3>
            {capabilities.length === 0 && <p className="muted">Backend not reachable at {API}.</p>}
            {capabilities.map((e: any) => (
              <p key={e.name}>
                <span className={e.available ? "badge exact" : "badge unverified"}>{e.available ? "available" : "not installed"}</span>
                {e.name}
                <span className="muted"> — {e.role}</span>
              </p>
            ))}
          </section>

          <section className="panel" aria-label="Curriculum">
            <h3>Curriculum</h3>
            {curriculum.map((t: any) => (
              <div className="curriculum-topic" key={t.id}>
                <strong>{t.title}</strong>{" "}
                <span className="muted">({t.level} · {t.support})</span>
                <div className="evidence">
                  {t.prerequisites.length ? `Prerequisites: ${t.prerequisites.join(", ")}.` : "No prerequisites."}
                </div>
              </div>
            ))}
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
        Kakasha computes with SymPy and exact rational arithmetic. Integral and matrix results are verified
        symbolically; limits and derivatives are cross-checked numerically and labelled as such. Formal proof
        status comes only from the Lean kernel.
      </footer>
    </main>
  );
}
