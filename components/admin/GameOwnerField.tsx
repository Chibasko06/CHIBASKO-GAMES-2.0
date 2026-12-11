'use client'
import {useEffect,useId,useState} from 'react'
export type GameOwner={id:string;username:string|null;name:string|null;eligible?:boolean}
export default function GameOwnerField({owners,value,onChange,request,disabled=false,known=true}:{owners:GameOwner[];value:string|null;onChange:(id:string|null)=>void;request:(path:string,init?:RequestInit)=>Promise<Response>;disabled?:boolean;known?:boolean}){
 const id=useId(),[search,setSearch]=useState(''),[accounts,setAccounts]=useState<GameOwner[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(false)
 useEffect(()=>{
  if(!known)return
  const c=new AbortController(),timer=setTimeout(()=>{setLoading(true);setError(false);request('/api/admin/developer-accounts?'+new URLSearchParams({search}),{signal:c.signal}).then(async r=>{if(!r.ok)throw Error();const b=await r.json();if(!Array.isArray(b.accounts))throw Error();if(!c.signal.aborted)setAccounts(b.accounts)}).catch(()=>{if(!c.signal.aborted)setError(true)}).finally(()=>{if(!c.signal.aborted)setLoading(false)})},250)
  return()=>{clearTimeout(timer);c.abort()}
 },[search,request,known])
 const [selected,setSelected]=useState<GameOwner|null>(null)
 const options=[...new Map([...owners.filter(o=>o.eligible!==false||o.id===value),...accounts,...(selected?[selected]:[])].map(o=>[o.id,o])).values()]
 return <fieldset className="min-w-0 space-y-3 rounded-xl border border-zinc-800 p-4">
  <legend className="px-2 font-semibold">Compte développeur</legend>
  <p id={id+'-help'} className="text-sm text-zinc-400">Ce compte retrouve le jeu dans son Espace développeur. Le crédit public est indépendant. Seuls les comptes avec une fiche développeur et une adresse professionnelle vérifiée peuvent être nouvellement rattachés. Les accès collaborateurs existants sont conservés.</p>
  {!known?<p role="alert" className="text-sm text-amber-200">Rattachement non chargé. Rechargez le catalogue avant de le modifier.</p>:<>
   <label className="block text-sm" htmlFor={id+'-search'}>Rechercher un compte développeur</label><input id={id+'-search'} value={search} maxLength={80} disabled={disabled} onChange={e=>setSearch(e.target.value)} placeholder="Pseudo ou nom du studio" className="w-full rounded-lg border border-zinc-700 bg-black p-3"/>
   <label className="sr-only" htmlFor={id}>Compte développeur</label><select id={id} value={value??''} aria-describedby={id+'-help'} disabled={disabled} onChange={e=>{setSelected(options.find(o=>o.id===e.target.value)??null);onChange(e.target.value||null)}} className="w-full min-w-0 rounded-lg border border-zinc-700 bg-black p-3">
    <option value="">Aucun compte rattaché</option>{options.map(o=><option key={o.id} value={o.id} disabled={o.eligible===false}>{o.name||o.username||'Compte '+o.id.slice(0,8)}{o.username&&o.name?' (@'+o.username+')':''}{o.eligible===false?' (rattachement historique non vérifié)':''}</option>)}
   </select>
   {owners.length>1&&<p className="text-sm text-amber-200">Plusieurs propriétaires historiques : {owners.map(o=>o.name||o.username||o.id).join(', ')}. Ils restent rattachés sans changement explicite. <button type="button" disabled={disabled} className="underline" onClick={()=>onChange(value)}>Conserver uniquement le compte sélectionné</button></p>}
   {loading&&<p role="status" className="text-sm text-zinc-400">Recherche…</p>}{error&&<p role="alert" className="text-sm text-rose-300">Recherche indisponible. Modifiez la recherche pour réessayer.</p>}
   {accounts.length===20&&<p className="text-xs text-zinc-400">20 premiers résultats. Affinez la recherche si nécessaire.</p>}
  </>}
 </fieldset>
}
