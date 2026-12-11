export function gameDeletionExpected(game:{title:string;slug:string;is_published:boolean;active_version_id?:string|null;external_revision_id?:string|null}){
 return {title:game.title,slug:game.slug,isPublished:game.is_published,activeVersionId:game.active_version_id??null,externalRevisionId:game.external_revision_id??null}
}
export const gameDeletionConfirmation='SUPPRIMER'
