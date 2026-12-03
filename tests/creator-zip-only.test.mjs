import test from 'node:test'
import assert from 'node:assert/strict'
import {developerSubmissionRequest} from '../lib/server/developerSubmissions.ts'
import {developerDraftRequest} from '../lib/server/developerDrafts.ts'
import {developerUploadRequest} from '../lib/server/developerUploads.ts'
import {requireZipSubmission} from '../lib/game-distribution/creator-publication.ts'

const id='ad030000-0000-4000-8000-000000000001'
const request=(body,multipart=false)=>{
 const headers={Origin:'https://portal.test'}
 if(!multipart){headers['Content-Type']='application/json';body=JSON.stringify(body)}else{const data=new FormData();data.set('metadata',JSON.stringify(body));body=data}
 return new Request('https://portal.test/api/developer/submissions',{method:'POST',headers,body})
}
test('all creator write entrypoints explicitly reject URL payloads; presentation websites stay valid',async()=>{
 const deps={authenticate:async()=>id,enabled:()=>true,db:()=>({call(){assert.fail('no write')}}),service:()=>({create(){assert.fail('no upload')}}),log(){}}
 for(const body of [{hosting:'external'},{type:'url'},{url:'https://play.example.com'},{demo_url:'https://play.example.com'},{externalUrl:'https://play.example.com'}]){
  for(const operation of ['games','submissions'])for(const multipart of [false,true]){
   // games only accepts JSON; multipart game registration has no external path.
   if(operation==='games'&&multipart)continue
   const response=await developerSubmissionRequest(request(body,multipart),operation,deps)
   assert.equal(response.status,410);assert.equal((await response.json()).error.code,'zip_required')
  }
  assert.equal((await developerDraftRequest(request({...body,gameId:id,action:'save'}),deps)).status,410)
  assert.equal((await developerUploadRequest(request(body),'create',id,deps)).status,410)
 }
 assert.doesNotThrow(()=>requireZipSubmission({website:'https://studio.example.com',version:'1.0.0',integration:{mode:'classic'}}))
 assert.doesNotThrow(()=>requireZipSubmission({integration:{mode:'sdk'}}))
})
test('historical URL listing stays owner scoped and never calls the submission RPC',async()=>{
 const row={id,gameId:id,url:'https://play.example.com/old',status:'reviewing',action:'correction'},calls=[]
 const response=await developerSubmissionRequest(new Request('https://portal.test/api/developer/submissions/external'),'external',{
  authenticate:async()=>id,enabled:()=>false,db:()=>({call:async(name,args)=>{calls.push({name,args});return [row]}})
 })
 assert.equal(response.status,200);assert.deepEqual((await response.json()).data,[row]);assert.deepEqual(calls,[{name:'distribution_developer_external',args:{p_actor:id,p_offset:0}}])
})
