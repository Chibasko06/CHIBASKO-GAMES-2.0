import {compatibilityLabels,gameCompatibility} from '@/lib/gameCompatibility'
import { multiplayerCapacityLabel } from '@/lib/multiplayer/catalogue'

import {hasAvailableMultiplayer,type MultiplayerPresentation} from '@/lib/multiplayer/presentation'
export type GameBadgeData = MultiplayerPresentation & {is_beta?:boolean;mobile_compatible?:string|boolean|null}
export function GameBadges({ game,compatibility=false }: { game: GameBadgeData;compatibility?:boolean }) {
  const multiplayer = hasAvailableMultiplayer(game)
  if (!multiplayer && !game.is_beta && !compatibility) return null
  const capabilities = game.runtime_capabilities??undefined
  return <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
    {multiplayer && <>
      <span className="rounded-full border border-cyan-800 bg-cyan-950/40 px-3 py-1 text-cyan-200">Multijoueur</span>
      <span className="text-zinc-300">{multiplayerCapacityLabel(capabilities)}</span>
    </>}
    {compatibility&&<span className="compatibility-label rounded-full border border-zinc-700 px-3 py-1 text-zinc-300"><span className="sr-only">Appareils compatibles : </span>{compatibilityLabels[gameCompatibility(game.mobile_compatible)]}</span>}
    {game.is_beta && <span className="rounded-full border border-amber-800 bg-amber-950/30 px-3 py-1 text-amber-200">Bêta</span>}
  </div>
}
