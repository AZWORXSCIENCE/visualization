// Verification replay of the exact, immutable Mission 10 snapshot. No live API
// or external network. The upstream Python producer remains authoritative;
// digest parity is checked against independently produced query vectors.
import { PINNED_SNAPSHOT_SHA256, type GraphQuerySpec, type ProducerQueryResult, type SourceRef, type NodeOwnership, type ProducerEdge, type ProducerStatus, type ProducerTruncation } from './contracts.js';
import { digestCanonicalObject, parseStrictJson, sha256Utf8 } from './canonical.js';
import { snapshotRaw, proposalRaw } from './generated/pins.js';
import { querySchema, producerSchema } from './generated/schema.js';
export interface Snapshot {
  snapshot_sha256: string;
  snapshot_id: string;
  nodes: (NodeOwnership & {concept_version?: string})[];
  edges: ProducerEdge[];
  source_refs: (SourceRef & {raw_sha256?:string; manifest_variant?:string})[];
  topological_order: string[];
  [key: string]: unknown;
}
const RAW_SNAPSHOT_SHA='4d44c897b7fa207f9b8e656078634713aa57f2cde872ef89b89c0c29aa1ed6a2';
const snapshot=parseStrictJson(snapshotRaw) as Snapshot;
const {snapshot_sha256,...content}=snapshot;
const integrity=sha256Utf8(snapshotRaw)===RAW_SNAPSHOT_SHA &&
  snapshot_sha256===PINNED_SNAPSHOT_SHA256 && digestCanonicalObject(content)===PINNED_SNAPSHOT_SHA256;
