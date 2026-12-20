import {
  CONCEPT_ID_PATTERN,
  CONTRACT_PROPOSAL_SHA256,
  LIMITS,
  PINNED_SNAPSHOT_SHA256,
  SHA256_PATTERN,
  type AllowlistedFunctionId,
  type ChartType,
  type GraphViewSpec,
  type GraphQuerySpec,
  type LayoutPolicy,
  type PlotSpec,
  type ProducerStatus,
  type RenderDiagnostic,
  type RenderResult
} from './contracts.js';
import { canonicalJson, digestCanonicalObject } from './canonical.js';
import { graphSchema, plotSchema, renderSchema } from './generated/schema.js';
import { actualContractDigest, verifyPinnedProducerResult } from './pinnedReplay.js';
import { renderGraphView } from './graphLayout.js';
import { renderPlotSpec } from './plotEngine.js';

export interface ValidationOutcome {
  ok: boolean;
  diagnostics: RenderDiagnostic[];
}

const PRODUCER_STATUSES = new Set<ProducerStatus>([
  'OK',
  'OK_EMPTY',
  'OK_TRUNCATED',
  'UNKNOWN_CONCEPT',
  'INVALID_INPUT',
  'INVALID_SNAPSHOT',
  'UNSUPPORTED_SCHEMA',
  'INTERNAL_VALIDATION_ERROR'
]);

const LAYOUT_POLICIES = new Set<LayoutPolicy>([
  'layered_dag',
  'discipline_clustered',
  'learning_path_sequence'
]);

const CHART_TYPES = new Set<ChartType>([
  'line',
  'scatter',
  'bar',
  'histogram',
  'vector_2d',
  'discrete_sequence',
  'synthetic_distribution'
]);

const ALLOWLISTED_FUNCTIONS = new Set<AllowlistedFunctionId>([
  'linear',
  'quadratic',
  'sin',
  'cos'
]);

const ORDERED_X_CHARTS = new Set<ChartType>([
  'line',
  'histogram',
  'discrete_sequence',
  'synthetic_distribution'
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidConceptId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length <= LIMITS.MAX_CONCEPT_ID_LEN &&
    CONCEPT_ID_PATTERN.test(id)
  );
}

export function verifyContractProposalDigest(digest: string): ValidationOutcome {
  if (digest !== CONTRACT_PROPOSAL_SHA256 || actualContractDigest() !== CONTRACT_PROPOSAL_SHA256) {
    return {
      ok: false,
      diagnostics: [
        {
          code: 'CONTRACT_DIGEST_MISMATCH',
          message: `Expected pinned visualization contract SHA-256 ${CONTRACT_PROPOSAL_SHA256}, received ${digest}.`
        }
      ]
    };
  }
  return { ok: true, diagnostics: [] };
}

