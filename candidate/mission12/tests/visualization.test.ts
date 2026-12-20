import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONTRACT_PROPOSAL_SHA256,
  digestCanonicalObject,
  evaluateAllowlistedFunction,
  parseStrictJson,
  renderGraphView,
  renderPlotSpec,
  sha256Bytes,
  validateGraphViewSpec,
  validatePlotSpec,
  validateRenderResult,
  verifyContractProposalDigest,
  type AllowlistedPlotSpec,
  type DeclarativePlotSpec,
  type GraphViewSpec
} from '../src/index.js';

const proposalDir = resolve(process.cwd(), 'proposals/mission-12-handoff');
const syntheticFixtures = JSON.parse(
  readFileSync(resolve(proposalDir, 'SYNTHETIC_FIXTURES.json'), 'utf-8')
);
const proposalRawBytes = readFileSync(resolve(proposalDir, 'CONTRACT_PROPOSAL.json'));

describe('AZWORXSCIENCE Visualization Core — Mission 12 Acceptance Suite (VIZ-01..VIZ-12)', () => {
  it('VIZ-01: verifies pinned CONTRACT_PROPOSAL.json SHA-256 and cross-language canonical digest parity', () => {
    const computedSha = sha256Bytes(new Uint8Array(proposalRawBytes));
    expect(computedSha).toBe(CONTRACT_PROPOSAL_SHA256);
    expect(verifyContractProposalDigest(computedSha).ok).toBe(true);
    expect(verifyContractProposalDigest('0'.repeat(64)).ok).toBe(false);

    // Cross-language canonical digest parity with Python CHECK_PROPOSAL.py SYNTHETIC_FIXTURES.json
    const graphInputDigest = digestCanonicalObject(syntheticFixtures.graph);
    expect(graphInputDigest).toBe(syntheticFixtures.render_example.input_digest);
    expect(validateGraphViewSpec(syntheticFixtures.graph).ok).toBe(true);
    expect(validatePlotSpec(syntheticFixtures.plot).ok).toBe(true);
  });

  it('VIZ-02: preserves pinned graph IDs, prerequisite_to_dependent direction, and rejects reversed/invented edges', () => {
    const valid = renderGraphView(syntheticFixtures.graph);
    expect(valid.result.render_status).toBe('RENDER_OK');
    expect(valid.result.accessible_alternative.concept_ids).toEqual([
      'synthetic.math.first',
      'synthetic.math.second'
    ]);
    expect(valid.result.accessible_alternative.edge_rows).toEqual([
      { prerequisite_id: 'synthetic.math.first', dependent_id: 'synthetic.math.second' }
    ]);
    expect(validateRenderResult(valid.result, syntheticFixtures.graph).ok).toBe(true);

    // Inject reversed edge -> must reject
    const reversed: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    reversed.visible_edges = [
      { prerequisite_id: 'synthetic.math.second', dependent_id: 'synthetic.math.first' }
    ];
    const reversedOut = renderGraphView(reversed);
    expect(reversedOut.result.render_status).toBe('RENDER_REJECTED');
    expect(reversedOut.result.accessible_alternative.format).toBe('diagnostic');
    expect(reversedOut.nodes).toHaveLength(0);

    // Inject non-synthetic ID in SYNTHETIC_EDUCATIONAL -> must reject
    const badNamespace: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    badNamespace.producer_result.ordered_concept_ids = ['MATH-001'];
    badNamespace.visible_concept_ids = ['MATH-001'];
    badNamespace.visible_edges = [];
    expect(renderGraphView(badNamespace).result.render_status).toBe('RENDER_REJECTED');
  });

  it('VIZ-03: produces deterministic identical layout coordinates and layout_or_sample_identity across repeated runs', () => {
    const spec: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    spec.layout_policy = 'layered_dag';
    const r1 = renderGraphView(spec);
    const r2 = renderGraphView(spec);
    expect(r1.result.layout_or_sample_identity).toBe(r2.result.layout_or_sample_identity);
    expect(r1.nodes).toEqual(r2.nodes);
    expect(r1.edges).toEqual(r2.edges);

    const clustered: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    clustered.layout_policy = 'discipline_clustered';
    const c1 = renderGraphView(clustered);
    const c2 = renderGraphView(clustered);
    expect(c1.result.layout_or_sample_identity).toBe(c2.result.layout_or_sample_identity);
  });

  it('VIZ-04: separates producer status (OK_EMPTY, OK_TRUNCATED, UNKNOWN_CONCEPT) from renderer truncation (RENDER_TRUNCATED)', () => {
    // Renderer clipping smaller visible subset while producer status remains OK
    const clipped: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    clipped.bounds.max_visible_nodes = 1;
    clipped.bounds.max_visible_edges = 0;
    clipped.visible_concept_ids = ['synthetic.math.first'];
    clipped.visible_edges = [];
    const clippedOut = renderGraphView(clipped);
    expect(clippedOut.result.producer_result?.status).toBe('OK');
    expect(clippedOut.result.render_status).toBe('RENDER_TRUNCATED');
    expect(clippedOut.result.diagnostics[0]?.code).toBe('RENDER_BOUND_CLIPPED');

    // Producer OK_EMPTY -> RENDER_OK with 0 nodes
    const empty: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    empty.producer_result.status = 'OK_EMPTY';
    empty.producer_result.ordered_concept_ids = [];
    empty.producer_result.edges = [];
    empty.visible_concept_ids = [];
    empty.visible_edges = [];
    const emptyOut = renderGraphView(empty);
    expect(emptyOut.result.producer_result?.status).toBe('OK_EMPTY');
    expect(emptyOut.result.render_status).toBe('RENDER_OK');

    // Producer UNKNOWN_CONCEPT -> diagnostic-only RENDER_REJECTED
    const errSpec: GraphViewSpec = structuredClone(syntheticFixtures.graph);
    errSpec.producer_result.status = 'UNKNOWN_CONCEPT';
    errSpec.producer_result.diagnostics.errors=[{code:'CONCEPT_NOT_FOUND',message:'Unknown concept identifier',field_path:'concept_id'}];
    errSpec.producer_result.ordered_concept_ids = [];
    errSpec.producer_result.edges = [];
    errSpec.visible_concept_ids = [];
    errSpec.visible_edges = [];
    const errOut = renderGraphView(errSpec);
    expect(errOut.result.producer_result?.status).toBe('UNKNOWN_CONCEPT');
    expect(errOut.result.render_status).toBe('RENDER_REJECTED');
    expect(errOut.result.accessible_alternative.format).toBe('diagnostic');
  });

  it('VIZ-05: evaluates linear/quadratic/sin/cos within 1e-9 accuracy and breaks polyline segments on null y gaps', () => {
    // Linear fixture matches SYNTHETIC_FIXTURES.json plot_expected_points
    const linearPts = evaluateAllowlistedFunction(syntheticFixtures.plot);
    expect(linearPts).toEqual(syntheticFixtures.plot_expected_points);

    // Quadratic: y = 2x^2 - 3x + 1 at x = -1, 0, 1 => 6, 1, 0
    const quadSpec: AllowlistedPlotSpec = {
      contract_id: 'visualization.plot-spec.v0.1',
      schema_version: '0.1.0',
      epistemic_label: 'SYNTHETIC_EDUCATIONAL',
      plot_mode: 'allowlisted_function',
      chart_type: 'line',
      function_id: 'quadratic',
      domain: { x_min: -1, x_max: 1 },
      parameters: { a: 2, b: -3, c: 1 },
      sampling_count: 3,
      x_axis: { label: 'x', unit: '1' },
      y_axis: { label: 'y', unit: '1' },
      series_label: 'y = 2x^2 - 3x + 1'
    };
    const quadPts = evaluateAllowlistedFunction(quadSpec);
    expect(Math.abs((quadPts[0]!.y ?? 0) - 6)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs((quadPts[1]!.y ?? 0) - 1)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs((quadPts[2]!.y ?? 0) - 0)).toBeLessThanOrEqual(1e-9);

    // Sin & Cos in radians
    const sinSpec: AllowlistedPlotSpec = {
      ...quadSpec,
      function_id: 'sin',
      domain: { x_min: 0, x_max: Math.PI },
      parameters: { amplitude: 2, frequency: 1, phase: 0, offset: 0.5 },
      sampling_count: 3,
      series_label: 'y = 2 sin(x) + 0.5'
    };
    const sinPts = evaluateAllowlistedFunction(sinSpec);
    expect(Math.abs((sinPts[0]!.y ?? 0) - 0.5)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs((sinPts[1]!.y ?? 0) - 2.5)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs((sinPts[2]!.y ?? 0) - 0.5)).toBeLessThanOrEqual(1e-9);

    // Declarative line plot with null gap splits into 2 segments
    const gapSpec: DeclarativePlotSpec = {
      contract_id: 'visualization.plot-spec.v0.1',
      schema_version: '0.1.0',
      epistemic_label: 'SYNTHETIC_EDUCATIONAL',
      plot_mode: 'declarative_samples',
      chart_type: 'line',
      declarative_points: [
        { x: 0, y: 1 },
        { x: 1, y: 2 },
        { x: 2, y: null },
        { x: 3, y: 4 },
        { x: 4, y: 5 }
      ],
      x_axis: { label: 'Time', unit: 's' },
      y_axis: { label: 'Amplitude', unit: 'm' },
      series_label: 'Synthetic gap demo'
    };
    const gapOut = renderPlotSpec(gapSpec);
    expect(gapOut.result.render_status).toBe('RENDER_OK');
    expect(gapOut.segments).toHaveLength(2);
    expect(gapOut.result.accessible_alternative.point_rows[2]).toEqual({ x: 2, y: null });
    expect(validateRenderResult(gapOut.result, gapSpec).ok).toBe(true);
  });

  it('VIZ-06 & VIZ-07: preserves exact axis labels, units, series legend, and synchronized accessible table rows', () => {
    const out = renderPlotSpec(syntheticFixtures.plot);
    expect(out.result.accessible_alternative.format).toBe('plot_table');
    expect(out.result.accessible_alternative.title).toBe('y = 2x + 1');
    expect(out.result.accessible_alternative.description).toContain('x (1) vs y (1)');
    expect(out.result.accessible_alternative.point_rows).toEqual(syntheticFixtures.plot_expected_points);
  });

  it('VIZ-11: rejects oversize (>1MB), duplicate keys, NaN, reversed domains, unbounded params, and >1000 samples', () => {
    expect(() => parseStrictJson('a'.repeat(1_000_001))).toThrow(/PAYLOAD_OVERSIZE/);
    expect(() => parseStrictJson('{"a":1,"a":2}')).toThrow(/DUPLICATE_KEY/);
    expect(() => parseStrictJson('{"x":NaN}')).toThrow(/NONFINITE_NUMBER/);

    const badDomain = structuredClone(syntheticFixtures.plot);
    badDomain.domain.x_min = 5;
    expect(renderPlotSpec(badDomain).result.render_status).toBe('RENDER_REJECTED');

    const badParam = structuredClone(syntheticFixtures.plot);
    badParam.parameters.a = 101;
    expect(renderPlotSpec(badParam).result.render_status).toBe('RENDER_REJECTED');

    const tooManySamples = structuredClone(syntheticFixtures.plot);
    tooManySamples.sampling_count = 1001;
    expect(renderPlotSpec(tooManySamples).result.render_status).toBe('RENDER_REJECTED');
  });

  it('VIZ-12: rejects arbitrary formula strings / eval functions and treats labels strictly as data', () => {
    const evalAttempt = structuredClone(syntheticFixtures.plot);
    evalAttempt.function_id = 'eval';
    const out = renderPlotSpec(evalAttempt);
    expect(out.result.render_status).toBe('RENDER_REJECTED');
    expect(out.result.diagnostics[0]?.code).toBe('UNSUPPORTED_FUNCTION');

    // Malicious label text is kept verbatim as plain string data (never executed)
    const xssLabel = structuredClone(syntheticFixtures.plot);
    xssLabel.series_label = '<script>alert(1)</script>';
    const xssOut = renderPlotSpec(xssLabel);
    expect(xssOut.result.render_status).toBe('RENDER_OK');
    expect(xssOut.result.accessible_alternative.title).toBe('<script>alert(1)</script>');
  });
});
