import {test,beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {createElement,act} from 'react'
import {createRoot} from 'react-dom/client'
import {JSDOM} from 'jsdom'
import {AuthProvider,useAuth} from '../components/AuthProvider.tsx'
import AdminPage from '../app/admin/page.tsx'
import {ADMIN_CHECK_TIMEOUT_MS} from '../components/admin/useAdminAccess.ts'

let subscribers,statusCalls,mode,signals
const session=(id='admin',token='token-a')=>({user:{id},access_token:token})
beforeEach(t=>{
  subscribers=new Set();statusCalls=0;mode='allowed';signals=[]
  globalThis.__productSession=session();delete globalThis.__productNavigation
  delete globalThis.__productGetSession;delete globalThis.__productRestore
  globalThis.__productSubscribe=cb=>{
    subscribers.add(cb)
    return{data:{subscription:{unsubscribe(){subscribers.delete(cb)}}}}
  }
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    signals.push(init.signal)
    if(input==='/api/admin/status'){
      statusCalls++
      if(mode==='pending')return new Promise(()=>{})
      if(mode==='offline')throw Error('Network failure')
      return Response.json({isAdmin:mode==='allowed'},{status:mode==='denied'?403:mode==='expired'?401:200})
    }
    return Response.json({games:[],users:[],categories:[],faq:[],submissions:[]})
  })
})
const emit=async(event,next)=>{
  globalThis.__productSession=next
  await act(async()=>{for(const cb of subscribers)cb(event,next)})
}
const visible=async(state)=>{
  Object.defineProperty(document,'visibilityState',{configurable:true,value:state})
  await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')))
}
const panel=()=>document.querySelector('[data-admin-console]')
const mountedUsers=run=>mounted(run,AdminPage,'users')

test('la suppression administrative exige SUPPRIMER, protège le compte courant et bloque les doubles clics',async t=>{
 const original=globalThis.fetch,requests=[];let finish
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  if(String(input).startsWith('/api/admin/users?page='))return Response.json({users:[
   {id:'admin',username:'Administrateur',bio:null,avatar_url:null,email:'admin@example.test'},
   {id:'target',username:'Joueur cible',bio:null,avatar_url:null,email:'target@example.test'},
  ],total:2})
  if(input==='/api/admin/users/target'&&init.method==='DELETE'){
   requests.push(input);return new Promise(resolve=>{finish=()=>resolve(Response.json({success:false,deletion:{state:'review_required'}}))})
  }
  return original(input,init)
 })
 await mountedUsers(async()=>{
  const articles=Array.from(document.querySelectorAll('tr'))
  const own=articles.find(article=>article.textContent.includes('Administrateur'))
  const target=articles.find(article=>article.textContent.includes('Joueur cible'))
  assert.equal(Array.from(own.querySelectorAll('button')).find(button=>button.textContent.trim().startsWith('Supprimer')).disabled,true)
  const button=Array.from(target.querySelectorAll('button')).find(button=>button.textContent.trim().startsWith('Supprimer'))
  window.prompt=()=>null;await act(async()=>button.click());assert.equal(requests.length,0)
  window.prompt=()=> 'SUPPRIMER';await act(async()=>{button.click();button.click()})
  assert.equal(requests.length,1);assert.equal(button.disabled,true)
  await act(async()=>finish());assert.match(document.body.textContent,/Demande enregistrée/)
  assert.doesNotMatch(document.body.textContent,/Suppression terminée/)
 })
})

