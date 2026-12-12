const encoder=new TextEncoder()
const lifetime=300
const scope='chibasko.storage-diagnostic.v1'
function encode(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')}
function decode(value:string){if(!/^[A-Za-z0-9_-]+$/.test(value))throw Error('invalid_ticket');return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))}
async function key(secret:string){if(secret.length<32)throw Error('diagnostic_not_configured');return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])}

/** Autorisation limitée au diagnostic, sans identifiant ni session de compte. */
export async function issueStorageAuthorization(secret:string,origin:string,parent:string,now=Date.now()){
 const body=encode(encoder.encode(JSON.stringify({scope,origin,parent,expires:Math.floor(now/1000)+lifetime})))
 const signature=await crypto.subtle.sign('HMAC',await key(secret),encoder.encode(body))
 return body+'.'+encode(new Uint8Array(signature))
}
export async function verifyStorageAuthorization(token:string,secret:string,origin:string,parents:readonly string[],now=Date.now()){
 try{
  if(token.length>2048)return false
  const [body,signature,extra]=token.split('.');if(!body||!signature||extra!==undefined)return false
  if(!await crypto.subtle.verify('HMAC',await key(secret),decode(signature),encoder.encode(body)))return false
  const value=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(decode(body))),seconds=Math.floor(now/1000)
  return value.scope===scope&&value.origin===origin&&parents.includes(value.parent)&&Number.isSafeInteger(value.expires)&&value.expires>seconds&&value.expires<=seconds+lifetime
 }catch{return false}
}
