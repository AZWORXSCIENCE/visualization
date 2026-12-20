from pathlib import Path
import json, zipfile, hashlib, copy
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
import sys
root=Path(__file__).resolve().parent
# Usage: python CHECK_PROPOSAL.py /path/to/exact-pinned-query-result.schema.json
producer_path=Path(sys.argv[1])
proposal=json.loads((root/'CONTRACT_PROPOSAL.json').read_text())
raw=producer_path.read_bytes()
assert hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()==proposal['producer_schema']['sha'], 'Upstream Git blob mismatch'
producer=json.loads(raw)
gov=proposal['governance']
snapshot='fd07a73557c00a6adc3dcb5a82a938a129caa99e6f51d9981f9509a6148c6abe'
graph,plot,render=[c['json_schema'] for c in proposal['contracts']]
registry=Registry().with_resource(producer['$id'],Resource.from_contents(producer))
for schema in (graph,plot,render):Draft202012Validator.check_schema(schema)
def validate(s,v): Draft202012Validator(s,registry=registry).validate(v)
def semantic_graph(v):
 validate(graph,v);p=v['producer_result']; ids=v['visible_concept_ids']; edges=v['visible_edges']
 assert len(ids)<=v['bounds']['max_visible_nodes'] and len(edges)<=v['bounds']['max_visible_edges']
 assert ids==[i for i in p['ordered_concept_ids'] if i in set(ids)],'producer ordering/subset changed'
 pairs={(e['prerequisite_id'],e['dependent_id']) for e in p['edges']}
 assert len({(e['prerequisite_id'],e['dependent_id']) for e in edges})==len(edges)
 assert all((e['prerequisite_id'],e['dependent_id']) in pairs and e['prerequisite_id'] in ids and e['dependent_id'] in ids and e['prerequisite_id']!=e['dependent_id'] for e in edges),'edge endpoints/direction'
 assert p['provenance']['validation_level']=='L0' and p['provenance']['license']=='NOASSERTION'
 if v['data_class']=='PINNED_PRODUCER':
  assert p['snapshot_sha256']==snapshot and p['query_digest'] is not None
  # Trust requires separately authenticated exact producer bytes; shape alone is insufficient.
 else: assert all(i.startswith('synthetic.') for i in p['ordered_concept_ids'])
def semantic_plot(v):
 validate(plot,v)
 if v['plot_mode']=='allowlisted_function': assert v['domain']['x_min']<v['domain']['x_max'], 'domain must increase'
 elif v['chart_type'] in ('line','histogram','discrete_sequence','synthetic_distribution'): assert all(a['x']<b['x'] for a,b in zip(v['declarative_points'],v['declarative_points'][1:])), 'ordered unique x'
def digest_obj(v):return hashlib.sha256(json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode('utf-8')).hexdigest()
def raw_validate(raw):
 if len(raw)>1000000: raise ValueError('oversize')
 def distinct(pairs):
  result={}
  for k,v in pairs:
   if k in result:raise ValueError('duplicate key')
   result[k]=v
  return result
 return json.loads(raw.decode('utf-8'),object_pairs_hook=distinct,parse_constant=lambda v: (_ for _ in ()).throw(ValueError('nonfinite')))
