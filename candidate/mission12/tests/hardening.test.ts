import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {parseStrictJson,canonicalJson,digestCanonicalObject,actualContractDigest,pinnedSnapshotValid,getPinnedSnapshot,replayPinnedQuery,FULL_PINNED_QUERY,renderGraphView,renderPlotSpec,validateRenderResult,validateGraphViewSpec,isProducerSchemaValid,verifyPinnedProducerResult,type GraphQuerySpec,type GraphViewSpec} from '../src/index.js';
const vectors=JSON.parse(readFileSync('fixtures/pinned-query-vectors.json','utf8')) as {query:GraphQuerySpec;result_sha256:string;status:string}[];
const g=JSON.parse(readFileSync('proposals/mission-12-handoff/SYNTHETIC_FIXTURES.json','utf8')).graph;
describe('Independent Mission 12 regressions',()=>{
 it('verifies actual immutable snapshot bytes and 16/96/188 structure',()=>{
   expect(actualContractDigest()).toBe('236f05221bb3128f785f775ad209d43485725948f69949eaad9cf0444c7b76be');
   expect(pinnedSnapshotValid()).toBe(true);
   const s=getPinnedSnapshot();expect([s.source_refs.length,s.nodes.length,s.edges.length]).toEqual([16,96,188]);
   s.nodes.length=0;expect(getPinnedSnapshot().nodes).toHaveLength(96);
 });
 it.each(vectors)('Python producer parity ($query.operation $query.concept_id d=$query.max_depth limit=$query.max_results)',({query,result_sha256,status})=>{
   const actual=replayPinnedQuery(query);expect(digestCanonicalObject(actual)).toBe(result_sha256);expect(actual.status).toBe(status);expect(isProducerSchemaValid(actual)).toBe(true);expect(verifyPinnedProducerResult(actual,query)).toBe(true);
 });
 it.each(['01','1.','-01','[01]','{"x":1.}','1e','1e999','[1,]','{"a":1,"a":2}','"\\ud800"','['.repeat(65)+']'.repeat(65)])('rejects non-JSON, nonfinite or unbounded input %s',(raw)=>expect(()=>parseStrictJson(raw)).toThrow());
 it('canonical JSON preserves literal strings, forbids accessor, unsafe integer and cycle',()=>{
   expect(parseStrictJson('{"unicode":"😀","number":-1.5e2}')).toEqual({unicode:'😀',number:-150});
   const o:any={};o.x=o;expect(()=>canonicalJson(o)).toThrow();
   expect(()=>canonicalJson({n:9007199254740992})).toThrow();
   expect(()=>canonicalJson({get x(){throw Error('must not invoke getter')}})).toThrow('JSON_ACCESSOR');
 });
 it('rejects missing required producer fields, forged SHA, false empty, duplicate provenance, wrong owner and synthetic relabel',()=>{
   for(const mutate of [(x:any)=>delete x.producer_result.diagnostics,(x:any)=>x.producer_result.query_digest='forged',(x:any)=>x.producer_result.status='OK_EMPTY',(x:any)=>x.producer_result.provenance.source_refs=[],(x:any)=>x.producer_result.provenance.node_ownership[0].owning_repository='wrong',(x:any)=>{x.data_class='PINNED_PRODUCER';x.producer_result.snapshot_sha256=FULL_PINNED_QUERY.snapshot_sha256;}]) {
    const x=structuredClone(g);mutate(x);expect(validateGraphViewSpec(x).ok).toBe(false);expect(renderGraphView(x).result.render_status).toBe('RENDER_REJECTED');
   }
 });
 it('renders actual full producer with exact query proof, rejects repackaged fake IDs and result mutation',()=>{
   const q={...FULL_PINNED_QUERY},p=replayPinnedQuery(q);
   const spec:GraphViewSpec={...g,data_class:'PINNED_PRODUCER',producer_result:p,bounds:{max_visible_nodes:250,max_visible_edges:600},visible_concept_ids:p.ordered_concept_ids,visible_edges:p.edges.map(e=>({prerequisite_id:e.prerequisite_id,dependent_id:e.dependent_id}))};
   const rendered=renderGraphView(spec,q);expect(rendered.result.render_status).toBe('RENDER_OK');expect(rendered.nodes).toHaveLength(96);expect(rendered.edges).toHaveLength(188);expect(rendered.nodes.map(n=>n.id)).toEqual(p.ordered_concept_ids);
   for(const layout_policy of ['discipline_clustered','learning_path_sequence'] as const){const other=renderGraphView({...spec,layout_policy},q);expect(other.nodes.map(n=>n.id)).toEqual(p.ordered_concept_ids);}
   expect(validateRenderResult(rendered.result,spec,q).ok).toBe(true);
   const tampered=structuredClone(rendered.result);tampered.accessible_alternative.concept_ids=[];expect(validateRenderResult(tampered,spec,q).ok).toBe(false);
   rendered.result.producer_result!.status='OK_EMPTY';expect(spec.producer_result.status).toBe('OK');expect(validateRenderResult(rendered.result,spec,q).ok).toBe(false);
   const fake=structuredClone(spec);fake.producer_result.query_digest='f'.repeat(64);expect(validateGraphViewSpec(fake,q).ok).toBe(false);
 });
 it('preserves verified producer on renderer rejection and never accesses malicious getters',()=>{
  const q={...FULL_PINNED_QUERY},p=replayPinnedQuery(q);
  const bad={...g,data_class:'PINNED_PRODUCER',producer_result:p,bounds:{max_visible_nodes:0,max_visible_edges:0},visible_concept_ids:[],visible_edges:[]};
  const rejected=renderGraphView(bad,q);
  expect(rejected.result.render_status).toBe('RENDER_REJECTED');
  expect(rejected.result.producer_result).toEqual(p);
  expect(rejected.nodes).toEqual([]);
  const forged=structuredClone(bad);forged.producer_result.query_digest='f'.repeat(64);
  expect(renderGraphView(forged,q).result.producer_result).toBeNull();
  const getter={get data_class(){throw Error('must not invoke getter')}};
  expect(renderGraphView(getter).result.render_status).toBe('RENDER_REJECTED');
 });
 it('checks bounded max plot samples, cosine numeric values and output schema error on out-of-bounds evaluated points',()=>{
   const base={contract_id:'visualization.plot-spec.v0.1',schema_version:'0.1.0',epistemic_label:'SYNTHETIC_EDUCATIONAL',plot_mode:'allowlisted_function',chart_type:'line',function_id:'cos',domain:{x_min:0,x_max:Math.PI},parameters:{amplitude:2,frequency:1,phase:0,offset:1},sampling_count:1000,x_axis:{label:'x',unit:'rad'},y_axis:{label:'y',unit:'1'},series_label:'cos'};
   const x=renderPlotSpec(base);expect(x.points).toHaveLength(1000);expect(x.points[0]!.y).toBe(3);expect(x.points[999]!.y).toBe(-1);
   const bad={...base,function_id:'quadratic',domain:{x_min:-100,x_max:100},parameters:{a:100,b:100,c:100}};
   expect(renderPlotSpec(bad).result.render_status).toBe('RENDER_REJECTED');
 });
});
