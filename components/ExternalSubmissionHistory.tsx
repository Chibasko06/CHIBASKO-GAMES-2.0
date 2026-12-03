'use client'
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {developerJson} from '@/lib/game-distribution/browser-upload'
import ExternalGamePlayer from './game-runtime/ExternalGamePlayer'
import {externalStatus} from '@/lib/developerPresentation'
import {Badge,DevDate,Pagination,Empty} from './developer/DeveloperUI'
import styles from './developer/developer.module.css'

type Revision = {id:string;gameId:string;title:string;url:string;createdAt:string;status:string;action:string|null;reason:string|null;latest:boolean;updateOnly:boolean}

type Props={token:string}
export default function ExternalSubmissionHistory(props:Props){return <RevisionList key={props.token} {...props}/>}
function RevisionList({token}:Props){
  const [rows,setRows]=useState<Revision[]>([])
  const [offset,setOffset]=useState(0),[reload,setReload]=useState(0)
  const [loading,setLoading]=useState(true),[error,setError]=useState(false)
  const [preview,setPreview]=useState<string|null>(null)
  useEffect(()=>{
    const controller=new AbortController()
    developerJson('/api/developer/submissions/external?offset='+offset,token,{signal:controller.signal})
      .then(({data})=>{if(!controller.signal.aborted){setRows(data);setError(false);setLoading(false)}})
      .catch(()=>{if(!controller.signal.aborted){setRows([]);setError(true);setLoading(false)}})
    return()=>controller.abort()
  },[token,offset,reload])
  return <section className={styles.stack} aria-label="Soumissions externes">
    <h2 className="text-xl">Hébergement externe</h2><p className={styles.muted}>Historique des dépôts par URL. Le dépôt par URL est fermé ; les nouveaux builds doivent être fournis en ZIP.</p>
    {loading?<p role="status">Chargement des révisions…</p>:error?<p role="alert" className={styles.notice}>Impossible de charger les révisions externes.</p>:!rows.length?<Empty title="Aucune révision externe" icon="globe">Aucun ancien dépôt par URL sur cette page.</Empty>:null}
    {!loading&&rows.map(row=><article key={row.id} className={styles.submission}>
      <div className={styles.split}><div><p className={styles.eyebrow}>URL externe · HTML5 classique</p><h3><Link href={'/developer/games/'+row.gameId}>{row.title}</Link></h3><p className={styles.small}>Déposée le <DevDate value={row.createdAt} withTime/></p></div><Badge {...externalStatus(row.action,row.status)}/></div>
      <p className={styles.identifier}>URL : {row.url}</p>
      <details className={styles.details}><summary>Identifiant de révision</summary><p className={styles.identifier}>{row.id}</p></details>
      {row.reason&&<div className={styles.reason}><strong>Motif de la revue</strong><p>{row.reason}</p></div>}
      <details onToggle={e=>setPreview(e.currentTarget.open?row.id:null)}>
        <summary className="cursor-pointer py-3 text-cyan-300">Prévisualisation privée</summary>
        {preview===row.id&&<ExternalGamePlayer title={row.title} revisionId={row.id} token={token}/>}
      </details>
      <p className={styles.notice}>Ancien dépôt par URL. Les nouvelles soumissions et corrections nécessitent un build HTML5 ZIP avec chibasko.json. Cette révision reste consultable.</p>
      {row.latest&&!row.updateOnly&&<Link className={styles.secondary} href={'/publier-un-jeu?draft='+encodeURIComponent(row.gameId)}>Préparer un build ZIP pour ce jeu</Link>}
      <Link className={styles.link} href={'/developer/games/'+row.gameId}>Historique du jeu →</Link>
    </article>)}
    <div className={styles.stack}>
      <Pagination offset={offset} size={50} hasNext={rows.length===50} onChange={n=>{setLoading(true);setPreview(null);setOffset(n)}}/>
      <button type="button" className={styles.secondary} onClick={()=>{setLoading(true);setReload(n=>n+1)}}>Recharger les révisions</button>
    </div>
  </section>
}