test('la sauvegarde transmet le profil original et un conflit ne remplace pas le brouillon',async t=>{
 const original=globalThis.fetch,writes=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  if(String(input).startsWith('/api/admin/users?page='))return Response.json({users:[{id:'target',username:'Joueur cible',bio:'Bio initiale',avatar_url:null,email:'target@example.test'}],total:1})
  if(input==='/api/admin/users/target'){
   writes.push(JSON.parse(init.body));return Response.json({error:'Le profil a changé.'},{status:409})
  }
  return original(input,init)
 })
 await mountedUsers(async()=>{
  const article=Array.from(document.querySelectorAll('tr')).find(article=>article.textContent.includes('Joueur cible'))
  await act(async()=>Array.from(article.querySelectorAll('button')).find(button=>button.textContent.trim().startsWith('Modifier')).click())
  const form=document.querySelector('input[value="Joueur cible"]').closest('form')
  await act(async()=>form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})))
  assert.equal(writes.length,1)
  assert.deepEqual(writes[0].expected,{username:'Joueur cible',bio:'Bio initiale',avatar_url:null})
  assert.match(document.body.textContent,/Le profil a changé/)
  assert.equal(form.querySelector('button[type="submit"]').disabled,false)
 })
})
async function mounted(run,Component=AdminPage,section='overview'){
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:3000/admin?section='+section})
  dom.window.HTMLElement.prototype.attachEvent=()=>{};dom.window.HTMLElement.prototype.detachEvent=()=>{}
  globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.IS_REACT_ACT_ENVIRONMENT=true
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'})
  const root=createRoot(document.getElementById('root'))
  try{
    await act(async()=>root.render(createElement(AuthProvider,null,createElement(Component))))
    await run(root)
  }finally{
    await act(async()=>root.unmount());dom.window.close()
    delete globalThis.window;delete globalThis.document;delete globalThis.IS_REACT_ACT_ENVIRONMENT
  }
}

test('same-token SIGNED_IN and tab restoration preserve admin; only the server confirms membership',async()=>{
  await mounted(async()=>{
    assert.ok(panel());assert.equal(subscribers.size,1)
    const calls=statusCalls
    await emit('SIGNED_IN',session())
    assert.ok(panel());assert.equal(statusCalls,calls)
    await visible('hidden');assert.ok(panel());assert.equal(statusCalls,calls)
    await visible('visible');assert.ok(panel());assert.equal(statusCalls,calls+1)
    await emit('TOKEN_REFRESHED',session('admin','token-b'))
    assert.ok(panel());assert.equal(statusCalls,calls+2)
    assert.equal(subscribers.size,1)
  })
  assert.equal(subscribers.size,0)
})

test('status failure ends checking and offers retry without exposing the admin panel',async()=>{
  await mounted(async()=>{
    mode='offline';await visible('visible')
    assert.equal(panel(),null);assert.match(document.body.textContent,/Impossible de vérifier/)
    assert.doesNotMatch(document.body.textContent,/Vérification de l’accès administrateur…/)
    mode='allowed';await act(async()=>document.querySelector('button').click());assert.ok(panel())
  })
})

test('a hung status or session refresh times out; late work cannot restore access',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  await mounted(async()=>{
    mode='pending';await visible('visible')
    await act(async()=>t.mock.timers.tick(ADMIN_CHECK_TIMEOUT_MS))
    assert.equal(panel(),null);assert.match(document.body.textContent,/Impossible de vérifier/)
    assert.ok(signals.at(-1).aborted)
    let finish
    const calls=statusCalls
    globalThis.__productGetSession=()=>new Promise(resolve=>{finish=resolve})
    mode='allowed';await act(async()=>document.querySelector('button').click())
    await act(async()=>t.mock.timers.tick(ADMIN_CHECK_TIMEOUT_MS))
    assert.equal(panel(),null)
    await act(async()=>finish({data:{session:session()}}))
    assert.equal(statusCalls,calls);assert.equal(panel(),null)
  })
})

test('removed session and an expired server session lead to safe login',async()=>{
  await mounted(async()=>{
    mode='expired';await visible('visible')
    assert.equal(panel(),null);assert.equal(globalThis.__productNavigation,'/login?next=%2Fadmin')
    mode='allowed';await emit('TOKEN_REFRESHED',session('admin','token-b'));assert.ok(panel())
    await emit('SIGNED_OUT',null)
    assert.equal(panel(),null);assert.match(document.body.textContent,/Connexion requise/)
    assert.equal(globalThis.__productNavigation,'/login?next=%2Fadmin')
  })
})

