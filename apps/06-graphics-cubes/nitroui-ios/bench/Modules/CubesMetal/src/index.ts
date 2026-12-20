import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { CubesMetal } from './CubesMetal.nitro'

export interface CubesMetalViewProps extends SharedViewProps {
  cubeCount?: number
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    CubesMetalView: { view: CubesMetal; props: CubesMetalViewProps }
  }
}

export const CubesMetalView = registerView('CubesMetalView', () => new CubesMetal(), {
  ...viewPropsSetters,
  cubeCount: (view, count) => { view.cubeCount = count ?? 1000 },
})
