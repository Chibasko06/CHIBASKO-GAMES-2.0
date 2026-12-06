export function isoCatalogueDate(value:string|null|undefined):string|null{
 if(!value)return null
 const text=value.trim()
 let iso=text
 const french=text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
 if(french)iso=french[3]+'-'+french[2]+'-'+french[1]
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||iso.startsWith('0000-'))return null
 const date=new Date(iso+'T12:00:00Z')
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso?iso:null
}
export function catalogueDateLabel(value:string|null|undefined){
 const iso=isoCatalogueDate(value)
 return iso?new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z')):value||'Non renseignée'
}