test('revoked membership denies access on return even with a previously successful check',async()=>{
  await mounted(async()=>{
    assert.ok(panel());mode='denied';await visible('visible')
    assert.equal(panel(),null);assert.match(document.body.textContent,/Accès administrateur refusé/)
  })
})

test('cleanup removes the one visibility/auth listener and aborts pending work',async t=>{
  await mounted(async root=>{
    const listeners=new Set()
    const add=document.addEventListener.bind(document),remove=document.removeEventListener.bind(document)
    t.mock.method(document,'addEventListener',(type,cb,...args)=>{if(type==='visibilitychange')listeners.add(cb);return add(type,cb,...args)})
    t.mock.method(document,'removeEventListener',(type,cb,...args)=>{if(type==='visibilitychange')listeners.delete(cb);return remove(type,cb,...args)})
    await emit('TOKEN_REFRESHED',session('admin','token-b'));assert.equal(listeners.size,1)
    await emit('TOKEN_REFRESHED',session('admin','token-c'));assert.equal(listeners.size,1)
    mode='pending';await visible('visible');const signal=signals.at(-1),calls=statusCalls
    await act(async()=>root.unmount())
    assert.ok(signal.aborted);assert.equal(listeners.size,0);assert.equal(subscribers.size,0)
    await visible('visible');assert.equal(statusCalls,calls)
  })
})

test('account switch aborts the old check; old responses cannot authorize the new user',async()=>{
  let complete
  await mounted(async()=>{
    assert.ok(panel())
    globalThis.__productGetSession=()=>new Promise(resolve=>{complete=resolve})
    await visible('visible')
    globalThis.__productGetSession=undefined
    mode='denied'
    await emit('SIGNED_IN',session('other','token-other'))
    assert.equal(panel(),null)
    await act(async()=>complete({data:{session:session()}}))
    assert.equal(panel(),null);assert.match(document.body.textContent,/Accès administrateur refusé/)
  })
})

test('AuthProvider ignores stale bootstrap after signOut and cleans its subscription',async()=>{
  let complete
  globalThis.__productRestore=()=>new Promise(resolve=>{complete=resolve})
  function Probe(){const{user,loading}=useAuth();return createElement('p',null,loading?'loading':user?.id??'signed-out')}
  await mounted(async()=>{
    await emit('SIGNED_OUT',null);assert.equal(document.body.textContent,'signed-out')
    await act(async()=>complete(session()))
    assert.equal(document.body.textContent,'signed-out')
  },Probe)
  assert.equal(subscribers.size,0)
})


test('admin dashboard has one publications entry and no duplicate developer proposals section',async t=>{
  const requests=[];const original=globalThis.fetch
  t.mock.method(globalThis,'fetch',async(input,init)=>{requests.push(input);return original(input,init)})
  await mounted(async()=>{
    const link=document.querySelector('a[href="/admin/game-builds"]')
    assert.match(link.textContent,/Soumissions/)
    assert.doesNotMatch(document.body.textContent,/Propositions developpeurs/)
    assert.ok(!requests.includes('/api/admin/game-submissions'))
  })
})

