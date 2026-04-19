
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import {useRef, useState, useCallback, useMemo, useEffect} from 'react'
import c from 'clsx'
import {
  snapPhoto,
  setMode,
  deletePhoto,
  makeGif,
  hideGif,
  showGifPreview,
  hideGifPreview,
  downloadAllAsZip,
  setCustomPrompt,
} from '../lib/actions'
import useStore from '../lib/store'
import imageData from '../lib/imageData'
import modes from '../lib/modes'

const canvas = document.createElement('canvas')
const ctx = canvas.getContext('2d')

export default function App() {
  const photos = useStore.use.photos()
  const customPrompt = useStore.use.customPrompt()
  const activeMode = useStore.use.activeMode()
  const gifInProgress = useStore.use.gifInProgress()
  const gifUrl = useStore.use.gifUrl()
  const isPreviewingGif = useStore.use.isPreviewingGif()
  const inputDelay = useStore.use.inputDelay()
  const outputDelay = useStore.use.outputDelay()
  
  const [videoActive, setVideoActive] = useState(false)
  const [didInitVideo, setDidInitVideo] = useState(false)
  const [focusedId, setFocusedId] = useState(null)
  const [didJustSnap, setDidJustSnap] = useState(false)
  const [showCustomPrompt, setShowCustomPrompt] = useState(false)
  const [focusIndicator, setFocusIndicator] = useState({ x: 0, y: 0, visible: false })
  const [previewFrame, setPreviewFrame] = useState(0)
  const [facingMode, setFacingMode] = useState('user')
  const [isMirrored, setIsMirrored] = useState(true)
  
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [hoveredModeKey, setHoveredModeKey] = useState(null)
  
  const videoRef = useRef(null)
  const audioCtxRef = useRef(null)

  const playSound = (type) => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)()
    }
    const ctx = audioCtxRef.current
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    if (type === 'boom') {
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(160, ctx.currentTime)
      osc.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.35)
      gain.gain.setValueAtTime(0.5, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35)
    } else {
      osc.type = 'sine'
      osc.frequency.setValueAtTime(440, ctx.currentTime)
      gain.gain.setValueAtTime(0.1, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1)
    }

    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.4)
  }

  const vibrate = (ms) => {
    if (navigator.vibrate) navigator.vibrate(ms)
  }

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'TEXTAREA') return
      if (e.code === 'Space' && videoActive) {
        e.preventDefault()
        performCapture()
      }
      if (e.code === 'KeyC') toggleCamera()
      if (e.code === 'KeyM') setIsMirrored(prev => !prev)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [videoActive])

  useEffect(() => {
    if (!isPreviewingGif) return
    const readyPhotos = photos.filter(p => !p.isBusy)
    if (readyPhotos.length === 0) return

    let timeout
    const nextFrame = () => {
      setPreviewFrame(prev => {
        const isCurrentlyOutput = prev % 2 !== 0
        const currentPhotoIndex = Math.floor(prev / 2)
        const next = (prev + 1) % (readyPhotos.length * 2)
        
        const delay = isCurrentlyOutput ? inputDelay : outputDelay
        timeout = setTimeout(nextFrame, delay)
        return next
      })
    }

    timeout = setTimeout(nextFrame, outputDelay)
    return () => clearTimeout(timeout)
  }, [isPreviewingGif, photos, inputDelay, outputDelay])

  const previewImage = useMemo(() => {
    if (!isPreviewingGif) return null
    const readyPhotos = photos.filter(p => !p.isBusy)
    if (readyPhotos.length === 0) return null
    const photoIndex = Math.floor(previewFrame / 2) % readyPhotos.length
    const isOutput = previewFrame % 2 !== 0
    const photoId = readyPhotos[photoIndex].id
    return isOutput ? imageData.outputs[photoId] : imageData.inputs[photoId]
  }, [isPreviewingGif, previewFrame, photos])

  const startVideo = async (mode = facingMode) => {
    setDidInitVideo(true)
    try {
      if (videoRef.current?.srcObject) {
        videoRef.current.srcObject.getTracks().forEach(track => track.stop())
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: {ideal: 1080}, height: {ideal: 1080}, facingMode: {ideal: mode} },
        audio: false
      })
      setVideoActive(true)
      videoRef.current.srcObject = stream
      videoRef.current.onloadedmetadata = () => {
        videoRef.current.play().catch(e => console.error("Play error", e))
      }
      const track = stream.getVideoTracks()[0]
      const settings = track.getSettings()
      canvas.width = Math.min(settings.width, settings.height)
      canvas.height = canvas.width
    } catch (err) {
      console.error("Camera error", err)
      alert("Kamera konnte nicht gestartet werden.")
    }
  }

  const toggleCamera = () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user'
    setFacingMode(nextMode)
    startVideo(nextMode)
  }

  const handleFocus = async (e) => {
    if (!videoRef.current || !videoActive) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    setFocusIndicator({ x, y, visible: true })
    setTimeout(() => setFocusIndicator(prev => ({ ...prev, visible: false })), 800)
    const track = videoRef.current.srcObject?.getVideoTracks()[0]
    if (track && track.applyConstraints) {
      try {
        const normX = isMirrored ? 1 - (x / rect.width) : (x / rect.width)
        await track.applyConstraints({ advanced: [{ pointsOfInterest: [{ x: normX, y: y / rect.height }] }] })
      } catch (e) {}
    }
  }

  const performCapture = () => {
    const video = videoRef.current
    if (!video) return
    const {videoWidth, videoHeight} = video
    const squareSize = canvas.width
    const sourceSize = Math.min(videoWidth, videoHeight)
    const sourceX = (videoWidth - sourceSize) / 2
    const sourceY = (videoHeight - sourceSize) / 2
    
    playSound('boom')
    vibrate(150)
    setDidJustSnap(true)
    setTimeout(() => setDidJustSnap(false), 500)

    ctx.clearRect(0, 0, squareSize, squareSize)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (isMirrored) {
      ctx.scale(-1, 1)
      ctx.drawImage(video, sourceX, sourceY, sourceSize, sourceSize, -squareSize, 0, squareSize, squareSize)
    } else {
      ctx.drawImage(video, sourceX, sourceY, sourceSize, sourceSize, 0, 0, squareSize, squareSize)
    }
    
    snapPhoto(canvas.toDataURL('image/jpeg'))
  }

  const downloadImage = () => {
    const url = gifUrl || imageData.outputs[focusedId]
    const a = document.createElement('a')
    a.href = url
    a.download = `fotobox-${Date.now()}.${gifUrl ? 'gif' : 'png'}`
    a.click()
  }

  const shareImage = async () => {
    const url = gifUrl || imageData.outputs[focusedId]
    try {
      const blob = await (await fetch(url)).blob()
      const file = new File([blob], 'fotobox.png', { type: blob.type })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Meine CRAzY FotoBOX Kreation',
        })
      } else {
        alert('Teilen wird von diesem Browser nicht unterstützt. Bitte Bild speichern.')
      }
    } catch (e) {
      console.error(e)
    }
  }

  const categories = ['Artistic', 'Thematic', 'Text Overlays', 'Frames', 'Overlays'];
  const groupedModes = useMemo(() => {
    const groups = {};
    Object.entries(modes).forEach(([key, m]) => {
      const cat = m.category || 'Artistic';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push({ key, ...m });
    });
    return groups;
  }, []);

  const displayedModeInfo = useMemo(() => {
    const key = hoveredModeKey || activeMode
    if (key === 'custom') return { name: 'Eigener Effekt', prompt: customPrompt || 'Beschreibe deinen Effekt...' }
    return modes[key]
  }, [hoveredModeKey, activeMode, customPrompt])

  return (
    <main>
      <div className="videoArea" onClick={() => { setIsMenuOpen(false); }}>
        
        {videoActive && (
          <div className="topNav" onClick={e => e.stopPropagation()}>
            <div className="dropdownWrapper">
              <button 
                className={c("dropdownToggle", { active: isMenuOpen })} 
                onClick={() => setIsMenuOpen(!isMenuOpen)}
              >
                <span className="icon">auto_fix_high</span>
                <span>Effekte ({Object.keys(modes).length + 1})</span>
              </button>
              
              {isMenuOpen && (
                <div className="dropdownMenu">
                  <div className="categorySection">
                    <div className="categoryHeader">Basic</div>
                    <button 
                      className={c("menuItem", { active: activeMode === 'custom' })}
                      onClick={() => { setMode('custom'); setShowCustomPrompt(true); setIsMenuOpen(false); }}
                      onMouseEnter={() => setHoveredModeKey('custom')}
                      onMouseLeave={() => setHoveredModeKey(null)}
                    >
                      <span className="emoji">✏️</span> Studio (Eigener...)
                    </button>
                  </div>
                  
                  {categories.map(cat => groupedModes[cat] && (
                    <div key={cat} className="categorySection">
                      <div className="categoryHeader">{cat}</div>
                      {groupedModes[cat].map(({key, emoji, name}) => (
                        <button 
                          key={key} 
                          className={c("menuItem", { active: activeMode === key })}
                          onClick={() => { setMode(key); setIsMenuOpen(false); }}
                          onMouseEnter={() => setHoveredModeKey(key)}
                          onMouseLeave={() => setHoveredModeKey(null)}
                        >
                          <span className="emoji">{emoji}</span> {name}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="infoPanel">
              {displayedModeInfo && (
                <div className="infoContent">
                  <span className="infoTitle">{displayedModeInfo.name}</span>
                  <p className="infoPrompt">{displayedModeInfo.prompt}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {showCustomPrompt && (
          <div className="customPrompt" onClick={e => e.stopPropagation()}>
            <textarea
              autoFocus
              placeholder="Was soll die KI malen?"
              value={customPrompt}
              onChange={e => setCustomPrompt(e.target.value)}
              onBlur={() => setShowCustomPrompt(false)}
              onKeyDown={e => e.key === 'Enter' && setShowCustomPrompt(false)}
            />
          </div>
        )}

        <div className="stage">
          <div className="videoWrapper" onClick={handleFocus}>
            <video ref={videoRef} muted autoPlay playsInline className={c({ mirrored: isMirrored })} />
            
            {focusIndicator.visible && (
              <div className="focusTarget" style={{ top: focusIndicator.y, left: focusIndicator.x }}>
                <div className="corner tl"></div><div className="corner tr"></div>
                <div className="corner bl"></div><div className="corner br"></div>
              </div>
            )}
            
            {didJustSnap && <div className="flash" />}
            
            {videoActive && (
              <>
                <div className="cameraControls">
                  <button className="ctrlBtn" onClick={(e) => { e.stopPropagation(); toggleCamera(); }} title="Kamera (C)">
                    <span className="icon">flip_camera_ios</span>
                  </button>
                  <button className={c('ctrlBtn', {active: isMirrored})} onClick={(e) => { e.stopPropagation(); setIsMirrored(m => !m); }} title="Spiegeln (M)">
                    <span className="icon">mirror</span>
                    <span className="label">mirror</span>
                  </button>
                </div>
                <div className="shutterContainer">
                  <button onClick={(e) => { e.stopPropagation(); performCapture(); }} className="shutter" title="Auslösen (Leertaste)">
                    <span className="icon">photo_camera</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {!videoActive && (
          <button className="startButton" onClick={() => startVideo()}>
            <h1>📸 CRAzY PFS FotoBOX</h1>
            <p>Tippen zum Starten</p>
          </button>
        )}

        {(focusedId || gifUrl || isPreviewingGif) && (
          <div className="overlayModal" onClick={() => { hideGif(); setFocusedId(null); }}>
            <div className="modalContent" onClick={e => e.stopPropagation()}>
              <button className="modalClose" onClick={() => { hideGif(); setFocusedId(null); }}>
                <span className="icon">close</span>
              </button>
              <div className="modalImageFrame">
                <img src={gifUrl || (isPreviewingGif ? previewImage : imageData.outputs[focusedId])} alt="Generiertes Bild" />
                {isPreviewingGif && <div className="previewBadge">VORSCHAU</div>}
              </div>
              <div className="modalActions">
                {isPreviewingGif ? (
                  <button className="modalBtn download" onClick={() => { hideGifPreview(); makeGif(); }}>
                    <span className="icon">gif</span> Jetzt GIF erstellen
                  </button>
                ) : (
                  <>
                    <button className="modalBtn download" onClick={downloadImage}>
                      <span className="icon">download</span> Speichern
                    </button>
                    <button className="modalBtn share" onClick={shareImage}>
                      <span className="icon">share</span> Teilen
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="gallery">
        <div className="galleryScroll">
          {photos.map(({id, mode, isBusy}) => (
            <div className={c('galleryItem', {isBusy})} key={id}>
              <button className="itemDelete" onClick={(e) => { e.stopPropagation(); deletePhoto(id); }}>
                <span className="icon">delete</span>
              </button>
              <div className="itemThumb" onClick={() => !isBusy && setFocusedId(id)}>
                <img src={isBusy ? imageData.inputs[id] : imageData.outputs[id]} alt="Thumbnail" />
                {isBusy && (
                  <div className="busyOverlay">
                    <div className="scanner" />
                    <span>DIE KI MALT...</span>
                  </div>
                )}
                <span className="itemEmoji">{mode === 'custom' ? '✏️' : (modes[mode]?.emoji || '✨')}</span>
              </div>
            </div>
          ))}
          {photos.length === 0 && videoActive && <p className="hint">Löse die Kamera aus!</p>}
        </div>
        {photos.some(p => !p.isBusy) && (
          <div className="gifSection">
            <button className="zipBtn" onClick={downloadAllAsZip} title="Alle Bilder als ZIP downloaden">
              <span className="icon">folder_zip</span>
              <span>ZIP</span>
            </button>
            <button className="previewBtn" onClick={showGifPreview}>
              <span className="icon">visibility</span> Vorschau
            </button>
            <button className={c("gifFancyBtn", { loading: gifInProgress })} onClick={makeGif} disabled={gifInProgress}>
              <span className="icon">{gifInProgress ? 'sync' : 'auto_awesome_motion'}</span>
              <span>{gifInProgress ? 'ERSTELLE...' : 'ALLE ALS GIF'}</span>
            </button>
          </div>
        )}
      </div>
    </main>
  )
}
