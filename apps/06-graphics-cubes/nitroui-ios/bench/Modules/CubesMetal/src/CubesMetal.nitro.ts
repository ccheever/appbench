import { iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/CubesMetal'

@iOS({ language: 'swift', implementation: { className: 'HybridCubesMetal' } })
export declare class CubesMetal extends View {
  public constructor()
  cubeCount: number
}