export function validateGraphViewSpec(input: unknown, proof?: GraphQuerySpec): ValidationOutcome {
  const diags: RenderDiagnostic[] = [];
  const fail = (code: string, message: string): ValidationOutcome => ({
    ok: false,
    diagnostics: [...diags, { code, message }]
  });

  if (!isPlainObject(input)) return fail('INVALID_SCHEMA', 'GraphViewSpec must be an object.');
  try { canonicalJson(input); } catch { return fail('INVALID_PAYLOAD','Graph payload exceeds JSON bounds or is not plain finite JSON.'); }
  if (!graphSchema(input)) return fail('INVALID_SCHEMA','Input does not conform to exact pinned graph/producer schemas.');

  const allowedKeys = new Set([
    'contract_id',
    'schema_version',
    'data_class',
    'producer_result',
    'layout_policy',
    'edge_direction',
    'bounds',
    'visible_concept_ids',
    'visible_edges'
  ]);
  for (const k of Object.keys(input)) {
    if (!allowedKeys.has(k)) {
      return fail('ADDITIONAL_PROPERTY', `Unexpected property "${k}" on GraphViewSpec.`);
    }
  }

  if (input.contract_id !== 'visualization.graph-view.v0.1') {
    return fail('INVALID_CONTRACT_ID', 'contract_id must be visualization.graph-view.v0.1.');
  }
  if (input.schema_version !== '0.1.0') {
    return fail('INVALID_SCHEMA_VERSION', 'schema_version must be 0.1.0.');
  }
  if (input.data_class !== 'PINNED_PRODUCER' && input.data_class !== 'SYNTHETIC_EDUCATIONAL') {
    return fail('INVALID_DATA_CLASS', 'data_class must be PINNED_PRODUCER or SYNTHETIC_EDUCATIONAL.');
  }
  if (!LAYOUT_POLICIES.has(input.layout_policy as LayoutPolicy)) {
    return fail('INVALID_LAYOUT_POLICY', 'Unsupported layout_policy.');
  }
  if (input.edge_direction !== 'prerequisite_to_dependent') {
    return fail('INVALID_EDGE_DIRECTION', 'edge_direction must be prerequisite_to_dependent.');
  }

  if (!isPlainObject(input.bounds)) {
    return fail('INVALID_BOUNDS', 'bounds must be an object.');
  }
  const { max_visible_nodes, max_visible_edges } = input.bounds;
  if (
    !Number.isInteger(max_visible_nodes) ||
    (max_visible_nodes as number) < 1 ||
    (max_visible_nodes as number) > LIMITS.MAX_VISIBLE_NODES
  ) {
    return fail('INVALID_BOUNDS', `max_visible_nodes must be an integer in [1, ${LIMITS.MAX_VISIBLE_NODES}].`);
  }
  if (
    !Number.isInteger(max_visible_edges) ||
    (max_visible_edges as number) < 0 ||
    (max_visible_edges as number) > LIMITS.MAX_VISIBLE_EDGES
  ) {
    return fail('INVALID_BOUNDS', `max_visible_edges must be an integer in [0, ${LIMITS.MAX_VISIBLE_EDGES}].`);
  }

  if (!isPlainObject(input.producer_result)) {
    return fail('INVALID_PRODUCER', 'producer_result must be an object.');
  }
  const p = input.producer_result;
  if (p.contract_id !== 'knowledge-graph.query-result.v0.1' || p.schema_version !== '0.1.0') {
    return fail('INVALID_PRODUCER_SCHEMA', 'producer_result must match knowledge-graph.query-result.v0.1.');
  }
  if (!PRODUCER_STATUSES.has(p.status as ProducerStatus)) {
    return fail('INVALID_PRODUCER_STATUS', `Unknown producer status: ${String(p.status)}`);
  }
  if (p.snapshot_sha256 !== null && (typeof p.snapshot_sha256 !== 'string' || !SHA256_PATTERN.test(p.snapshot_sha256))) {
    return fail('INVALID_SNAPSHOT_DIGEST', 'producer_result.snapshot_sha256 must be a 64-hex SHA-256.');
  }
  if (!isPlainObject(p.provenance)) {
    return fail('INVALID_PROVENANCE', 'producer_result.provenance is required.');
  }
  if (p.provenance.validation_level !== 'L0' || p.provenance.license !== 'NOASSERTION') {
    return fail('GOVERNANCE_MISMATCH', 'Producer provenance must preserve validation_level=L0 and license=NOASSERTION.');
  }
  if (p.provenance.edge_direction !== 'prerequisite_to_dependent') {
    return fail('INVALID_EDGE_DIRECTION', 'Producer edge_direction must be prerequisite_to_dependent.');
  }

  if (!Array.isArray(p.ordered_concept_ids) || !Array.isArray(p.edges)) {
    return fail('INVALID_PRODUCER', 'producer_result.ordered_concept_ids and edges must be arrays.');
  }
  for (const cid of p.ordered_concept_ids) {
    if (!isValidConceptId(cid)) {
      return fail('INVALID_CONCEPT_ID', `Invalid producer concept ID: ${String(cid)}`);
    }
  }

  if (input.data_class === 'PINNED_PRODUCER') {
    if (p.snapshot_sha256 !== PINNED_SNAPSHOT_SHA256 || !verifyPinnedProducerResult(p, proof)) {
      return fail('PINNED_IDENTITY_MISMATCH', 'Pinned result must equal a trusted replay for the supplied query proof; digest strings alone are insufficient.');
    }
  } else {
    if (p.snapshot_sha256 === PINNED_SNAPSHOT_SHA256) return fail('SYNTHETIC_NAMESPACE_VIOLATION','Synthetic data cannot claim pinned snapshot identity.');
    const pp=p as unknown as GraphViewSpec['producer_result'];
    if (pp.provenance.source_refs.some(r=>r.repository!=='synthetic'||!r.source_ref_id.startsWith('src:synthetic:')) ||
        pp.provenance.node_ownership.some(n=>!n.concept_id.startsWith('synthetic.')||n.owning_repository!=='synthetic'))
      return fail('SYNTHETIC_NAMESPACE_VIOLATION','Synthetic provenance cannot claim pinned sources.');
    for (const cid of p.ordered_concept_ids as string[]) {
      if (!cid.startsWith('synthetic.')) {
        return fail('SYNTHETIC_NAMESPACE_VIOLATION', `SYNTHETIC_EDUCATIONAL concept ID must start with "synthetic.": ${cid}`);
      }
    }
  }

  const pr=p as unknown as GraphViewSpec['producer_result'];
  const refs=new Map(pr.provenance.source_refs.map(r=>[r.source_ref_id,r]));
  const ownership=new Map(pr.provenance.node_ownership.map(n=>[n.concept_id,n]));
  if(refs.size!==pr.provenance.source_refs.length||ownership.size!==pr.provenance.node_ownership.length)
    return fail('DUPLICATE_PROVENANCE','Producer source/owner identities must be unique.');
  for(const r of refs.values()) if(r.source_ref_id!==`src:${r.repository}:${r.revision}:${r.path}`)
    return fail('SOURCE_REF_MISMATCH','Source identifier does not match repository, revision or path.');
  for(const n of ownership.values()) if(refs.get(n.owning_source_ref)?.repository!==n.owning_repository)
    return fail('OWNERSHIP_MISMATCH','Node ownership does not resolve to its source.');
  if(pr.ordered_concept_ids.some(id=>!ownership.has(id))) return fail('MISSING_OWNERSHIP','Every returned ID must have source ownership.');
  const producerPairs=new Set<string>();
  const incoming=new Map([...ownership.keys()].map(id=>[id,0]));
  const children=new Map([...ownership.keys()].map(id=>[id,[] as string[]]));
  for(const e of pr.edges){
    const k=e.prerequisite_id+'->'+e.dependent_id;
    if(producerPairs.has(k)||e.prerequisite_id===e.dependent_id||!ownership.has(e.prerequisite_id)||!ownership.has(e.dependent_id)||
       !e.declaration_refs?.every(r=>refs.has(r.source_ref_id)))return fail('INVALID_PRODUCER_EDGE','Producer edge/declared source is inconsistent.');
    producerPairs.add(k);incoming.set(e.dependent_id,incoming.get(e.dependent_id)!+1);children.get(e.prerequisite_id)!.push(e.dependent_id);
  }
  const ready=[...incoming].filter(([,n])=>n===0).map(([id])=>id);
  for(let i=0;i<ready.length;i++)for(const d of children.get(ready[i]!)??[]){const n=incoming.get(d)!-1;incoming.set(d,n);if(n===0)ready.push(d);}
  if(ready.length!==ownership.size)return fail('CYCLIC_PRODUCER_GRAPH','Producer contains a cycle.');
  if(pr.operation==='learning_order'){
    const index=new Map(pr.ordered_concept_ids.map((id,i)=>[id,i]));
    if(pr.edges.some(e=>index.has(e.prerequisite_id)&&index.has(e.dependent_id)&&index.get(e.prerequisite_id)!>=index.get(e.dependent_id)!))
      return fail('PRODUCER_ORDER_MISMATCH','Learning order must be topological.');
  }

  if (!Array.isArray(input.visible_concept_ids) || !Array.isArray(input.visible_edges)) {
    return fail('INVALID_VISIBLE_SETS', 'visible_concept_ids and visible_edges must be arrays.');
  }

  const visibleIds = input.visible_concept_ids as unknown[];
  if (visibleIds.length > (max_visible_nodes as number) || visibleIds.length > LIMITS.MAX_VISIBLE_NODES) {
    return fail('BOUNDS_EXCEEDED', 'visible_concept_ids exceeds max_visible_nodes bound.');
  }

  const seenIds = new Set<string>();
  for (const id of visibleIds) {
    if (!isValidConceptId(id)) {
      return fail('INVALID_CONCEPT_ID', `Invalid visible concept ID: ${String(id)}`);
    }
    if (seenIds.has(id)) {
      return fail('DUPLICATE_CONCEPT_ID', `Duplicate visible concept ID: ${id}`);
    }
    seenIds.add(id);
  }

  // Must be an ordered subset of producer ordered_concept_ids
  const expectedOrdered = (p.ordered_concept_ids as string[]).filter((id) => seenIds.has(id));
  if (
    expectedOrdered.length !== visibleIds.length ||
    expectedOrdered.some((id, idx) => id !== visibleIds[idx])
  ) {
    return fail('ORDER_OR_SUBSET_MISMATCH', 'visible_concept_ids must be a duplicate-free ordered subset of producer ordered_concept_ids.');
  }

  const visibleEdges = input.visible_edges as unknown[];
  if (visibleEdges.length > (max_visible_edges as number) || visibleEdges.length > LIMITS.MAX_VISIBLE_EDGES) {
    return fail('BOUNDS_EXCEEDED', 'visible_edges exceeds max_visible_edges bound.');
  }

  const producerEdgeKeys = new Set<string>();
  for (const pe of p.edges) {
    if (!isPlainObject(pe) || !isValidConceptId(pe.prerequisite_id) || !isValidConceptId(pe.dependent_id)) {
      return fail('INVALID_PRODUCER_EDGE', 'Invalid edge in producer_result.edges.');
    }
    producerEdgeKeys.add(`${pe.prerequisite_id}->${pe.dependent_id}`);
  }

  const seenEdges = new Set<string>();
  for (const ve of visibleEdges) {
    if (!isPlainObject(ve)) return fail('INVALID_EDGE', 'Each visible edge must be an object.');
    const edgeKeys = Object.keys(ve);
    if (edgeKeys.length !== 2 || !('prerequisite_id' in ve) || !('dependent_id' in ve)) {
      return fail('INVALID_EDGE', 'Visible edge must contain exactly prerequisite_id and dependent_id.');
    }
    const { prerequisite_id, dependent_id } = ve;
    if (!isValidConceptId(prerequisite_id) || !isValidConceptId(dependent_id)) {
      return fail('INVALID_EDGE', 'Visible edge endpoints must be valid concept IDs.');
    }
    if (prerequisite_id === dependent_id) {
      return fail('SELF_LOOP_EDGE', `Self-loop forbidden: ${prerequisite_id}`);
    }
    const key = `${prerequisite_id}->${dependent_id}`;
    if (seenEdges.has(key)) {
      return fail('DUPLICATE_EDGE', `Duplicate visible edge: ${key}`);
    }
    seenEdges.add(key);
    if (!producerEdgeKeys.has(key)) {
      return fail('EDGE_NOT_IN_PRODUCER', `Visible edge ${key} does not match producer edges (direction/existence).`);
    }
    if (!seenIds.has(prerequisite_id) || !seenIds.has(dependent_id)) {
      return fail('EDGE_ENDPOINT_NOT_VISIBLE', `Visible edge ${key} references a non-visible concept ID.`);
    }
  }

  return { ok: true, diagnostics: [] };
}

