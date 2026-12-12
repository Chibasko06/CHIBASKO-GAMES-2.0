import test from 'node:test'
import assert from 'node:assert/strict'
import {cloudflareSmoke} from '../scripts/cloudflare-smoke.mjs'

function fixture(publicSite){return async(url,init)=>{
 assert.equal(init.redirect,'manual');assert.equal(init.method,undefined)
 const path=url.pathname,headers={'X-Robots-Tag':'noindex, nofollow','Cache-Control':'private, no-store'}
 if(['/admin','/admin/messagerie','/admin/game-builds','/diagnostics/game-storage'].includes(path))return new Response(null,{status:307,headers:{...headers,Location:'/login?next='+encodeURIComponent(path)}})
 if(path==='/api/admin/status')return Response.json({isAdmin:false},{status:401,headers})
 if(path.startsWith('/api/'))return Response.json({error:'Connexion requise'},{status:401,headers})
 const body=path==='/robots.txt'?(publicSite?'User-agent: *\nAllow: /\nDisallow: /api/\n':'User-agent: *\nDisallow: /\n'):path==='/'?'<link rel="canonical" href="https://chibaskogames.fr">':path==='/sitemap.xml'?'https://chibaskogames.fr':''
 return new Response(body,{headers:publicSite?{}:headers})
}}
test('smoke distinct pour domaines publics et preview, uniquement en lecture',async()=>{
 await cloudflareSmoke('https://chibaskogames.fr',fixture(true),()=>{})
 await cloudflareSmoke('http://127.0.0.1:8787',fixture(false),()=>{})
 await assert.rejects(cloudflareSmoke('http://remote.test',()=>assert.fail()),/HTTPS/)
})
test('smoke refuse une régression publique du diagnostic ou un redirect Access non inspecté',async()=>{
 await assert.rejects(cloudflareSmoke('https://chibaskogames.fr',async(url,init)=>url.pathname==='/diagnostics/game-storage'?new Response('public'):fixture(true)(url,init),()=>{}))
 await assert.rejects(cloudflareSmoke('https://preview.workers.dev',async()=>new Response(null,{status:302,headers:{Location:'https://team.cloudflareaccess.com'}}),()=>{}))
})

test('smoke exige le contrat 401 de l’API de statut administrateur anonyme',async()=>{
 await assert.rejects(cloudflareSmoke('https://chibaskogames.fr',async(url,init)=>url.pathname==='/api/admin/status'?Response.json({isAdmin:false}):fixture(true)(url,init),()=>{}))
})
