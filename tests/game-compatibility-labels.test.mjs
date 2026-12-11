import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToReadableStream} from 'react-dom/server'
import {JSDOM} from 'jsdom'
import {GameCard} from '../components/GameCard.tsx'
import GamePage from '../app/games/[slug]/page.tsx'

const cases=[['platform:desktop','PC uniquement'],['platform:both','PC & mobile'],['platform:mobile','Mobile uniquement'],['platform:unknown','Non renseigné'],[null,'Non renseigné'],[undefined,'Non renseigné'],['Oui','PC & mobile']]
const fixture={id:'compatibility-fixture',title:'Jeu de recette locale',slug:'compatibility-fixture',is_published:true,game_type:'classic',active_version_id:null,game_url:'https://example.com/game',thumbnail_url:null,categories:[],description:'Description',created_at:'2026-01-01T00:00:00Z',average_rating:0,ratings_count:0,likes_count:0,dislikes_count:0,favorites_count:0,comments_count:0,views_count:0}
async function documentOf(node){const stream=await renderToReadableStream(node);await stream.allReady;return new JSDOM(await new Response(stream).text())}

test('les cartes du catalogue affichent le libellé commun pour chaque valeur et pour les données absentes',async()=>{
 for(const [mobile_compatible,label] of cases){
  const dom=await documentOf(createElement(GameCard,{game:{...fixture,mobile_compatible}}))
  try{
   const span=Array.from(dom.window.document.querySelectorAll('span')).find(node=>node.textContent==='Appareils compatibles : '+label)
   assert.ok(span,label)
   assert.ok(span.classList.contains('compatibility-label'))
   assert.equal(dom.window.document.querySelector('a').getAttribute('href'),'/games/'+fixture.slug)
  }finally{dom.window.close()}
 }
})

test('les fiches publiques partagent les mêmes libellés que le catalogue',async()=>{
 try{
  for(const [mobile_compatible,label] of cases){
   globalThis.__productRows=[{...fixture,mobile_compatible}]
   globalThis.__productCategories=[];globalThis.__productCategoryLinks=[];globalThis.__productRuntimes=[]
   const dom=await documentOf(await GamePage({params:Promise.resolve({slug:fixture.slug})}))
   try{
    assert.ok(Array.from(dom.window.document.querySelectorAll('p')).some(node=>node.textContent===label&&node.classList.contains('compatibility-label')),label)
    const stats=dom.window.document.querySelector('section[aria-label="Statistiques du jeu"]')
    assert.equal(dom.window.document.querySelectorAll('section[aria-label="Statistiques du jeu"]').length,1)
    assert.ok(dom.window.document.querySelector('h1').compareDocumentPosition(stats)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING)
    assert.ok(stats.compareDocumentPosition(dom.window.document.querySelector('[data-game-page-layout]'))&dom.window.Node.DOCUMENT_POSITION_FOLLOWING)
   }finally{dom.window.close()}
  }
 }finally{delete globalThis.__productRows;delete globalThis.__productCategories;delete globalThis.__productCategoryLinks;delete globalThis.__productRuntimes}
})

test('la barre de statistiques et le signe & restent lisibles sur ordinateur et mobile dans Chrome',async()=>{
 const {readFile,mkdir}=await import('node:fs/promises')
 const {resolve}=await import('node:path')
 const {default:postcss}=await import('postcss')
 const {default:tailwind}=await import('@tailwindcss/postcss')
 const {chromium}=await import('@playwright/test')
 const css=(await postcss([tailwind()]).process(await readFile('app/globals.css','utf8'),{from:resolve('app/globals.css')})).css
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  globalThis.__productRows=[{...fixture,mobile_compatible:'platform:both',categories:[{id:'action',slug:'action',name:'Action'}],views_count:17,likes_count:4,dislikes_count:1,average_rating:4.5}]
  globalThis.__productCategories=[];globalThis.__productCategoryLinks=[];globalThis.__productRuntimes=[]
  const stream=await renderToReadableStream(await GamePage({params:Promise.resolve({slug:fixture.slug})}))
  await stream.allReady
  const html=await new Response(stream).text()
  await mkdir('.distribution/game-details-layout',{recursive:true})
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
   const page=await browser.newPage({viewport})
   try{
    await page.route('**/*',route=>route.abort())
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><main style="padding:16px">'+html+'</main>')
    const stats=page.getByRole('region',{name:'Statistiques du jeu'})
    assert.deepEqual(await stats.locator(':scope > div > p:last-child').allTextContents(),['17','4','1','4.5 / 5'])
    const category=await page.locator('a[href="/games?category=action"]').first().boundingBox()
    const box=await stats.boundingBox()
    const player=await page.locator('[data-game-page-layout]').boundingBox()
    assert.ok(box.y>=category.y+category.height)
    assert.ok(box.y+box.height<=player.y)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const label=page.locator('p.compatibility-label')
    assert.equal(await label.textContent(),'PC & mobile')
    assert.match(await label.evaluate(node=>getComputedStyle(node).fontFamily),/^Arial/)
    await page.screenshot({path:'.distribution/game-details-layout/'+viewport.width+'.png',fullPage:true})
   }finally{await page.close()}
  }
 }finally{await browser.close();delete globalThis.__productRows;delete globalThis.__productCategories;delete globalThis.__productCategoryLinks;delete globalThis.__productRuntimes}
})