test('le catalogue sépare le crédit et le compte, conserve le rattachement sans changement et permet son retrait',async t=>{
 const original=globalThis.fetch,writes=[]
 const owner={id:'ad060000-0000-4000-8000-000000000002',username:'studio-fixture',name:'Studio existant',eligible:false}
 const game={id:'fixture-game',title:'Catalogue fixture',slug:'fixture-game',game_type:'classic',game_url:'https://example.com/game',developer_name:'Crédit public',owners:[owner],release_date_text:'06/12/2026',mobile_compatible:'Oui',is_published:false,game_categories:[]}
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  if(String(input).startsWith('/api/admin/games?page='))return Response.json({games:[game],total:1})
  if(String(input).startsWith('/api/admin/developer-accounts?'))return Response.json({accounts:[owner]})
  if(input==='/api/admin/games/fixture-game'&&init.method==='PATCH'){writes.push(JSON.parse(init.body));return Response.json({game})}
  return original(input,init)
 })
 await mounted(async()=>{
  const edit=()=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Modifier')&&b.textContent.includes(game.title))
  await act(async()=>edit().click())
  const form=document.querySelector('input[aria-label="Titre"]').closest('form')
  assert.match(form.textContent,/Développeur affiché/)
  assert.doesNotMatch(form.textContent,/Provider|Source page URL/)
  assert.equal(form.querySelector('input[type="date"]').value,'2026-12-06')
  const devices=form.querySelector('option[value="platform:desktop"]').parentElement
  assert.deepEqual(Array.from(devices.options,option=>[option.value,option.textContent]),[['platform:desktop','PC uniquement'],['platform:both','PC & mobile'],['platform:mobile','Mobile uniquement'],['platform:unknown','Non renseigné']])
  assert.equal(devices.value,'platform:both')
  await act(async()=>form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})))
  assert.equal(Object.hasOwn(writes[0],'developer_account_id'),false)
  assert.equal(writes[0].release_date_text,'2026-12-06')
  assert.equal(writes[0].mobile_compatible,'Oui','Le changement de libellé ne réécrit pas une ancienne valeur')
  assert.equal(Object.hasOwn(writes[0],'provider_name'),false)
  await act(async()=>edit().click())
  const next=document.querySelector('input[aria-label="Titre"]').closest('form')
  const select=Array.from(next.querySelectorAll('select')).find(s=>s.querySelector('option[value=""]')?.textContent==='Aucun compte rattaché')
  assert.equal(select.value,owner.id)
  assert.equal(Array.from(select.options).find(option=>option.value===owner.id).disabled,true)
  await act(async()=>{select.value='';select.dispatchEvent(new window.Event('change',{bubbles:true}))})
  await act(async()=>next.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})))
  assert.equal(writes[1].developer_account_id,null)
  assert.deepEqual(writes[1].expected_owner_ids,[owner.id])
  assert.equal(writes[1].developer_name,'Crédit public')
 },AdminPage,'games')
})

test('supprimer un jeu demande une confirmation ciblée et ne retire la ligne qu’après succès',async t=>{
 const original=globalThis.fetch,requests=[];let finish,deleted=false
 const game={id:'dc120000-0000-4000-8000-000000000003',title:'Brouillon URL',slug:'draft-delete-fixture',game_type:'classic',game_url:'https://example.com',is_published:false,active_version_id:null,external_revision_id:null,owners:[]}
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  if(String(input).startsWith('/api/admin/games?page='))return Response.json({games:deleted?[]:[game],total:deleted?0:1})
  if(input==='/api/admin/games/'+game.id&&init.method==='DELETE'){
   requests.push(JSON.parse(init.body))
   return new Promise(resolve=>{finish=success=>{deleted=success;resolve(Response.json(success?{success:true}:{error:'Une notification est en cours de traitement.'},{status:success?200:409}))}})
  }
  return original(input,init)
 })
 await mounted(async()=>{
  const remove=()=>Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Supprimer')&&button.textContent.includes(game.title))
  window.prompt=()=>null
  await act(async()=>remove().click());assert.equal(requests.length,0)
  let promptText=''
  window.prompt=text=>{promptText=text;return 'SUPPRIMER'}
  const button=remove()
  await act(async()=>{button.click();button.click()})
  assert.equal(requests.length,1);assert.equal(button.disabled,true)
  assert.match(promptText,/Brouillon URL/);assert.ok(promptText.includes(game.id))
  assert.ok(remove(),'La ligne reste visible tant que la transaction n’est pas confirmée')
  await act(async()=>finish(false));assert.ok(remove());assert.match(document.body.textContent,/notification est en cours/)
  await act(async()=>remove().click())
  assert.equal(requests.length,2)
  assert.deepEqual(requests[1],{confirmation:'SUPPRIMER',expected:{title:game.title,slug:game.slug,isPublished:false,activeVersionId:null,externalRevisionId:null}})
  await act(async()=>finish(true))
  assert.equal(remove(),undefined);assert.match(document.body.textContent,/dossiers associés supprimés/)
 },AdminPage,'games')
})
