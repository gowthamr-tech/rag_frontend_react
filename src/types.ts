export type EvaluationCase = {
  question: string;
  expected_answer?: string;
  expected_context_substrings?: string[];
  expected_document_ids?: string[];
  expected_sources?: string[];
  expected_titles?: string[];
  retrieval_k?: number;
  rerank_k?: number | null;
  use_reranking?: boolean;
};

export type RetrievedDoc = {
  rank: number;
  document_id: string | null;
  metadata: Record<string, unknown> | null;
  content: string;
};

export type EvaluationResult = {
  question: string;
  generated_answer: string;
  retrieved_docs: RetrievedDoc[];
  metrics: Record<string, number | null>;
  retrieval_diagnostics: {
    evaluation_mode: string;
    matched_targets_per_rank: string[][];
  };
  config: {
    retrieval_k: number;
    rerank_k: number | null;
    use_reranking: boolean;
  };
  expected_references: {
    document_ids: string[];
    sources: string[];
    titles: string[];
    context_substrings: string[];
  };
};

export type EvaluationResponse = {
  summary: Record<string, number>;
  results: EvaluationResult[];
};
