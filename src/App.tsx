import { startTransition, useMemo, useState } from "react";
import type { EvaluationCase, EvaluationResponse, EvaluationResult } from "./types";

const SAMPLE_CASES: EvaluationCase[] = [
  {
    question: "Does Chennai Metro support PhonePe payments?",
    expected_answer: "Yes, Chennai Metro supports PhonePe payments.",
    expected_sources: ["https://chennaimetrorail.org/phonepe/"],
    retrieval_k: 3,
    rerank_k: 10,
    use_reranking: true,
  },
  {
    question: "What support sections are available on the BookMyShow page?",
    expected_answer: "The page includes FAQs, Terms and Conditions, and Privacy Policy.",
    expected_sources: ["https://in.bookmyshow.com/explore/home/chennai"],
    expected_context_substrings: ["FAQs", "Terms and Conditions", "Privacy Policy"],
    retrieval_k: 3,
    rerank_k: 10,
    use_reranking: true,
  },
];

const IMPORTANT_METRICS = [
  "retrieval_hit_at_k",
  "precision_at_k",
  "recall_at_k",
  "mrr",
  "exact_match",
  "token_f1",
];

function buildPrettyJson(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function parseCases(input: string): EvaluationCase[] {
  const parsed = JSON.parse(input) as { cases?: EvaluationCase[] } | EvaluationCase[];
  const cases = Array.isArray(parsed) ? parsed : parsed.cases;
  if (!cases || !Array.isArray(cases) || cases.length === 0) {
    throw new Error("Provide a non-empty array of evaluation cases or an object with a cases array.");
  }
  return cases;
}

function applyComparisonMode(cases: EvaluationCase[], useReranking: boolean): EvaluationCase[] {
  return cases.map((item) => ({
    ...item,
    use_reranking: useReranking,
    rerank_k: useReranking ? item.rerank_k ?? Math.max((item.retrieval_k ?? 3) * 3, 10) : null,
  }));
}

function formatMetric(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "n/a";
  }
  return value.toFixed(3);
}

async function runEvaluation(apiBaseUrl: string, cases: EvaluationCase[]): Promise<EvaluationResponse> {
  const response = await fetch(`${apiBaseUrl.replace(/\/$/, "")}/evaluate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ cases }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Evaluation failed with status ${response.status}`);
  }

  return (await response.json()) as EvaluationResponse;
}

function SummaryCard({
  label,
  baseline,
  candidate,
}: {
  label: string;
  baseline?: number;
  candidate?: number;
}) {
  const delta =
    baseline !== undefined && candidate !== undefined ? candidate - baseline : undefined;
  const tone =
    delta === undefined ? "neutral" : delta > 0 ? "up" : delta < 0 ? "down" : "neutral";

  return (
    <article className="metric-card">
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{formatMetric(candidate)}</strong>
      {delta !== undefined ? (
        <span className={`metric-delta metric-delta--${tone}`}>
          {delta >= 0 ? "+" : ""}
          {delta.toFixed(3)} vs baseline
        </span>
      ) : null}
    </article>
  );
}

