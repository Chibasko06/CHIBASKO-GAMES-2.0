import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

/** Lectures anonymes seulement : aucun lancement ni appel de mutation. */
export async function cloudflareSmoke(origin='http://127.0.0.1:8787',fetcher=fetch,log=console.log){
 const base=new URL(origin)
 assert.ok(base.protocol==='https:'||(base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname)),'HTTPS obligatoire hors environnement local')
 assert.ok(!base.username&&!base.password&&!base.search&&!base.hash&&base.pathname==='/','Fournir uniquement une origine')
 const publicSite=['chibaskogames.fr','www.chibaskogames.fr'].includes(base.hostname)
 const get=path=>fetcher(new URL(path,base),{redirect:'manual'})
 let gamePath
 for(const path of ['/','/games','/login','/register','/dashboard','/favorites','/publier-un-jeu','/faq','/robots.txt','/sitemap.xml','/manifest.webmanifest','/chibaskogames-logo.png']){
  const response=await get(path)
  assert.equal(response.status,200,path+' (Cloudflare Access doit être vérifié séparément, sans contournement)')
  if(!publicSite)assert.match(response.headers.get('x-robots-tag')??'',/noindex/,path)
  const body=await response.text()
  if(path==='/robots.txt'){
   if(publicSite){assert.match(body,/Allow: \//);assert.doesNotMatch(body,/^Disallow: \/\s*$/m)}
   else assert.equal(body,'User-agent: *\nDisallow: /\n')
  }
  if(path==='/')assert.match(body,/rel="canonical" href="https:\/\/chibaskogames.fr"/)
  if(path==='/sitemap.xml')assert.match(body,/https:\/\/chibaskogames.fr/)
  if(path==='/games'){
   assert.ok(!body.includes('/_next/image?'),'Images compatibles Cloudflare')
   gamePath=body.match(/href="(\/games\/[^"?]+)"/)?.[1]
  }
  log('PASS '+path)
 }
 if(gamePath){assert.equal((await get(gamePath)).status,200,'Fiche publique')}
 else log('INFO catalogue vide : aucune fiche publique à vérifier')
 for(const path of ['/admin','/admin/messagerie','/admin/game-builds','/diagnostics/game-storage']){
  const response=await get(path)
  assert.equal(response.status,307,path)
  const location=new URL(response.headers.get('location'),base)
  assert.equal(location.origin,base.origin,path);assert.equal(location.pathname,'/login',path)
  assert.match(response.headers.get('cache-control')??'',/no-store/,path)
  assert.match(response.headers.get('x-robots-tag')??'',/noindex/,path)
  log('PASS accès anonyme refusé : '+path)
 }
 const status=await get('/api/admin/status');assert.equal(status.status,401);assert.deepEqual(await status.json(),{isAdmin:false});assert.match(status.headers.get('cache-control')??'',/no-store/)
 for(const path of ['/api/admin/game-submissions','/api/admin/games']){
  const response=await get(path);assert.equal(response.status,401,path);assert.match(response.headers.get('cache-control')??'',/no-store/,path)
  log('PASS API privée : '+path)
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await cloudflareSmoke(process.argv[2])
