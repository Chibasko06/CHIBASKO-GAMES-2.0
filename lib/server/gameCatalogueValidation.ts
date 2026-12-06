import {isoCatalogueDate} from '../catalogueDate'
import {externalGameUrl} from '../game-distribution/external-game-url'
import type { TablesInsert } from '@/types/database'

export class CatalogueValidationError extends Error {}
const allowed = new Set(['title', 'slug', 'game_url', 'multiplayer_game_id', 'game_type', 'is_beta',
  'thumbnail_url', 'description', 'developer_name', 'release_date_text', 'mobile_compatible',
  'technology', 'developer_account_id', 'expected_owner_ids', 'provider_name', 'source_page_url', 'is_published', 'category_ids'])
function fail(message: string): never { throw new CatalogueValidationError(message) }
function optionalText(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') fail('Champ texte invalide.')
  return value.trim() || null
}
export function validateGameCatalogue(input: unknown,existing?:{game_url?:string|null;game_type?:string|null;multiplayer_game_id?:string|null;active_version_id?:string|null;external_revision_id?:string|null;release_date_text?:string|null}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Formulaire invalide.')
  const body = input as Record<string, unknown>
  if (Object.keys(body).some(key => !allowed.has(key))) fail('Champ non autorisé.')
  const title = optionalText(body.title)
  const slug = optionalText(body.slug)
  if (!title || !slug) fail('Titre et slug obligatoires.')
  const gameType = body.game_type ?? 'classic'
  if (gameType !== 'classic' && gameType !== 'multiplayer_chibasko') fail('Type de jeu invalide.')
  const gameUrl = optionalText(body.game_url)
  const multiplayerId = optionalText(body.multiplayer_game_id)
  const locked=!!(existing?.active_version_id||existing?.external_revision_id)
  if(locked&&(gameType!==existing?.game_type||gameUrl!==(existing?.game_url??null)||multiplayerId!==(existing?.multiplayer_game_id??null)))fail('La source validée du jeu ne peut pas être modifiée ici.')
  if (!locked&&gameType === 'classic') {
    if (!gameUrl) fail('Une URL est requise pour un jeu classique.')
    if (multiplayerId !== null) fail('Un jeu classique ne peut pas avoir d’identifiant multijoueur.')
    try {
      const url = new URL(gameUrl)
      if(gameUrl!==existing?.game_url)externalGameUrl(gameUrl)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail('URL du jeu invalide.')
    } catch { fail('URL du jeu invalide.') }
  } else if (!locked) {
    if (gameUrl !== null) fail('Un jeu multijoueur Chibasko Games ne doit pas avoir d’URL classique.')
    if (!multiplayerId) fail('Choisis un jeu multijoueur Chibasko Games.')
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(multiplayerId)) fail('Identifiant catalogue invalide.')
  }
  if (body.is_published !== undefined && typeof body.is_published !== 'boolean') fail('Publication invalide.')
  if (body.is_beta !== undefined && typeof body.is_beta !== 'boolean') fail('Bêta invalide.')
  const categories = body.category_ids ?? []
  if (!Array.isArray(categories) || categories.some(id => typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) fail('Catégories invalides.')
  const rawDate=optionalText(body.release_date_text)
  const date=isoCatalogueDate(rawDate)
  if(rawDate&&!date&&rawDate!==existing?.release_date_text)fail('Choisissez une date de sortie valide au format YYYY-MM-DD.')
  const assignment=Object.hasOwn(body,'developer_account_id')
  const owner=body.developer_account_id
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
  if(assignment&&owner!==null&&(typeof owner!=='string'||!uuid.test(owner)))fail('Compte développeur invalide.')
  const expected=body.expected_owner_ids??[]
  if(assignment&&(!Array.isArray(expected)||expected.some(id=>typeof id!=='string'||!uuid.test(id))||expected.length>50||new Set(expected).size!==expected.length||existing&&!Object.hasOwn(body,'expected_owner_ids')))fail('Rechargez le rattachement avant de le modifier.')
  const payload = {
    title, slug, game_type: gameType, game_url: gameUrl, multiplayer_game_id: multiplayerId,
    is_beta: body.is_beta ?? false,
    is_published: body.is_published ?? (gameType === 'classic'),
    thumbnail_url: optionalText(body.thumbnail_url), description: optionalText(body.description),
    developer_name: optionalText(body.developer_name), release_date_text: date??rawDate,
    mobile_compatible: optionalText(body.mobile_compatible), technology: optionalText(body.technology),
    ...(Object.hasOwn(body,'provider_name')?{provider_name:optionalText(body.provider_name)}:{}), ...(Object.hasOwn(body,'source_page_url')?{source_page_url:optionalText(body.source_page_url)}:{}),
  } satisfies TablesInsert<'games'>
  return { payload, categoryIds: [...new Set(categories as string[])],assignment:{requested:assignment,owner:owner as string|null|undefined,expected:expected as string[]} }
}
