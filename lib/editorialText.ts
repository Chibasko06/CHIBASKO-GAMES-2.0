/** Réservé aux textes éditoriaux, jamais aux données joueurs ou créateurs. */
export function editorialText(value:string){
 const token=/(```[\s\S]*?```|`[^`\r\n]*`|^>[^\r\n]*|https?:\/\/[^\s<>"']+|mailto:[^\s<>"']+)|[ \t\u00a0]*(?:\u2014|&mdash;|&#0*8212;|&#x0*2014;|\\u2014|\\u\{2014\})[ \t\u00a0]*/gim
 let result='',last=0
 for(const match of value.matchAll(token)){
  const offset=match.index,end=offset+match[0].length
  result+=value.slice(last,offset)
  const left=offset>0&&!/[\r\n]/.test(value[offset-1])?' ':''
  const right=end<value.length&&!/[\r\n]/.test(value[end])?' ':''
  const replacement=match[1]??left+'-'+right
  result+=result.endsWith(' ')&&replacement.startsWith(' ')?replacement.slice(1):replacement
  last=end
 }
 return result+value.slice(last)
}
