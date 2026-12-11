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
   try{assert.ok(Array.from(dom.window.document.querySelectorAll('p')).some(node=>node.textContent===label),label)}finally{dom.window.close()}
  }
 }finally{delete globalThis.__productRows;delete globalThis.__productCategories;delete globalThis.__productCategoryLinks;delete globalThis.__productRuntimes}
})
