import 'server-only'
import {CatalogueValidationError} from './gameCatalogueValidation'
import type {validateGameCatalogue} from './gameCatalogueValidation'
import type {SupabaseClient} from '@supabase/supabase-js'
import type {Database} from '@/types/database'

export async function assertCatalogueOwner(db:SupabaseClient<Database>,actor:string,assignment:ReturnType<typeof validateGameCatalogue>['assignment'],game:string|null=null){
 if(!assignment.requested||!assignment.owner)return
 const {data,error}=await db.rpc('admin_developer_account_eligible' as never,{p_actor:actor,p_owner:assignment.owner,p_game:game} as never)
 if(error)throw error
 if(data!==true)throw new CatalogueValidationError('Choisissez un compte avec une fiche développeur et une adresse professionnelle vérifiée.')
}
