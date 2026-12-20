import {
  DEFAULT_GOVERNANCE,
  RENDERER_VERSION,
  type AllowlistedPlotSpec,
  type LinearParams,
  type PlotRenderOutput,
  type PlotSegment,
  type PlotSpec,
  type Point2D,
  type QuadraticParams,
  type RenderDiagnostic,
  type RenderResult,
  type TrigParams
} from './contracts.js';
import { digestCanonicalObject } from './canonical.js';
import { validatePlotSpec } from './validator.js';

const VIEWBOX = {
  width: 720,
  height: 360,
  padLeft: 64,
  padRight: 28,
  padTop: 28,
  padBottom: 52
} as const;

export function evaluateAllowlistedFunction(spec: AllowlistedPlotSpec): Point2D[] {
  if (!validatePlotSpec(spec).ok) throw Error("INVALID_PLOT_SPEC");
  const { x_min, x_max } = spec.domain;
  const n = spec.sampling_count;
  const step = (x_max - x_min) / (n - 1);
  const points: Point2D[] = [];

  for (let i = 0; i < n; i++) {
    const x = i === n - 1 ? x_max : x_min + i * step;
    let y: number;
    switch (spec.function_id) {
      case 'linear': {
        const p = spec.parameters as LinearParams;
        y = p.a * x + p.b;
        break;
      }
      case 'quadratic': {
        const p = spec.parameters as QuadraticParams;
        y = p.a * x * x + p.b * x + p.c;
        break;
      }
      case 'sin': {
        const p = spec.parameters as TrigParams;
        y = p.amplitude * Math.sin(p.frequency * x + p.phase) + p.offset;
        break;
      }
      case 'cos': {
        const p = spec.parameters as TrigParams;
        y = p.amplitude * Math.cos(p.frequency * x + p.phase) + p.offset;
        break;
      }
    }
    if (!Number.isFinite(y) || Math.abs(y)>1_000_000) {
      throw new Error(`NONFINITE_EVALUATION: function produced non-finite value at x=${x}`);
    }
    // Normalize -0 to 0 for canonical consistency
    points.push({
      x: Object.is(x, -0) ? 0 : x,
      y: Object.is(y, -0) ? 0 : y
    });
  }

  return points;
}

