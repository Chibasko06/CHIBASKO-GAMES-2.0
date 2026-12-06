import type {NextRequest} from 'next/server'
import {requireAdmin,adminJson} from '../_utils'
export async function GET(request:NextRequest){
 const auth=await requireAdmin(request);if('error' in auth)return auth.error
 const search=new URL(request.url).searchParams.get('search')??''
 if(search.length>80)return adminJson({error:'Recherche trop longue.'},{status:400})
 const {data,error}=await auth.supabaseAdmin.rpc('admin_developer_accounts' as never,{p_actor:auth.user.id,p_search:search} as never)
 if(error||!Array.isArray(data))return adminJson({error:'Les comptes ne peuvent pas être chargés.'},{status:503})
 return adminJson({accounts:data})
}