export const actualContractDigest=()=>sha256Utf8(proposalRaw);
export function pinnedSnapshotValid(): boolean { return integrity; }
export function getPinnedSnapshot(): Snapshot {
  if(!integrity) throw Error('PINNED_SNAPSHOT_INTEGRITY');
  return JSON.parse(snapshotRaw) as Snapshot;
}
export function isProducerSchemaValid(value:unknown):value is ProducerQueryResult {
  try { digestCanonicalObject(value);return Boolean(producerSchema(value)); } catch {return false;}
}
export function isQuerySchemaValid(value:unknown):value is GraphQuerySpec {
  try{digestCanonicalObject(value);return Boolean(querySchema(value));}catch{return false;}
}
export function replayPinnedQuery(q: GraphQuerySpec): ProducerQueryResult {
  if(!integrity) throw Error('PINNED_SNAPSHOT_INTEGRITY');
  if(!isQuerySchemaValid(q) || ('include_target' in q && q.operation!=='learning_order')) throw Error('INVALID_INPUT');
  if(q.snapshot_sha256!==PINNED_SNAPSHOT_SHA256) throw Error('SNAPSHOT_MISMATCH');
  return replayLocalQuery(snapshot,q);
}
// Shared deterministic replay for clearly labeled local fixtures; trust is only
// conferred by verifyPinnedProducerResult against its private immutable snapshot.
export function replayLocalQuery(snapshot:Snapshot,q:GraphQuerySpec):ProducerQueryResult {
  if(!isQuerySchemaValid(q)||('include_target' in q && q.operation!=='learning_order')) throw Error('INVALID_INPUT');
  if(q.snapshot_sha256!==snapshot.snapshot_sha256) throw Error('SNAPSHOT_MISMATCH');
  const {operation:op,concept_id:cid,max_depth:depth,max_results:limit}=q;
  const nodes=new Map(snapshot.nodes.map(n=>[n.concept_id,n]));
  let ids:string[]=[];let edges:ProducerEdge[]=[];let source_refs:SourceRef[]=[];let ownership:NodeOwnership[]=[];
  let status:ProducerStatus='OK', reason:ProducerTruncation='NONE',visited=0,total:number|null=null;
  const errors:ProducerQueryResult['diagnostics']['errors']=[];
  if(cid!==null&&!nodes.has(cid)) {
    status='UNKNOWN_CONCEPT';errors.push({code:'CONCEPT_NOT_FOUND',message:'Unknown concept identifier',field_path:'concept_id'});
  } else {
    const adj=new Map<string,Set<string>>();
    for(const e of snapshot.edges) {
      const a=op==='dependents'?e.prerequisite_id:e.dependent_id;
      const b=op==='dependents'?e.dependent_id:e.prerequisite_id;
      if(!adj.has(a))adj.set(a,new Set());
      adj.get(a)!.add(b);
    }
    let matches:string[]=[];let depthcut=false;
    if(op==='get_node') {matches=[cid!];visited=1;}
    else if(op==='learning_order'&&cid===null){matches=[...snapshot.topological_order];visited=matches.length;}
    else {
      const target=cid!;
      const dist=new Map([[target,0]]),queue=[target];
      for(let i=0;i<queue.length;i++){
        const a=queue[i]!,d=dist.get(a)!;
        if(d>=depth)continue;
        for(const b of [...(adj.get(a)??[])].sort())if(!dist.has(b)){dist.set(b,d+1);queue.push(b);}
      }
      depthcut=[...dist].some(([a,d])=>d===depth&&[...(adj.get(a)??[])].some(b=>!dist.has(b)));
      visited=dist.size;
      const subset=new Set(dist.keys());subset.delete(target);
      if(op==='learning_order'){
        if(q.include_target===true)subset.add(target);
        matches=snapshot.topological_order.filter(n=>subset.has(n));
      }else matches=[...subset].sort((a,b)=>dist.get(a)!-dist.get(b)!||(a<b?-1:a>b?1:0));
    }
    const resultcut=matches.length>limit;
    ids=matches.slice(0,limit);total=depthcut?null:matches.length;
    if(depthcut||resultcut){
      status='OK_TRUNCATED';reason=depthcut&&resultcut?'BOTH_LIMITS_REACHED':depthcut?'MAX_DEPTH_REACHED':'MAX_RESULTS_REACHED';
    }else status=ids.length?'OK':'OK_EMPTY';
    const selected=new Set(ids);
    if(ids.length&&cid!==null)selected.add(cid);
    if(op!=='get_node')edges=snapshot.edges.filter(e=>selected.has(e.prerequisite_id)&&selected.has(e.dependent_id));
    ownership=[...selected].sort().map(n=>{const item=nodes.get(n)!;return {concept_id:item.concept_id,owning_repository:item.owning_repository,owning_source_ref:item.owning_source_ref};});
    const used=new Set([...ownership.map(n=>n.owning_source_ref),...edges.flatMap(e=>(e.declaration_refs??[]).map(r=>r.source_ref_id))]);
    source_refs=snapshot.source_refs.filter(r=>used.has(r.source_ref_id)).map(r=>({source_ref_id:r.source_ref_id,repository:r.repository,revision:r.revision,path:r.path,git_blob_sha:r.git_blob_sha}));
  }
  const out:ProducerQueryResult={contract_id:'knowledge-graph.query-result.v0.1',schema_version:'0.1.0',snapshot_sha256:snapshot.snapshot_sha256,query_digest:digestCanonicalObject(q),operation:op,status,ordered_concept_ids:ids,edges,provenance:{snapshot_id:snapshot.snapshot_id,edge_direction:'prerequisite_to_dependent',validation_level:'L0',license:'NOASSERTION',source_refs,node_ownership:ownership},truncated:status==='OK_TRUNCATED',diagnostics:{truncation_reason:reason,max_depth_applied:depth,max_results_applied:limit,nodes_visited:visited,total_unbounded_matches:total,errors}};
  if(!isProducerSchemaValid(out))throw Error('REPLAY_SCHEMA_MISMATCH');
  return JSON.parse(JSON.stringify(out)) as ProducerQueryResult;
}
export const FULL_PINNED_QUERY: Readonly<GraphQuerySpec> = Object.freeze({contract_id:'knowledge-graph.query-spec.v0.1',schema_version:'0.1.0',snapshot_sha256:PINNED_SNAPSHOT_SHA256,operation:'learning_order',concept_id:null,max_depth:64,max_results:1000});
// Cache only expected digests computed from the private immutable pinned snapshot.
// Never cache a caller's result or skip canonicalization/schema validation.
const proofDigests = new Map<string,string>();
export function verifyPinnedProducerResult(value:unknown,proof:GraphQuerySpec=FULL_PINNED_QUERY):boolean {
  try {
    const actual = digestCanonicalObject(value);
    if(!producerSchema(value)) return false;
    const key = digestCanonicalObject(proof);
    let expected = proofDigests.get(key);
    if(expected===undefined) {
      expected = digestCanonicalObject(replayPinnedQuery(proof));
      if(proofDigests.size>=64) proofDigests.delete(proofDigests.keys().next().value!);
      proofDigests.set(key,expected);
    }
    return actual===expected;
  } catch{return false;}
}
