export const CONTRACT_PROPOSAL_SHA256 =
  '236f05221bb3128f785f775ad209d43485725948f69949eaad9cf0444c7b76be' as const;

export const PINNED_SNAPSHOT_SHA256 =
  'fd07a73557c00a6adc3dcb5a82a938a129caa99e6f51d9981f9509a6148c6abe' as const;

export const RENDERER_VERSION = 'azworx-viz-core@0.1.0' as const;

export const LIMITS = {
  MAX_PAYLOAD_BYTES: 1_000_000,
  MAX_VISIBLE_NODES: 250,
  MAX_VISIBLE_EDGES: 600,
  MIN_FUNCTION_SAMPLES: 2,
  MAX_FUNCTION_SAMPLES: 1_000,
  MIN_DECLARATIVE_POINTS: 1,
  MAX_DECLARATIVE_POINTS: 5_000,
  PARAM_MIN: -100,
  PARAM_MAX: 100,
  DOMAIN_MIN: -100,
  DOMAIN_MAX: 100,
  COORD_MIN: -1_000_000,
  COORD_MAX: 1_000_000,
  MAX_DIAGNOSTICS: 32,
  MAX_CONCEPT_ID_LEN: 256
} as const;

export const CONCEPT_ID_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2,}$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export type DataClass = 'PINNED_PRODUCER' | 'SYNTHETIC_EDUCATIONAL';

export type ProducerStatus =
  | 'OK'
  | 'OK_EMPTY'
  | 'OK_TRUNCATED'
  | 'UNKNOWN_CONCEPT'
  | 'INVALID_INPUT'
  | 'INVALID_SNAPSHOT'
  | 'UNSUPPORTED_SCHEMA'
  | 'INTERNAL_VALIDATION_ERROR';

export type UiTransportState =
  | 'LOADING'
  | 'OFFLINE'
  | 'STALE'
  | 'MISSING'
  | 'TRANSPORT_ERROR'
  | 'REJECTED';

export type RenderStatus =
  | 'RENDER_OK'
  | 'RENDER_TRUNCATED'
  | 'RENDER_REJECTED'
  | 'RENDER_ERROR';

export type GraphOperation =
  | 'get_node'
  | 'prerequisites'
  | 'dependents'
  | 'learning_order';

export type LayoutPolicy =
  | 'layered_dag'
  | 'discipline_clustered'
  | 'learning_path_sequence';

export type ChartType =
  | 'line'
  | 'scatter'
  | 'bar'
  | 'histogram'
  | 'vector_2d'
  | 'discrete_sequence'
  | 'synthetic_distribution';

export type AllowlistedFunctionId = 'linear' | 'quadratic' | 'sin' | 'cos';

export interface GovernanceClassification {
  validation_level: 'L0';
  license: 'NOASSERTION';
  independent_scientific_review: 'PENDING';
  rights_review: 'DEFERRED';
  independent_security_review: 'PENDING';
}

export const DEFAULT_GOVERNANCE: GovernanceClassification = Object.freeze({
  validation_level: 'L0',
  license: 'NOASSERTION',
  independent_scientific_review: 'PENDING',
  rights_review: 'DEFERRED',
  independent_security_review: 'PENDING'
});

export interface SourceRef {
  source_ref_id: string;
  repository: string;
  revision: string;
  path: string;
  git_blob_sha: string;
}

export interface NodeOwnership {
  concept_id: string;
  owning_repository: string;
  owning_source_ref: string;
}

export interface DeclarationRef {
  source_ref_id: string;
  declaration_kind: string;
}

export interface ProducerEdge {
  prerequisite_id: string;
  dependent_id: string;
  declaration_refs?: DeclarationRef[];
}

