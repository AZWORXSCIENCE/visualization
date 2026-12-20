import {
  DEFAULT_GOVERNANCE,
  RENDERER_VERSION,
  type DirectedEdge,
  type GraphRenderOutput,
  type GraphViewSpec,
  type GraphQuerySpec,
  type PositionedEdge,
  type PositionedNode,
  type RenderDiagnostic,
  type RenderResult
} from './contracts.js';
import { canonicalJson, digestCanonicalObject } from './canonical.js';
import { validateGraphViewSpec } from './validator.js';

const NODE_W = 196;
const NODE_H = 54;
const COL_GAP = 72;
const ROW_GAP = 32;
const PAD_X = 40;
const PAD_Y = 40;

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function makeRejectedGraph(
  rawInput: unknown,
  diagnostics: RenderDiagnostic[],
  proof?: GraphQuerySpec
): GraphRenderOutput {
  diagnostics=diagnostics.slice(0,32).map(d=>({code:d.code.slice(0,64),message:d.message.slice(0,500)}));
  let inputDigest: string;
  let safe: Record<string,unknown> | null = null;
  try {
    const json = canonicalJson(rawInput);
    inputDigest = digestCanonicalObject(rawInput);
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) safe = parsed;
  } catch {
    inputDigest = digestCanonicalObject({ error: 'UNSERIALIZABLE_INPUT' });
  }
  // Retain only independently verified producer bytes when the renderer alone
  // rejected the graph. Never access untrusted getters or echo forged metadata.
  const dataClass = safe?.data_class === 'PINNED_PRODUCER' ? 'PINNED_PRODUCER' : 'SYNTHETIC_EDUCATIONAL';
  let producerResult: GraphViewSpec['producer_result'] | null = null;
  if (safe?.data_class === 'PINNED_PRODUCER' || safe?.data_class === 'SYNTHETIC_EDUCATIONAL') {
    const neutral = {
      contract_id:'visualization.graph-view.v0.1', schema_version:'0.1.0',
      data_class:dataClass, producer_result:safe.producer_result,
      layout_policy:'layered_dag', edge_direction:'prerequisite_to_dependent',
      bounds:{max_visible_nodes:1,max_visible_edges:0}, visible_concept_ids:[],visible_edges:[]
    };
    if (validateGraphViewSpec(neutral,proof).ok) producerResult = neutral.producer_result as GraphViewSpec['producer_result'];
  }

  const result: RenderResult = {
    contract_id: 'visualization.render-result.v0.1',
    schema_version: '0.1.0',
    data_class: dataClass,
    input_digest: inputDigest,
    producer_result: producerResult,
    render_status: 'RENDER_REJECTED',
    renderer_version: RENDERER_VERSION,
    layout_or_sample_identity: digestCanonicalObject({ rejected: diagnostics }),
    accessible_alternative: {
      format: 'diagnostic',
      title: 'Graph render rejected',
      description: diagnostics.map((d) => `${d.code}: ${d.message}`).join(' | ').slice(0, 500),
      concept_ids: [],
      edge_rows: [],
      point_rows: []
    },
    provenance: DEFAULT_GOVERNANCE,
    diagnostics
  };

  return {
    result,
    nodes: [],
    edges: [],
    viewBox: { width: 640, height: 240 }
  };
}

/**
 * Deterministic, pure-TS DAG layout engine for visualization.graph-view.v0.1.
 * - Never mutates producer_result
 * - Preserves prerequisite_to_dependent edge direction
 * - Keeps producer and renderer statuses independent
 * - Zero randomness; tie-breaks strictly by code-point concept ID
 */