function makeRejectedPlot(rawInput: unknown, diagnostics: RenderDiagnostic[]): PlotRenderOutput {
  diagnostics=diagnostics.slice(0,32).map(d=>({code:d.code.slice(0,64),message:d.message.slice(0,500)}));
  let inputDigest = '0'.repeat(64);
  try {
    inputDigest = digestCanonicalObject(rawInput);
  } catch {
    inputDigest = digestCanonicalObject({ error: 'UNSERIALIZABLE_PLOT_SPEC' });
  }
  const result: RenderResult = {
    contract_id: 'visualization.render-result.v0.1',
    schema_version: '0.1.0',
    data_class: 'SYNTHETIC_EDUCATIONAL',
    input_digest: inputDigest,
    producer_result: null,
    render_status: 'RENDER_REJECTED',
    renderer_version: RENDERER_VERSION,
    layout_or_sample_identity: digestCanonicalObject({ rejected: diagnostics }),
    accessible_alternative: {
      format: 'diagnostic',
      title: 'Plot render rejected',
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
    points: [],
    segments: [],
    scaledPoints: [],
    xDomain: [0, 1],
    yDomain: [0, 1],
    viewBox: { ...VIEWBOX }
  };
}

/**
 * Deterministic, bounded SVG plot engine for visualization.plot-spec.v0.1.
 * - Allowlisted fixed math functions only (zero eval / Function)
 * - Explicit null y-value gap handling (splits SVG polyline segments cleanly)
 * - Synchronized accessible_alternative.point_rows
 */
export function renderPlotSpec(spec: unknown): PlotRenderOutput {
  const validation = validatePlotSpec(spec);
  if (!validation.ok) {
    return makeRejectedPlot(spec, validation.diagnostics);
  }

  const validSpec = spec as PlotSpec;
  const inputDigest = digestCanonicalObject(validSpec);

  let points: Point2D[];
  try {
    points =
      validSpec.plot_mode === 'allowlisted_function'
        ? evaluateAllowlistedFunction(validSpec)
        : validSpec.declarative_points.map((pt) => ({ x: pt.x, y: pt.y }));
  } catch (err) {
    return makeRejectedPlot(spec, [
      {
        code: 'EVALUATION_ERROR',
        message: err instanceof Error ? err.message : 'Plot evaluation failed.'
      }
    ]);
  }

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y).filter((y): y is number => y !== null);

  let xMin = Math.min(...xs);
  let xMax = Math.max(...xs);
  if (validSpec.chart_type === "vector_2d") { xMin=Math.min(0,xMin); xMax=Math.max(0,xMax); }
  if (xMin === xMax) {
    xMin -= 1;
    xMax += 1;
  }

  let yMin = ys.length > 0 ? Math.min(...ys) : -1;
  let yMax = ys.length > 0 ? Math.max(...ys) : 1;
  if (validSpec.chart_type === "histogram" || validSpec.chart_type === "bar" || validSpec.chart_type === "vector_2d") { yMin = Math.min(0,yMin); yMax = Math.max(0,yMax); }
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  } else {
    const pad = (yMax - yMin) * 0.08;
    yMin -= pad;
    yMax += pad;
  }

  const plotW = VIEWBOX.width - VIEWBOX.padLeft - VIEWBOX.padRight;
  const plotH = VIEWBOX.height - VIEWBOX.padTop - VIEWBOX.padBottom;

  const scaleX = (x: number): number =>
    Number((VIEWBOX.padLeft + ((x - xMin) / (xMax - xMin)) * plotW).toFixed(3));
  const scaleY = (y: number): number =>
    Number((VIEWBOX.padTop + (1 - (y - yMin) / (yMax - yMin)) * plotH).toFixed(3));

  const scaledPoints = points.map((pt) => ({
    x: pt.x,
    y: pt.y,
    sx: scaleX(pt.x),
    sy: pt.y === null ? null : scaleY(pt.y)
  }));

  // Build contiguous polyline segments broken at null y gaps
  const segments: PlotSegment[] = [];
  let current: Array<{ x: number; y: number; sx: number; sy: number }> = [];
  for (const sp of scaledPoints) {
    if (sp.y === null || sp.sy === null) {
      if (current.length > 0) {
        segments.push({
          points: current,
          polyline: current.map((c) => `${c.sx},${c.sy}`).join(' ')
        });
        current = [];
      }
    } else {
      current.push({ x: sp.x, y: sp.y, sx: sp.sx, sy: sp.sy });
    }
  }
  if (current.length > 0) {
    segments.push({
      points: current,
      polyline: current.map((c) => `${c.sx},${c.sy}`).join(' ')
    });
  }

  const sampleIdentity = digestCanonicalObject(points);
  const gapCount = points.filter((p) => p.y === null).length;
  const unitNote = `${validSpec.x_axis.label} (${validSpec.x_axis.unit || '1'}) vs ${validSpec.y_axis.label} (${validSpec.y_axis.unit || '1'})`;

  const result: RenderResult = {
    contract_id: 'visualization.render-result.v0.1',
    schema_version: '0.1.0',
    data_class: 'SYNTHETIC_EDUCATIONAL',
    input_digest: inputDigest,
    producer_result: null,
    render_status: 'RENDER_OK',
    renderer_version: RENDERER_VERSION,
    layout_or_sample_identity: sampleIdentity,
    accessible_alternative: {
      format: 'plot_table',
      title: validSpec.series_label,
      description: `SYNTHETIC_EDUCATIONAL ${validSpec.chart_type} plot (${points.length} samples, ${gapCount} null gaps). Axes: ${unitNote}.`,
      concept_ids: [],
      edge_rows: [],
      point_rows: points
    },
    provenance: DEFAULT_GOVERNANCE,
    diagnostics: []
  };

  return {
    result,
    points,
    segments,
    scaledPoints,
    xDomain: [xMin, xMax],
    yDomain: [yMin, yMax],
    viewBox: { ...VIEWBOX }
  };
}