export interface ProducerDiagnostic {
  code: string;
  message: string;
  field_path: string | null;
}
export type ProducerTruncation = 'NONE' | 'MAX_DEPTH_REACHED' | 'MAX_RESULTS_REACHED' | 'BOTH_LIMITS_REACHED';
export interface GraphQuerySpec {
  contract_id: 'knowledge-graph.query-spec.v0.1';
  schema_version: '0.1.0';
  snapshot_sha256: string;
  operation: GraphOperation;
  concept_id: string | null;
  max_depth: number;
  max_results: number;
  include_target?: boolean;
}
export interface ProducerQueryResult {
  contract_id: 'knowledge-graph.query-result.v0.1';
  schema_version: '0.1.0';
  snapshot_sha256: string | null;
  query_digest: string | null;
  operation: GraphOperation | null;
  status: ProducerStatus;
  ordered_concept_ids: string[];
  edges: ProducerEdge[];
  provenance: {
    snapshot_id: string | null;
    edge_direction: 'prerequisite_to_dependent';
    validation_level: 'L0';
    license: 'NOASSERTION';
    source_refs: SourceRef[];
    node_ownership: NodeOwnership[];
  };
  truncated: boolean;
  diagnostics: {
    truncation_reason: ProducerTruncation;
    max_depth_applied: number | null;
    max_results_applied: number | null;
    nodes_visited: number;
    total_unbounded_matches: number | null;
    errors: ProducerDiagnostic[];
  };
}

export interface DirectedEdge {
  prerequisite_id: string;
  dependent_id: string;
}

export interface GraphViewSpec {
  contract_id: 'visualization.graph-view.v0.1';
  schema_version: '0.1.0';
  data_class: DataClass;
  producer_result: ProducerQueryResult;
  layout_policy: LayoutPolicy;
  edge_direction: 'prerequisite_to_dependent';
  bounds: {
    max_visible_nodes: number;
    max_visible_edges: number;
  };
  visible_concept_ids: string[];
  visible_edges: DirectedEdge[];
}

export interface AxisSpec {
  label: string;
  unit: string;
}

export interface Point2D {
  x: number;
  y: number | null;
}

export interface LinearParams {
  a: number;
  b: number;
}

export interface QuadraticParams {
  a: number;
  b: number;
  c: number;
}

export interface TrigParams {
  amplitude: number;
  frequency: number;
  phase: number;
  offset: number;
}

export type FunctionParameters = LinearParams | QuadraticParams | TrigParams;

export interface AllowlistedPlotSpec {
  contract_id: 'visualization.plot-spec.v0.1';
  schema_version: '0.1.0';
  epistemic_label: 'SYNTHETIC_EDUCATIONAL';
  plot_mode: 'allowlisted_function';
  chart_type: 'line' | 'scatter';
  function_id: AllowlistedFunctionId;
  domain: {
    x_min: number;
    x_max: number;
  };
  parameters: FunctionParameters;
  sampling_count: number;
  x_axis: AxisSpec;
  y_axis: AxisSpec;
  series_label: string;
}

export interface DeclarativePlotSpec {
  contract_id: 'visualization.plot-spec.v0.1';
  schema_version: '0.1.0';
  epistemic_label: 'SYNTHETIC_EDUCATIONAL';
  plot_mode: 'declarative_samples';
  chart_type: ChartType;
  declarative_points: Point2D[];
  x_axis: AxisSpec;
  y_axis: AxisSpec;
  series_label: string;
}

export type PlotSpec = AllowlistedPlotSpec | DeclarativePlotSpec;

export interface RenderDiagnostic {
  code: string;
  message: string;
}

export interface AccessibleAlternative {
  format: 'graph_table' | 'plot_table' | 'ordered_list' | 'diagnostic';
  title: string;
  description: string;
  concept_ids: string[];
  edge_rows: DirectedEdge[];
  point_rows: Point2D[];
}

export interface RenderResult {
  contract_id: 'visualization.render-result.v0.1';
  schema_version: '0.1.0';
  data_class: DataClass;
  input_digest: string;
  producer_result: ProducerQueryResult | null;
  render_status: RenderStatus;
  renderer_version: string;
  layout_or_sample_identity: string;
  accessible_alternative: AccessibleAlternative;
  provenance: GovernanceClassification;
  diagnostics: RenderDiagnostic[];
}

export interface PositionedNode {
  id: string;
  layer: number;
  orderInLayer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PositionedEdge {
  prerequisite_id: string;
  dependent_id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  pathD: string;
}

export interface GraphRenderOutput {
  result: RenderResult;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  viewBox: { width: number; height: number };
}

export interface PlotSegment {
  points: Array<{ x: number; y: number; sx: number; sy: number }>;
  polyline: string;
}

export interface PlotRenderOutput {
  result: RenderResult;
  points: Point2D[];
  segments: PlotSegment[];
  scaledPoints: Array<{ x: number; y: number | null; sx: number; sy: number | null }>;
  xDomain: [number, number];
  yDomain: [number, number];
  viewBox: { width: number; height: number; padLeft: number; padRight: number; padTop: number; padBottom: number };
}