# Synthetic producer-shaped data only. No claim of actual project source material.
p=dict(contract_id='knowledge-graph.query-result.v0.1',schema_version='0.1.0',snapshot_sha256='0'*64,query_digest='1'*64,operation='learning_order',status='OK',ordered_concept_ids=['synthetic.math.first','synthetic.math.second'],edges=[dict(prerequisite_id='synthetic.math.first',dependent_id='synthetic.math.second',declaration_refs=[dict(source_ref_id='src:synthetic:'+'0'*40+':fixture.json',declaration_kind='explicit_edges')])],provenance=dict(snapshot_id='kg-snapshot.synthetic',edge_direction='prerequisite_to_dependent',validation_level='L0',license='NOASSERTION',source_refs=[dict(source_ref_id='src:synthetic:'+'0'*40+':fixture.json',repository='synthetic',revision='0'*40,path='fixture.json',git_blob_sha='0'*40)],node_ownership=[dict(concept_id=i,owning_repository='synthetic',owning_source_ref='src:synthetic:'+'0'*40+':fixture.json') for i in ['synthetic.math.first','synthetic.math.second']]),truncated=False,diagnostics=dict(truncation_reason='NONE',max_depth_applied=8,max_results_applied=96,nodes_visited=2,total_unbounded_matches=2,errors=[]))
g=dict(contract_id='visualization.graph-view.v0.1',schema_version='0.1.0',data_class='SYNTHETIC_EDUCATIONAL',producer_result=p,layout_policy='learning_path_sequence',edge_direction='prerequisite_to_dependent',bounds=dict(max_visible_nodes=2,max_visible_edges=1),visible_concept_ids=p['ordered_concept_ids'].copy(),visible_edges=[{k:e[k] for k in ['prerequisite_id','dependent_id']} for e in p['edges']])
q=dict(contract_id='visualization.plot-spec.v0.1',schema_version='0.1.0',epistemic_label='SYNTHETIC_EDUCATIONAL',plot_mode='allowlisted_function',chart_type='line',function_id='linear',domain=dict(x_min=-1,x_max=1),parameters=dict(a=2,b=1),sampling_count=3,x_axis=dict(label='x',unit='1'),y_axis=dict(label='y',unit='1'),series_label='y = 2x + 1')
r=dict(contract_id='visualization.render-result.v0.1',schema_version='0.1.0',data_class='SYNTHETIC_EDUCATIONAL',input_digest=digest_obj(g),producer_result=p,render_status='RENDER_OK',renderer_version='proposal-fixture-not-rendered',layout_or_sample_identity=digest_obj(g['visible_concept_ids']),accessible_alternative=dict(format='ordered_list',title='Synthetic prerequisite sequence',description='First precedes second; design fixture only',concept_ids=g['visible_concept_ids'],edge_rows=g['visible_edges'],point_rows=[]),provenance=gov,diagnostics=[])
def semantic_render(v,inp):
 validate(render,v)
 assert v['input_digest']==digest_obj(inp)
 a=v['accessible_alternative']
 if 'producer_result' in inp:
  assert v['producer_result']==inp['producer_result'] and v['data_class']==inp['data_class']
  if v['render_status'] in ('RENDER_OK','RENDER_TRUNCATED'):
   assert inp['producer_result']['status'] in ('OK','OK_EMPTY','OK_TRUNCATED')
   assert a['concept_ids']==inp['visible_concept_ids'] and a['edge_rows']==inp['visible_edges'] and not a['point_rows']
   clipped=len(inp['visible_concept_ids'])<len(inp['producer_result']['ordered_concept_ids']) or len(inp['visible_edges'])<len(inp['producer_result']['edges'])
   assert (v['render_status']=='RENDER_TRUNCATED')==clipped
 else:
  assert v['producer_result'] is None and v['data_class']=='SYNTHETIC_EDUCATIONAL'
  assert not a['concept_ids'] and not a['edge_rows']
  if inp['plot_mode']=='declarative_samples' and v['render_status']=='RENDER_OK':assert a['point_rows']==inp['declarative_points']
 if v['render_status'] in ('RENDER_REJECTED','RENDER_ERROR'):assert a['format']=='diagnostic' and not (a['concept_ids'] or a['edge_rows'] or a['point_rows']) and v['diagnostics']
checks=[]
def test(name,fn,expect=True):
 try:fn(); ok=True
 except Exception as e:
  if expect:raise RuntimeError(name) from e
  ok=False
 assert ok==expect,name
 checks.append(dict(name=name,status='PASS',expected='accept' if expect else 'reject'))
def mutate(v,fn):z=copy.deepcopy(v);fn(z);return z
test('valid graph schema + semantics',lambda:semantic_graph(g))
test('valid linear spec',lambda:semantic_plot(q))
test('valid illustrative result schema + identity',lambda:semantic_render(r,g))
for key in ['function_id','domain','parameters','sampling_count']:
 test('missing '+key,lambda key=key:semantic_plot(mutate(q,lambda z:z.pop(key))),False)
for name,fn in [('reversed domain',lambda z:z['domain'].update(x_min=2)),('unbounded parameter',lambda z:z['parameters'].update(a=1e100)),('extra parameter',lambda z:z['parameters'].update(c=2)),('unsupported function',lambda z:z.update(function_id='eval')),('mixed modes',lambda z:z.update(declarative_points=[{'x':0,'y':1}])),('too many samples',lambda z:z.update(sampling_count=1001))]:
 test(name,lambda fn=fn:semantic_plot(mutate(q,fn)),False)
for name,fn in [('duplicate ID',lambda z:z['visible_concept_ids'].append(z['visible_concept_ids'][0])),('reordered IDs',lambda z:z['visible_concept_ids'].reverse()),('unknown ID',lambda z:z['visible_concept_ids'].__setitem__(0,'synthetic.math.unknown')),('reversed edge',lambda z:z['visible_edges'][0].update(prerequisite_id=p['ordered_concept_ids'][1],dependent_id=p['ordered_concept_ids'][0])),('requested node bound',lambda z:z['bounds'].update(max_visible_nodes=1)),('requested edge bound',lambda z:z['bounds'].update(max_visible_edges=0)),('incorrect pinned class',lambda z:z.update(data_class='PINNED_PRODUCER'))]:
 test(name,lambda fn=fn:semantic_graph(mutate(g,fn)),False)
for name,fn in [('changed producer',lambda z:z['producer_result'].update(query_digest='2'*64)),('wrong input identity',lambda z:z.update(input_digest='3'*64)),('wrong text rows',lambda z:z['accessible_alternative'].update(concept_ids=[])),('invented render truncation',lambda z:z.update(render_status='RENDER_TRUNCATED'))]:
 test(name,lambda fn=fn:semantic_render(mutate(r,fn),g),False)
for name,raw in [('duplicate JSON key',b'{"x":1,"x":2}'),('nonfinite JSON',b'{"x":NaN}'),('oversize bytes',b' '*1000001)]:
 test(name,lambda raw=raw:raw_validate(raw),False)
test('strict JSON roundtrip',lambda:semantic_graph(raw_validate(json.dumps(g).encode())))

expected=json.loads((root/'PROPOSAL_CHECKS.json').read_text())['checks']
assert checks==expected
print(f"{len(checks)}/{len(expected)} local proposal checks passed; application acceptance NOT_RUN")
