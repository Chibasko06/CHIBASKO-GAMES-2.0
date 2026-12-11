import {assertCatalogueOwner} from '@/lib/server/catalogueOwner'
import {gameDeletionConfirmation} from '@/lib/admin-game-deletion'
import {catalogueFailure, type SavedCatalogueGame} from '@/lib/server/adminCatalogue'
import { validateGameCatalogue, CatalogueValidationError } from '@/lib/server/gameCatalogueValidation'
import { NextRequest } from 'next/server'
import { requireAdmin, readAdminJson, adminJson } from '../../_utils'
import { cleanupReplacedGameThumbnail } from '@/lib/server/gameMediaStorage'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const adminCheck = await requireAdmin(request)

  if ('error' in adminCheck) {
    return adminCheck.error
  }

  const { id } = await params
  const { supabaseAdmin } = adminCheck
  try {
    const {data:previousGame,error:previousError}=await supabaseAdmin.from('games').select('*').eq('id',id).maybeSingle()
    if(previousError)throw previousError
    if(!previousGame)return adminJson({error:'Jeu introuvable.'},{status:404})
    let validated:ReturnType<typeof validateGameCatalogue>
    try{validated=validateGameCatalogue(await readAdminJson(request),previousGame)}catch(error){return adminJson({error:error instanceof CatalogueValidationError?error.message:'Formulaire invalide.'},{status:400})}
    const {payload,categoryIds,assignment}=validated
    await assertCatalogueOwner(supabaseAdmin,adminCheck.user.id,assignment,id)
    const {data, error} = await supabaseAdmin.rpc('admin_save_game_assignment' as never, {
      p_actor: adminCheck.user.id, p_id: id, p_game: payload, p_categories: categoryIds,
      p_expected_thumbnail: previousGame.thumbnail_url,p_assign:assignment.requested,p_owner:assignment.owner??null,p_expected_owners:assignment.expected,
    } as never)
    if (error) throw error
    const saved = data as unknown as SavedCatalogueGame
    await cleanupReplacedGameThumbnail(saved.previousThumbnail, saved.game.thumbnail_url, supabaseAdmin)
    return adminJson({game: saved.game})
  } catch (error) { if(error instanceof CatalogueValidationError)return adminJson({error:error.message},{status:400});return catalogueFailure('admin_game_update', error) }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const adminCheck = await requireAdmin(request)

  if ('error' in adminCheck) {
    return adminCheck.error
  }

  const { id } = await params
  const { supabaseAdmin } = adminCheck

  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
  if(!uuid.test(id))return adminJson({error:'Identifiant de jeu invalide.'},{status:400})
  let body:Record<string,unknown>
  try{
    body=await readAdminJson(request,4096)
    const expected=body.expected as Record<string,unknown>|null
    if(Object.keys(body).some(key=>!['confirmation','expected'].includes(key))||body.confirmation!==gameDeletionConfirmation
      ||!expected||typeof expected!=='object'||Array.isArray(expected)
      ||Object.keys(expected).sort().join(',')!=='activeVersionId,externalRevisionId,isPublished,slug,title'
      ||typeof expected.title!=='string'||!expected.title.trim()||expected.title.length>1024
      ||typeof expected.slug!=='string'||!expected.slug.trim()||expected.slug.length>1024||typeof expected.isPublished!=='boolean'
      ||[expected.activeVersionId,expected.externalRevisionId].some(value=>value!==null&&(typeof value!=='string'||!uuid.test(value))))throw Error('invalid_confirmation')
  }catch{return adminJson({error:'Confirmation de suppression invalide. Rechargez la fiche avant de recommencer.'},{status:400})}
  try{
    const {data,error}=await supabaseAdmin.rpc('admin_delete_game' as never,{p_actor:adminCheck.user.id,p_game:id,p_expected:body.expected,p_confirmation:body.confirmation} as never)
    if(error)throw error
    if(!data||typeof data!=='object'||Array.isArray(data)||(data as {id?:string}).id!==id)throw Error('invalid_delete_result')
    return adminJson({success:true,result:data})
  }catch(error){
    const failure=error as {code?:string;message?:string}
    const messages:Record<string,string>={
      game_delete_protected:'Ce jeu a une version validée ou un historique de publication. Utilisez les actions de visibilité, de retrait ou d’archivage pour conserver cet historique.',
      game_delete_builds:'Ce jeu possède des builds ou des uploads. Leur archivage et le nettoyage des fichiers doivent être traités avant une suppression définitive.',
      game_delete_busy:'Une notification est en cours de traitement. Attendez sa fin avant de recommencer.',
      game_delete_dependencies:'Une dépendance protégée empêche la suppression. Aucun élément n’a été supprimé.',
    }
    if(failure.message&&messages[failure.message])return adminJson({error:messages[failure.message]},{status:409})
    if(failure.code==='55P03'||failure.code==='23503')return adminJson({error:'Une opération ou une dépendance empêche actuellement la suppression. Aucun élément n’a été supprimé.'},{status:409})
    return catalogueFailure('admin_game_delete',error)
  }
}
