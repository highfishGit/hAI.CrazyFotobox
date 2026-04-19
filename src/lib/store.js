
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import 'immer'
import {create} from 'zustand'
import {immer} from 'zustand/middleware/immer'
import {createSelectorFunctions} from 'auto-zustand-selectors-hook'
import modes from './modes'

export default createSelectorFunctions(
  create(
    immer(() => ({
      didInit: false,
      photos: [],
      activeMode: Object.keys(modes)[0],
      gifInProgress: false,
      gifUrl: null,
      isPreviewingGif: false,
      customPrompt: '',
      inputDelay: 333,
      outputDelay: 833
    }))
  )
)
