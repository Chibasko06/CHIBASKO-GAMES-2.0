import {UploadError} from './uploads/policy'

export const ZIP_REQUIRED_MESSAGE='Le dépôt par URL est fermé. Soumettez un build HTML5 en ZIP avec chibasko.json à sa racine, avec ou sans SDK.'
export function requireZipSubmission(body:Record<string,unknown>){
 if(['url','game_url','demo_url','externalUrl'].some(key=>key in body)||
  ['hosting','source','type','submissionType','mode'].some(key=>['external','url'].includes(String(body[key]))))throw new UploadError('zip_required',410)
}
