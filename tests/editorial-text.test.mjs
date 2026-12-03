import test from 'node:test'
import assert from 'node:assert/strict'
import {readdir,readFile} from 'node:fs/promises'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {editorialText} from '../lib/editorialText.ts'
import FaqAnswer from '../components/FaqAnswer.tsx'
import {adminEmailMessage,submissionEmailMessage} from '../lib/emailMessages.ts'
import {automaticEmailSender,brandedEmail} from '../lib/brandedEmail.ts'

const dash=String.fromCodePoint(0x2014)
const forms=[dash,'&'+'mdash;','&#'+8212+';','&#x'+2014+';',String.fromCharCode(92)+'u2014',String.fromCharCode(92)+'u{2014}']
test('editorial separators decode all forms, collapse their spaces and preserve other punctuation',()=>{
 for(const form of forms){
  assert.equal(editorialText('Jeu  '+form+'   Bravo !'),'Jeu - Bravo !')
  assert.equal(editorialText('Jeu'+form+'Bravo !'),'Jeu - Bravo !')
  assert.equal(editorialText(form),'-')
 }
 assert.equal(editorialText('A '+dash+' '+dash+' B'),'A - - B')
 assert.equal(editorialText('Élodie – déjà…\n'+dash+'\nFin'),'Élodie – déjà…\n-\nFin')
 const quote='> Texte cité '+dash+' inchangé',code='`identifiant'+dash+'exact`'
 assert.equal(editorialText(quote+'\n'+code),quote+'\n'+code)
})
test('editorial FAQ text changes without rewriting link targets, URLs or the stored value',()=>{
 const url='https://example.com/a'+dash+'b?q=&mdash;',source='Aide '+dash+' [Détails '+dash+' ici]('+url+')'
 const html=renderToStaticMarkup(createElement(FaqAnswer,{text:source}))
 assert.match(html,/Aide - /);assert.match(html,/Détails - ici/)
 assert.ok(html.includes('https://example.com/a%E2%80%94b?q=&amp;mdash;'))
 assert.equal(source,'Aide '+dash+' [Détails '+dash+' ici]('+url+')')
 assert.equal(editorialText(url),url)
})
test('manual staff messages and preview use one builder while contributor details remain exact',()=>{
 const message=adminEmailMessage('contact','recipient@example.test','Bonjour '+dash+' suite','Texte  '+dash+'  suite')
 assert.equal(message.subject,'Bonjour - suite');assert.match(message.text,/Texte - suite/)
 const preview=brandedEmail({identity:'contact',subject:'Bonjour - suite',text:'Texte - suite'})
 assert.equal(message.html,preview.html);assert.equal(message.text,preview.text)
 for(const identity of ['contact','developers','noreply'])assert.ok(!brandedEmail({identity,subject:'Objet',text:'Texte'}).html.includes(dash))
 assert.equal(automaticEmailSender('Chibasko Games '+dash+' Service <noreply@chibaskogames.fr>'),'Chibasko Games - Service <noreply@chibaskogames.fr>')
 const title='Jeu'+dash+'créateur',studio='Studio'+dash+'auteur'
 const automatic=submissionEmailMessage({title,studio,kind:'new',version:'1.0.0',uploadId:'fixture',contact:{firstName:'Créateur',lastName:'Test',contactEmail:'creator@example.test'}},'noreply@chibaskogames.fr','developers@chibaskogames.fr')
 assert.ok(automatic.text.includes(title));assert.ok(automatic.text.includes(studio));assert.ok(automatic.html.includes(title))
})
test('runtime editorial sources contain no literal or encoded em dash; decoder is the only technical exception',async()=>{
 const pattern=new RegExp(dash+'|&mdash;|&#0*8212;|&#x0*2014;|'+String.raw`\\u\{?2014\}?`,'i'),found=[]
 async function visit(root){for(const item of await readdir(root,{withFileTypes:true})){const path=root+'/'+item.name;if(item.isDirectory()){if(!item.name.startsWith('.')&&item.name!=='node_modules')await visit(path)}else if(/\.(tsx?|jsx?|html|json|txt)$/.test(path)&&path!=='lib/editorialText.ts'&&pattern.test(await readFile(path,'utf8')))found.push(path)}}
 for(const root of ['app','components','lib','cloudflare','public'])await visit(root)
 assert.deepEqual(found,[])
})