export function renderGraphView(spec: unknown, proof?: GraphQuerySpec): GraphRenderOutput {
  const validation = validateGraphViewSpec(spec,proof);
  if (!validation.ok) {
    return makeRejectedGraph(spec, validation.diagnostics, proof);
  }

  const validSpec = spec as GraphViewSpec;
  const producer = JSON.parse(canonicalJson(validSpec.producer_result)) as GraphViewSpec["producer_result"];
  const inputDigest = digestCanonicalObject(validSpec);

  // Producer error statuses must produce diagnostic-only output without false OK
  const isProducerError =
    producer.status !== 'OK' &&
    producer.status !== 'OK_EMPTY' &&
    producer.status !== 'OK_TRUNCATED';

  if (isProducerError) {
    const diag: RenderDiagnostic = {
      code: `PRODUCER_${producer.status}`,
      message: `Producer returned non-renderable status ${producer.status}; preserving diagnostic boundary.`
    };
    const result: RenderResult = {
      contract_id: 'visualization.render-result.v0.1',
      schema_version: '0.1.0',
      data_class: validSpec.data_class,
      input_digest: inputDigest,
      producer_result: producer,
      render_status: 'RENDER_REJECTED',
      renderer_version: RENDERER_VERSION,
      layout_or_sample_identity: digestCanonicalObject({ producer_status: producer.status }),
      accessible_alternative: {
        format: 'diagnostic',
        title: `Producer status: ${producer.status}`,
        description: diag.message,
        concept_ids: [],
        edge_rows: [],
        point_rows: []
      },
      provenance: DEFAULT_GOVERNANCE,
      diagnostics: [diag]
    };
    return {
      result,
      nodes: [],
      edges: [],
      viewBox: { width: 640, height: 240 }
    };
  }

  const ids = [...validSpec.visible_concept_ids];
  const edges: DirectedEdge[] = validSpec.visible_edges.map((e) => ({
    prerequisite_id: e.prerequisite_id,
    dependent_id: e.dependent_id
  }));

  const clipped =
    ids.length < producer.ordered_concept_ids.length ||
    edges.length < producer.edges.length;

  const renderStatus = clipped ? 'RENDER_TRUNCATED' : 'RENDER_OK';
  const diagnostics: RenderDiagnostic[] = [];
  if (clipped) {
    diagnostics.push({
      code: 'RENDER_BOUND_CLIPPED',
      message: `Displaying ${ids.length}/${producer.ordered_concept_ids.length} concepts and ${edges.length}/${producer.edges.length} edges within renderer bounds.`
    });
  }

  // Compute deterministic coordinates per layout_policy
  const positionedNodes: PositionedNode[] = [];
  const nodeMap = new Map<string, PositionedNode>();

  if (validSpec.layout_policy === 'learning_path_sequence') {
    // Strictly preserve producer sequence left-to-right
    ids.forEach((id, idx) => {
      const node: PositionedNode = {
        id,
        layer: idx,
        orderInLayer: 0,
        x: PAD_X + idx * (NODE_W + COL_GAP),
        y: PAD_Y + 40,
        width: NODE_W,
        height: NODE_H
      };
      positionedNodes.push(node);
      nodeMap.set(id, node);
    });
  } else if (validSpec.layout_policy === 'discipline_clustered') {
    // Group by discipline prefix (2nd segment of synthetic.<disc>.<slug> or 1st segment)
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const segs = id.split('.');
      const cluster = segs[0] === 'synthetic' && segs[1] ? segs[1] : segs[0] ?? 'other';
      const arr = groups.get(cluster) ?? [];
      arr.push(id);
      groups.set(cluster, arr);
    }
    const sortedClusters = [...groups.keys()].sort(compareCodePoint);
    sortedClusters.forEach((cluster, colIdx) => {
      const members = [...(groups.get(cluster) ?? [])].sort(compareCodePoint);
      members.forEach((id, rowIdx) => {
        const node: PositionedNode = {
          id,
          layer: colIdx,
          orderInLayer: rowIdx,
          x: PAD_X + colIdx * (NODE_W + COL_GAP),
          y: PAD_Y + rowIdx * (NODE_H + ROW_GAP),
          width: NODE_W,
          height: NODE_H
        };
        positionedNodes.push(node);
        nodeMap.set(id, node);
      });
    });
  } else {
    // layered_dag: longest-path topological layer assignment with deterministic ID tie-break
    const incoming = new Map<string, string[]>();
    for (const id of ids) incoming.set(id, []);
    for (const e of edges) {
      incoming.get(e.dependent_id)?.push(e.prerequisite_id);
    }
    const layerMemo = new Map<string, number>();
    const visiting = new Set<string>();

    const computeLayer = (id: string): number => {
      if (layerMemo.has(id)) return layerMemo.get(id)!;
      if (visiting.has(id)) return 0; // safety guard if upstream had cycle
      visiting.add(id);
      const preds = incoming.get(id) ?? [];
      let maxPred = -1;
      for (const p of preds) {
        const l = computeLayer(p);
        if (l > maxPred) maxPred = l;
      }
      visiting.delete(id);
      const layer = maxPred + 1;
      layerMemo.set(id, layer);
      return layer;
    };

    const byLayer = new Map<number, string[]>();
    for (const id of ids) {
      const layer = computeLayer(id);
      const list = byLayer.get(layer) ?? [];
      list.push(id);
      byLayer.set(layer, list);
    }

    const sortedLayers = [...byLayer.keys()].sort((a, b) => a - b);
    for (const layer of sortedLayers) {
      const members = [...(byLayer.get(layer) ?? [])].sort(compareCodePoint);
      members.forEach((id, rowIdx) => {
        const node: PositionedNode = {
          id,
          layer,
          orderInLayer: rowIdx,
          x: PAD_X + layer * (NODE_W + COL_GAP),
          y: PAD_Y + rowIdx * (NODE_H + ROW_GAP),
          width: NODE_W,
          height: NODE_H
        };
        positionedNodes.push(node);
        nodeMap.set(id, node);
      });
    }
  }

  // Preserve producer order in returned/DOM traversal without changing spatial layout.
  const indexById = new Map(ids.map((id,i)=>[id,i]));
  positionedNodes.sort((a,b)=>indexById.get(a.id)!-indexById.get(b.id)!);
  const positionedEdges: PositionedEdge[] = edges.map((e) => {
    const src = nodeMap.get(e.prerequisite_id)!;
    const dst = nodeMap.get(e.dependent_id)!;
    const x1 = src.x + src.width;
    const y1 = src.y + src.height / 2;
    const x2 = dst.x;
    const y2 = dst.y + dst.height / 2;
    const midX = (x1 + x2) / 2;
    const pathD = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
    return {
      prerequisite_id: e.prerequisite_id,
      dependent_id: e.dependent_id,
      x1,
      y1,
      x2,
      y2,
      pathD
    };
  });

  const maxX = positionedNodes.reduce((m, n) => Math.max(m, n.x + n.width), 560);
  const maxY = positionedNodes.reduce((m, n) => Math.max(m, n.y + n.height), 260);
  const viewBox = {
    width: Math.max(640, maxX + PAD_X),
    height: Math.max(300, maxY + PAD_Y)
  };

  const layoutIdentity = digestCanonicalObject({
    policy: validSpec.layout_policy,
    nodes: positionedNodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    edges: positionedEdges.map((e) => ({ p: e.prerequisite_id, d: e.dependent_id }))
  });

  const isLearningPath = validSpec.layout_policy === 'learning_path_sequence';
  const result: RenderResult = {
    contract_id: 'visualization.render-result.v0.1',
    schema_version: '0.1.0',
    data_class: validSpec.data_class,
    input_digest: inputDigest,
    producer_result: producer,
    render_status: renderStatus,
    renderer_version: RENDERER_VERSION,
    layout_or_sample_identity: layoutIdentity,
    accessible_alternative: {
      format: isLearningPath ? 'ordered_list' : 'graph_table',
      title: isLearningPath ? 'Ordered prerequisite sequence' : 'Directed concept graph table',
      description:
        ids.length === 0
          ? 'No concepts in visible graph view.'
          : `${ids.length} visible concepts and ${edges.length} directed prerequisite-to-dependent edges (${validSpec.data_class}).`,
      concept_ids: ids,
      edge_rows: edges,
      point_rows: []
    },
    provenance: DEFAULT_GOVERNANCE,
    diagnostics
  };

  return {
    result,
    nodes: positionedNodes,
    edges: positionedEdges,
    viewBox
  };
}
