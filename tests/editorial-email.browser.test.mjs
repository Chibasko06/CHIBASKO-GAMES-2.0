import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from '@playwright/test'
import {mkdir,readFile,writeFile} from 'node:fs/promises'

const bundle=await build({entryPoints:['lib/emailMessages.ts'],bundle:true,write:false,platform:'node',format:'esm'})
const {adminEmailMessage,submissionEmailMessage}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const dash=String.fromCodePoint(0x2014),folder='.distribution/editorial-previews'
await mkdir(folder,{recursive:true})
const samples={contact:adminEmailMessage('contact','fixture@example.test','Votre demande '+dash+' suite','Bonjour Élodie,\n\nVotre demande  '+dash+'  notre réponse.'),
 developers:adminEmailMessage('developers','fixture@example.test','Votre projet '+dash+' suite','Bonjour Élodie,\n\nVotre projet '+dash+' les prochaines étapes.'),
 noreply:submissionEmailMessage({contact:{firstName:'Élodie',lastName:'Fixture',contactEmail:'fixture@example.test'},title:'Projet de démonstration',studio:'Studio fictif',version:'1.0.0',uploadId:'fixture',kind:'new'},'noreply@chibaskogames.fr','developers@chibaskogames.fr')}
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 for(const [identity,message]of Object.entries(samples)){
  await writeFile(folder+'/'+identity+'.html',message.html);await writeFile(folder+'/'+identity+'.txt',message.text)
  for(const width of [390,1280])await test(identity+' final email preview at '+width,async()=>{
   const page=await browser.newPage({viewport:{width,height:900}}),requests=[]
   try{
    await page.route('**/*',async route=>{
     const url=new URL(route.request().url());requests.push(url.origin+url.pathname)
     if(url.hostname==='portal.test')return route.fulfill({contentType:'text/html',body:message.html})
     if(url.hostname==='chibaskogames.fr'&&url.pathname==='/chibaskogames-email-logo-v2.png')return route.fulfill({contentType:'image/png',body:await readFile('public/chibaskogames-email-logo-v2.png')})
     assert.fail('Unexpected request in isolated email preview')
    })
    await page.goto('https://portal.test/'+identity);await page.getByRole('img',{name:'Logo Chibasko Games'}).waitFor()
    assert.ok(!(await page.locator('body').innerText()).includes(dash));assert.ok(!message.subject.includes(dash))
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    assert.ok(requests.every(url=>url.startsWith('https://portal.test/')||url==='https://chibaskogames.fr/chibaskogames-email-logo-v2.png'))
    await page.screenshot({path:folder+'/'+identity+'-'+width+'.png',fullPage:true})
   }finally{await page.close()}
  })
 }
}finally{await browser.close()}