export function validatePlotSpec(input: unknown): ValidationOutcome {
  const fail = (code: string, message: string): ValidationOutcome => ({
    ok: false,
    diagnostics: [{ code, message }]
  });

  if (!isPlainObject(input)) return fail('INVALID_SCHEMA', 'PlotSpec must be an object.');
  try { canonicalJson(input); } catch { return fail('INVALID_PAYLOAD','Plot payload exceeds JSON bounds or is not plain finite JSON.'); }
  if (input.plot_mode==='allowlisted_function'&&!ALLOWLISTED_FUNCTIONS.has(input.function_id as AllowlistedFunctionId)) return fail('UNSUPPORTED_FUNCTION','Function is not allowlisted.');
  if (!plotSchema(input)) return fail('INVALID_SCHEMA','Input does not conform to exact pinned plot schema.');

  const allowedKeys = new Set([
    'contract_id',
    'schema_version',
    'epistemic_label',
    'plot_mode',
    'chart_type',
    'function_id',
    'domain',
    'parameters',
    'sampling_count',
    'declarative_points',
    'x_axis',
    'y_axis',
    'series_label'
  ]);
  for (const k of Object.keys(input)) {
    if (!allowedKeys.has(k)) {
      return fail('ADDITIONAL_PROPERTY', `Unexpected property "${k}" on PlotSpec.`);
    }
  }

  if (input.contract_id !== 'visualization.plot-spec.v0.1') {
    return fail('INVALID_CONTRACT_ID', 'contract_id must be visualization.plot-spec.v0.1.');
  }
  if (input.schema_version !== '0.1.0') {
    return fail('INVALID_SCHEMA_VERSION', 'schema_version must be 0.1.0.');
  }
  if (input.epistemic_label !== 'SYNTHETIC_EDUCATIONAL') {
    return fail('INVALID_EPISTEMIC_LABEL', 'epistemic_label must be SYNTHETIC_EDUCATIONAL.');
  }
  if (!CHART_TYPES.has(input.chart_type as ChartType)) {
    return fail('INVALID_CHART_TYPE', `Unsupported chart_type: ${String(input.chart_type)}`);
  }

  const validateAxis = (axis: unknown, name: string): string | null => {
    if (!isPlainObject(axis)) return `${name} must be an object.`;
    const keys = Object.keys(axis);
    if (keys.length !== 2 || !('label' in axis) || !('unit' in axis)) {
      return `${name} must have exact properties label and unit.`;
    }
    if (typeof axis.label !== 'string' || axis.label.length < 1 || axis.label.length > 80) {
      return `${name}.label must be 1..80 chars.`;
    }
    if (typeof axis.unit !== 'string' || axis.unit.length > 32) {
      return `${name}.unit must be 0..32 chars.`;
    }
    return null;
  };
  const xErr = validateAxis(input.x_axis, 'x_axis');
  if (xErr) return fail('INVALID_AXIS', xErr);
  const yErr = validateAxis(input.y_axis, 'y_axis');
  if (yErr) return fail('INVALID_AXIS', yErr);

  if (typeof input.series_label !== 'string' || input.series_label.length < 1 || input.series_label.length > 80) {
    return fail('INVALID_SERIES_LABEL', 'series_label must be 1..80 chars.');
  }

  if (input.plot_mode === 'allowlisted_function') {
    if ('declarative_points' in input) {
      return fail('MIXED_PLOT_MODES', 'allowlisted_function mode must not include declarative_points.');
    }
    if (input.chart_type !== 'line' && input.chart_type !== 'scatter') {
      return fail('INVALID_CHART_TYPE', 'allowlisted_function only supports line or scatter chart_type.');
    }
    if (!ALLOWLISTED_FUNCTIONS.has(input.function_id as AllowlistedFunctionId)) {
      return fail('UNSUPPORTED_FUNCTION', `Function "${String(input.function_id)}" is not in allowlist [linear, quadratic, sin, cos].`);
    }
    if (!isPlainObject(input.domain)) {
      return fail('INVALID_DOMAIN', 'domain must be an object with x_min and x_max.');
    }
    const domKeys = Object.keys(input.domain);
    if (domKeys.length !== 2 || !('x_min' in input.domain) || !('x_max' in input.domain)) {
      return fail('INVALID_DOMAIN', 'domain must contain exactly x_min and x_max.');
    }
    const { x_min, x_max } = input.domain;
    if (!isFiniteNumber(x_min) || !isFiniteNumber(x_max)) {
      return fail('INVALID_DOMAIN', 'domain endpoints must be finite numbers.');
    }
    if (x_min < LIMITS.DOMAIN_MIN || x_min > LIMITS.DOMAIN_MAX || x_max < LIMITS.DOMAIN_MIN || x_max > LIMITS.DOMAIN_MAX) {
      return fail('DOMAIN_OUT_OF_BOUNDS', `domain endpoints must be within [${LIMITS.DOMAIN_MIN}, ${LIMITS.DOMAIN_MAX}].`);
    }
    if (!(x_min < x_max)) {
      return fail('NON_INCREASING_DOMAIN', 'domain.x_min must be strictly less than domain.x_max.');
    }
    if (
      !Number.isInteger(input.sampling_count) ||
      (input.sampling_count as number) < LIMITS.MIN_FUNCTION_SAMPLES ||
      (input.sampling_count as number) > LIMITS.MAX_FUNCTION_SAMPLES
    ) {
      return fail('INVALID_SAMPLING_COUNT', `sampling_count must be an integer in [${LIMITS.MIN_FUNCTION_SAMPLES}, ${LIMITS.MAX_FUNCTION_SAMPLES}].`);
    }

    if (!isPlainObject(input.parameters)) {
      return fail('INVALID_PARAMETERS', 'parameters must be an object.');
    }
    const requiredParams: Record<AllowlistedFunctionId, string[]> = {
      linear: ['a', 'b'],
      quadratic: ['a', 'b', 'c'],
      sin: ['amplitude', 'frequency', 'phase', 'offset'],
      cos: ['amplitude', 'frequency', 'phase', 'offset']
    };
    const params = input.parameters;
    const expected = requiredParams[input.function_id as AllowlistedFunctionId];
    const actualKeys = Object.keys(params);
    if (actualKeys.length !== expected.length || expected.some((k) => !(k in params))) {
      return fail('INVALID_PARAMETERS', `Function ${input.function_id} requires exact parameters [${expected.join(', ')}].`);
    }
    for (const k of expected) {
      const val = input.parameters[k];
      if (!isFiniteNumber(val) || val < LIMITS.PARAM_MIN || val > LIMITS.PARAM_MAX) {
        return fail('PARAMETER_OUT_OF_BOUNDS', `Parameter "${k}" must be finite within [${LIMITS.PARAM_MIN}, ${LIMITS.PARAM_MAX}].`);
      }
    }
    return { ok: true, diagnostics: [] };
  }

  if (input.plot_mode === 'declarative_samples') {
    for (const forbidden of ['function_id', 'domain', 'parameters', 'sampling_count']) {
      if (forbidden in input) {
        return fail('MIXED_PLOT_MODES', `declarative_samples mode must not include "${forbidden}".`);
      }
    }
    if (!Array.isArray(input.declarative_points)) {
      return fail('INVALID_POINTS', 'declarative_points must be an array.');
    }
    const pts = input.declarative_points;
    if (pts.length < LIMITS.MIN_DECLARATIVE_POINTS || pts.length > LIMITS.MAX_DECLARATIVE_POINTS) {
      return fail('POINTS_OUT_OF_BOUNDS', `declarative_points count must be in [${LIMITS.MIN_DECLARATIVE_POINTS}, ${LIMITS.MAX_DECLARATIVE_POINTS}].`);
    }
    const seenPairs = new Set<string>();
    let prevX: number | null = null;
    const mustAscend = ORDERED_X_CHARTS.has(input.chart_type as ChartType);

    for (const pt of pts) {
      if (!isPlainObject(pt)) return fail('INVALID_POINT', 'Each declarative point must be an object.');
      const keys = Object.keys(pt);
      if (keys.length !== 2 || !('x' in pt) || !('y' in pt)) {
        return fail('INVALID_POINT', 'Each declarative point must contain exact keys x and y.');
      }
      if (!isFiniteNumber(pt.x) || pt.x < LIMITS.COORD_MIN || pt.x > LIMITS.COORD_MAX) {
        return fail('POINT_OUT_OF_BOUNDS', `Point x must be finite within [${LIMITS.COORD_MIN}, ${LIMITS.COORD_MAX}].`);
      }
      if (pt.y !== null && (!isFiniteNumber(pt.y) || pt.y < LIMITS.COORD_MIN || pt.y > LIMITS.COORD_MAX)) {
        return fail('POINT_OUT_OF_BOUNDS', `Point y must be null or finite within [${LIMITS.COORD_MIN}, ${LIMITS.COORD_MAX}].`);
      }
      const pairKey = `${pt.x}|${pt.y}`;
      if (seenPairs.has(pairKey)) {
        return fail('DUPLICATE_POINT', `Duplicate declarative point (${pt.x}, ${String(pt.y)}).`);
      }
      seenPairs.add(pairKey);
      if (mustAscend && prevX !== null && !(prevX < pt.x)) {
        return fail('NON_ASCENDING_X', `chart_type "${input.chart_type}" requires strictly ascending x values.`);
      }
      prevX = pt.x;
    }
    return { ok: true, diagnostics: [] };
  }

  return fail('INVALID_PLOT_MODE', `Unsupported plot_mode: ${String(input.plot_mode)}`);
}

export function validateRenderResult(result: unknown, inputSpec: GraphViewSpec | PlotSpec, proof?:GraphQuerySpec): ValidationOutcome {
  const fail=(code:string,message:string):ValidationOutcome=>({ok:false,diagnostics:[{code,message}]});
  try {
    canonicalJson(result);
    if(!renderSchema(result))return fail('INVALID_RENDER_SCHEMA','Result does not conform to exact pinned render schema.');
    const expected='producer_result' in inputSpec?renderGraphView(inputSpec,proof).result:renderPlotSpec(inputSpec).result;
    if(canonicalJson(result)!==canonicalJson(expected))
      return fail('RENDER_RESULT_MISMATCH','Result differs from deterministic render: input identity, producer, geometry identity, status, provenance or accessible rows.');
    return {ok:true,diagnostics:[]};
  } catch { return fail('INVALID_RENDER_SCHEMA','Result/input is not bounded plain JSON.'); }
}
