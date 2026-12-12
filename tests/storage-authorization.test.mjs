import test from 'node:test'
import assert from 'node:assert/strict'
import {issueStorageAuthorization,verifyStorageAuthorization} from '../lib/game-distribution/gateway/storage-authorization.ts'
import {createArtifactGateway} from '../lib/game-distribution/gateway/gateway.ts'

const secret='fixture-storage-diagnostic-secret-32-characters',origin='https://diagnostics.chibaskogames-play.fr',parent='https://portal.test'
test('autorisation limitée à cinq minutes, à cet hôte et aux portails autorisés',async()=>{
 const now=Date.now(),ticket=await issueStorageAuthorization(secret,origin,parent,now)
 assert.equal(await verifyStorageAuthorization(ticket,secret,origin,[parent],now),true)
 for(const [token,key,host,parents,time] of [
  [ticket,secret,origin,[parent],now+300000],
  [ticket,secret,origin,[parent],now-1000],
  [ticket,secret,origin,['https://other.test'],now],
  [ticket,secret,'https://game.chibaskogames-play.fr',[parent],now],
  [ticket,secret+'x',origin,[parent],now],
  [ticket.slice(0,-4)+'xxxx',secret,origin,[parent],now],
  [ticket,'',origin,[parent],now],
  ['x'.repeat(2049),secret,origin,[parent],now],
 ])assert.equal(await verifyStorageAuthorization(token,key,host,parents,time),false)
 await assert.rejects(issueStorageAuthorization('',origin,parent))
 assert.doesNotMatch(atob(ticket.split('.')[0].replaceAll('-','+').replaceAll('_','/')),/email|user_id|access_token/)
})
test('hôte fermé sans configuration et contrôle du cookie indépendant de l’autorisation',async()=>{
 const config={publicBase:'chibaskogames-play.fr',previewBase:'chibaskogames-play.fr',contentBase:'chibaskogames-play.fr',portalOrigins:[parent]}
 const forbidden=async()=>assert.fail('Pas de SQL ni de R2'),deps={db:{call:forbidden},storage:{head:forbidden,get:forbidden}}
 const ticket=await issueStorageAuthorization(secret,origin,parent)
 assert.equal((await createArtifactGateway(config,deps)(new Request(origin+'/?authorization='+ticket))).status,403)
 const gateway=createArtifactGateway({...config,storageDiagnosticSecret:secret},deps)
 const root=await gateway(new Request(origin+'/?authorization='+ticket));assert.equal(root.status,200)
 assert.match(root.headers.get('cache-control'),/no-store/);assert.match(root.headers.get('referrer-policy'),/no-referrer/)
 assert.equal(root.headers.get('access-control-allow-origin'),null)
 const cookie=root.headers.get('set-cookie').split(';')[0],value=cookie.split('=')[1]
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toString('hex')
 const check=(headers={})=>gateway(new Request(origin+'/check',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify({hash,phase:'read'})}))
 assert.equal((await check()).status,403)
 assert.equal((await check({Authorization:'Bearer '+ticket,Origin:parent})).status,403)
 const empty=await check({Authorization:'Bearer '+ticket});assert.deepEqual(await empty.json(),{cookie:false})
 const success=await check({Authorization:'Bearer '+ticket,Cookie:cookie});assert.deepEqual(await success.json(),{cookie:true})
 assert.match(success.headers.get('set-cookie'),/Max-Age=0/)
})
