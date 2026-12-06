import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isoCatalogueDate,catalogueDateLabel} from '../lib/catalogueDate.ts'
import {validateGameCatalogue} from '../lib/server/gameCatalogueValidation.ts'

const form={title:'Fixture',slug:'fixture',game_url:'https://example.com/game'}
const owner='ad060000-0000-4000-8000-000000000001'
test('dates calendaires ISO, anciennes dates françaises et affichage français',()=>{
 assert.equal(isoCatalogueDate('06/12/2026'),'2026-12-06')
 assert.equal(isoCatalogueDate('2024-02-29'),'2024-02-29')
 for(const value of ['2026-02-29','2026-04-31','0000-01-01','été 2020','12/31/2020'])assert.equal(isoCatalogueDate(value),null)
 assert.equal(catalogueDateLabel('2026-12-06'),'6 décembre 2026')
 assert.equal(catalogueDateLabel('Été 2020'),'Été 2020')
 assert.equal(validateGameCatalogue({...form,release_date_text:'06/12/2026'}).payload.release_date_text,'2026-12-06')
 assert.throws(()=>validateGameCatalogue({...form,release_date_text:'2026-02-30'}))
 assert.equal(validateGameCatalogue({...form,release_date_text:'Été 2020'},{release_date_text:'Été 2020'}).payload.release_date_text,'Été 2020')
})
test('le rattachement est explicite et exige une précondition en édition',()=>{
 assert.equal(validateGameCatalogue(form).assignment.requested,false)
 assert.deepEqual(validateGameCatalogue({...form,developer_account_id:owner}).assignment,{requested:true,owner,expected:[]})
 assert.equal(validateGameCatalogue({...form,developer_account_id:null,expected_owner_ids:[owner]},{}).assignment.owner,null)
 for(const change of [{developer_account_id:'invalide'},{developer_account_id:owner,expected_owner_ids:['invalide']},{developer_account_id:owner,expected_owner_ids:[owner,owner]}])assert.throws(()=>validateGameCatalogue({...form,...change}))
 assert.throws(()=>validateGameCatalogue({...form,developer_account_id:owner},{}))
 assert.equal(Object.hasOwn(validateGameCatalogue(form).payload,'provider_name'),false)
 assert.equal(Object.hasOwn(validateGameCatalogue(form).payload,'source_page_url'),false)
})
test('la source validée est verrouillée ; une URL admin nouvelle est HTTPS et publique',()=>{
 const existing={...form,game_type:'classic',multiplayer_game_id:null,active_version_id:owner}
 assert.equal(validateGameCatalogue(form,existing).payload.game_url,form.game_url)
 assert.throws(()=>validateGameCatalogue({...form,game_url:'https://example.com/other'},existing))
 const hosted={...existing,game_url:null}
 assert.equal(validateGameCatalogue({...form,game_url:null},hosted).payload.game_url,null)
 for(const game_url of ['http://example.com','https://127.0.0.1','https://user:pass@example.com','https://chibaskogames.fr'])assert.throws(()=>validateGameCatalogue({...form,game_url}))
 assert.equal(validateGameCatalogue({...form,game_url:'http://example.com'},{game_url:'http://example.com'}).payload.game_url,'http://example.com')
})