function ResultPanel({ result }: { result: EvaluationResult }) {
  return (
    <article className="result-panel">
      <header className="result-panel__header">
        <div>
          <h3>{result.question}</h3>
          <p>
            Mode: <strong>{result.retrieval_diagnostics.evaluation_mode}</strong> | Reranking:{" "}
            <strong>{result.config.use_reranking ? "On" : "Off"}</strong>
          </p>
        </div>
      </header>
      <section className="result-panel__section">
        <h4>Generated Answer</h4>
        <p>{result.generated_answer}</p>
      </section>
      <section className="result-panel__section">
        <h4>Metrics</h4>
        <div className="metric-grid metric-grid--compact">
          {Object.entries(result.metrics).map(([key, value]) => (
            <SummaryCard key={key} label={key} candidate={value ?? undefined} />
          ))}
        </div>
      </section>
      <section className="result-panel__section">
        <h4>Retrieved Evidence</h4>
        <div className="doc-list">
          {result.retrieved_docs.map((doc) => (
            <div key={`${doc.rank}-${doc.document_id ?? "none"}`} className="doc-card">
              <div className="doc-card__meta">
                <span>Rank {doc.rank}</span>
                <span>{String(doc.metadata?.source ?? "no-source")}</span>
              </div>
              <pre>{doc.content}</pre>
            </div>
          ))}
        </div>
      </section>
    </article>
  );
}

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState("http://127.0.0.1:8000");
  const [casesInput, setCasesInput] = useState(buildPrettyJson(SAMPLE_CASES));
  const [baseline, setBaseline] = useState<EvaluationResponse | null>(null);
  const [candidate, setCandidate] = useState<EvaluationResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"summary" | "results" | "json">("summary");
  const [isRunning, setIsRunning] = useState(false);

  const comparisonRows = useMemo(() => {
    if (!baseline || !candidate) {
      return [];
    }

    return IMPORTANT_METRICS.map((metric) => ({
      metric,
      baseline: baseline.summary[metric],
      candidate: candidate.summary[metric],
    }));
  }, [baseline, candidate]);

  async function handleSingleRun(useReranking: boolean) {
    setErrorMessage(null);
    setIsRunning(true);

    try {
      const parsedCases = parseCases(casesInput);
      const adaptedCases = applyComparisonMode(parsedCases, useReranking);
      const response = await runEvaluation(apiBaseUrl, adaptedCases);
      startTransition(() => {
        setCandidate(response);
        setBaseline(null);
        setActiveTab("summary");
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unexpected error");
    } finally {
      setIsRunning(false);
    }
  }

  async function handleCompareRun() {
    setErrorMessage(null);
    setIsRunning(true);

    try {
      const parsedCases = parseCases(casesInput);
      const [baselineResponse, rerankedResponse] = await Promise.all([
        runEvaluation(apiBaseUrl, applyComparisonMode(parsedCases, false)),
        runEvaluation(apiBaseUrl, applyComparisonMode(parsedCases, true)),
      ]);

      startTransition(() => {
        setBaseline(baselineResponse);
        setCandidate(rerankedResponse);
        setActiveTab("summary");
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unexpected error");
    } finally {
      setIsRunning(false);
    }
  }

  return (
    <main className="app-shell">
      <section className="hero">
        <div className="hero__copy">
          <p className="eyebrow">RAG Accuracy Workbench</p>
          <h1>Measure retrieval quality before you trust answer quality.</h1>
          <p className="hero__lede">
            This dashboard runs your FastAPI evaluation endpoint, compares baseline retrieval against
            reranked retrieval, and shows which documents actually supported each answer.
          </p>
        </div>
        <div className="hero__panel">
          <label className="field">
            <span>API base URL</span>
            <input
              value={apiBaseUrl}
              onChange={(event) => setApiBaseUrl(event.target.value)}
              placeholder="http://127.0.0.1:8000"
            />
          </label>
          <div className="hero__actions">
            <button type="button" className="button button--ghost" onClick={() => setCasesInput(buildPrettyJson(SAMPLE_CASES))}>
              Load sample cases
            </button>
            <button type="button" className="button" onClick={() => handleSingleRun(false)} disabled={isRunning}>
              Run baseline
            </button>
            <button type="button" className="button button--secondary" onClick={() => handleSingleRun(true)} disabled={isRunning}>
              Run reranked
            </button>
            <button type="button" className="button button--accent" onClick={handleCompareRun} disabled={isRunning}>
              Compare both
            </button>
          </div>
        </div>
      </section>

      <section className="workspace">
        <div className="editor-card">
          <div className="editor-card__header">
            <h2>Evaluation cases</h2>
            <p>Paste a JSON array of cases or an object with a top-level `cases` field.</p>
          </div>
          <textarea
            className="editor"
            value={casesInput}
            onChange={(event) => setCasesInput(event.target.value)}
            spellCheck={false}
          />
          {errorMessage ? <p className="error-banner">{errorMessage}</p> : null}
        </div>

        <div className="insights-card">
          <div className="tabs">
            <button className={activeTab === "summary" ? "tab tab--active" : "tab"} onClick={() => setActiveTab("summary")}>
              Summary
            </button>
            <button className={activeTab === "results" ? "tab tab--active" : "tab"} onClick={() => setActiveTab("results")}>
              Results
            </button>
            <button className={activeTab === "json" ? "tab tab--active" : "tab"} onClick={() => setActiveTab("json")}>
              Raw JSON
            </button>
          </div>

          {activeTab === "summary" ? (
            <div className="tab-panel">
              {candidate ? (
                <>
                  <div className="metric-grid">
                    {(baseline ? comparisonRows : Object.entries(candidate.summary).map(([metric, value]) => ({
                      metric,
                      baseline: undefined,
                      candidate: value,
                    }))).map((row) => (
                      <SummaryCard
                        key={row.metric}
                        label={row.metric}
                        baseline={row.baseline}
                        candidate={row.candidate}
                      />
                    ))}
                  </div>
                  {baseline ? (
                    <div className="comparison-callout">
                      <h3>Comparison mode</h3>
                      <p>
                        Baseline uses vector retrieval only. Candidate uses reranking on the same test
                        set, so any delta you see is coming from retrieval order changes, not different
                        questions.
                      </p>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="empty-state">
                  <h3>No evaluation run yet</h3>
                  <p>Run baseline, reranked, or compare both to inspect your accuracy metrics.</p>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === "results" ? (
            <div className="tab-panel results-stack">
              {candidate?.results.map((result) => (
                <ResultPanel key={result.question} result={result} />
              )) ?? (
                <div className="empty-state">
                  <h3>No per-case results yet</h3>
                  <p>The dashboard will show retrieved documents, answers, and diagnostics here.</p>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === "json" ? (
            <div className="tab-panel">
              <pre className="json-viewer">
                {candidate ? buildPrettyJson(baseline ? { baseline, reranked: candidate } : candidate) : "{}"}
              </pre>
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
