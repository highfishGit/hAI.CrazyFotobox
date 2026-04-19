
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import {GIFEncoder, quantize, applyPalette} from 'https://unpkg.com/gifenc'
import JSZip from 'jszip'
import useStore from './store'
import imageData from './imageData'
import gen from './llm'
import modes from './modes'

const get = useStore.getState
const set = useStore.setState
const gifSize = 512
const model = 'gemini-2.5-flash-image'

export const init = () => {
  if (get().didInit) {
    return
  }

  set(state => {
    state.didInit = true
  })
}

export const downloadAllAsZip = async () => {
  const {photos} = get()
  const readyPhotos = photos.filter(p => !p.isBusy)
  if (readyPhotos.length === 0) return

  const zip = new JSZip()
  const folder = zip.folder('fotobox-export')

  readyPhotos.forEach((photo, index) => {
    const input = imageData.inputs[photo.id]
    const output = imageData.outputs[photo.id]
    
    if (input) {
      const inputData = input.split(',')[1]
      folder.file(`photo-${index + 1}-original.jpg`, inputData, {base64: true})
    }
    
    if (output) {
      const outputData = output.split(',')[1]
      folder.file(`photo-${index + 1}-ki-effekt.png`, outputData, {base64: true})
    }
  })

  const content = await zip.generateAsync({type: 'blob'})
  const url = URL.createObjectURL(content)
  const a = document.createElement('a')
  a.href = url
  a.download = `fotobox-alle-bilder-${Date.now()}.zip`
  a.click()
  URL.revokeObjectURL(url)
}

export const snapPhoto = async b64 => {
  const id = crypto.randomUUID()
  const {activeMode, customPrompt} = get()
  imageData.inputs[id] = b64

  set(state => {
    state.photos.unshift({id, mode: activeMode, isBusy: true})
  })

  const result = await gen({
    model,
    prompt: activeMode === 'custom' ? customPrompt : modes[activeMode].prompt,
    inputFile: b64
  })

  imageData.outputs[id] = result

  set(state => {
    state.photos = state.photos.map(photo =>
      photo.id === id ? {...photo, isBusy: false} : photo
    )
  })
}

export const deletePhoto = id => {
  set(state => {
    state.photos = state.photos.filter(photo => photo.id !== id)
  })

  delete imageData.inputs[id]
  delete imageData.outputs[id]
}

export const setMode = mode =>
  set(state => {
    state.activeMode = mode
  })

const processImageToCanvas = async (base64Data, size) => {
  const img = new Image()
  await new Promise((resolve, reject) => {
    img.onload = resolve
    img.onerror = reject
    img.src = base64Data
  })

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  canvas.width = size
  canvas.height = size

  const imgAspect = img.width / img.height
  const canvasAspect = 1

  let drawWidth
  let drawHeight
  let drawX
  let drawY

  if (imgAspect > canvasAspect) {
    drawHeight = size
    drawWidth = drawHeight * imgAspect
    drawX = (size - drawWidth) / 2
    drawY = 0
  } else {
    drawWidth = size
    drawHeight = drawWidth / imgAspect
    drawX = 0
    drawY = (size - drawHeight) / 2
  }

  ctx.clearRect(0, 0, size, size)
  ctx.drawImage(img, drawX, drawY, drawWidth, drawHeight)

  return ctx.getImageData(0, 0, size, size)
}

const addFrameToGif = (gif, imageData, size, delay) => {
  const palette = quantize(imageData.data, 256)
  const indexed = applyPalette(imageData.data, palette)

  gif.writeFrame(indexed, size, size, {
    palette,
    delay
  })
}

export const makeGif = async () => {
  const {photos, inputDelay, outputDelay} = get()

  set(state => {
    state.gifInProgress = true
  })

  try {
    const gif = new GIFEncoder()
    const readyPhotos = photos.filter(photo => !photo.isBusy)

    for (const photo of readyPhotos) {
      const inputImageData = await processImageToCanvas(
        imageData.inputs[photo.id],
        gifSize
      )
      addFrameToGif(gif, inputImageData, gifSize, inputDelay)

      const outputImageData = await processImageToCanvas(
        imageData.outputs[photo.id],
        gifSize
      )
      addFrameToGif(gif, outputImageData, gifSize, outputDelay)
    }

    gif.finish()

    const gifUrl = URL.createObjectURL(
      new Blob([gif.buffer], {type: 'image/gif'})
    )

    set(state => {
      state.gifUrl = gifUrl
    })
  } catch (error) {
    console.error('Error creating GIF:', error)
    return null
  } finally {
    set(state => {
      state.gifInProgress = false
    })
  }
}

export const showGifPreview = () => set({isPreviewingGif: true})
export const hideGifPreview = () => set({isPreviewingGif: false})

export const hideGif = () =>
  set(state => {
    state.gifUrl = null
    state.isPreviewingGif = false
  })

export const setCustomPrompt = prompt =>
  set(state => {
    state.customPrompt = prompt
  })

export const setInputDelay = delay => set({inputDelay: delay})
export const setOutputDelay = delay => set({outputDelay: delay})

init()
