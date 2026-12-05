import { useCallback, useEffect, useRef, useState } from 'react'
import { friendlyError } from '../lib/errors'
import { supabase } from '../lib/supabase'

type Facing = 'environment' | 'user'
type Step = 'idle' | 'starting' | 'live' | 'preview' | 'sending'

const LONG_EDGE = 800 // px: about 60-120 KB as JPEG, plenty for officers to check
const MAX_CHARS = 390_000 // the server refuses data over 400,000 characters

/**
 * Cam rounds: take ONE photo with the device camera inside the page and send it.
 * Capture only: there is no file picker, so players cannot pick an old photo from
 * their gallery. Back camera first (photograph the item), Switch for the front one.
 * The photo is shown for a check (Retake or Send) before anything is sent.
 */
export function CamCapture({ roundId, onSent }: { roundId: string; onSent: (photo: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [step, setStep] = useState<Step>('idle')
  const [facing, setFacing] = useState<Facing>('environment')
  const [cameras, setCameras] = useState(0)
  const [ready, setReady] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setReady(false)
  }, [])

  useEffect(() => stop, [stop]) // camera off when the round ends or the screen changes

  async function open(face: Facing) {
    stop() // iOS refuses a second camera while the first is still running
    setError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot open the camera. Open the game link in Chrome or Safari (not inside the Teams app).')
      return
    }
    setStep('starting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: face }, width: { ideal: 1280 }, height: { ideal: 1280 } },
        audio: false,
      })
      streamRef.current = stream
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stop()
        setStep('idle')
      })
      setFacing(face)
      setStep('live')
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
      setCameras(devices.filter((d) => d.kind === 'videoinput').length)
    } catch (e) {
      setError(cameraError(e))
      setStep('idle')
    }
  }

  // attach the stream once the <video> is on screen
  useEffect(() => {
    const video = videoRef.current
    if (step !== 'live' || !video || !streamRef.current) return
    video.srcObject = streamRef.current
    video.play().catch(() => {})
  }, [step, facing])

  function capture() {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const scale = Math.min(1, LONG_EDGE / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    let data = canvas.toDataURL('image/jpeg', 0.6)
    if (data.length > MAX_CHARS) data = canvas.toDataURL('image/jpeg', 0.4)
    if (!data.startsWith('data:image/jpeg') || data.length > MAX_CHARS) {
      setError('That photo could not be saved. Try again.')
      return
    }
    setPhoto(data)
    stop()
    setStep('preview')
  }

  async function send() {
    if (!photo) return
    setStep('sending')
    setError(null)
    const { error: rpcError } = await supabase.rpc('submit_cam_photo', { p_round_id: roundId, p_photo: photo })
    if (!rpcError || rpcError.message.includes('already_submitted')) {
      onSent(photo)
      return
    }
    setError(friendlyError(rpcError))
    setStep('preview')
  }

  return (
    <div className="cam-capture">
      {step === 'live' || step === 'starting' ? (
        <>
          <div className="cam-frame">
            <video
              ref={videoRef}
              className={facing === 'user' ? 'mirrored' : undefined}
              playsInline
              muted
              autoPlay
              onLoadedData={() => setReady(true)}
              onPlaying={() => setReady(true)}
              aria-label="Camera preview"
            />
            {!ready && <p className="cam-wait" role="status">Opening the camera…</p>}
          </div>
          <div className="row cam-actions">
            {cameras > 1 && (
              <button type="button" disabled={!ready} onClick={() => open(facing === 'user' ? 'environment' : 'user')}>
                Switch to {facing === 'user' ? 'back' : 'front'} camera
              </button>
            )}
            <button type="button" className="primary" disabled={!ready} onClick={capture}>
              Take photo
            </button>
          </div>
        </>
      ) : step === 'preview' || step === 'sending' ? (
        <>
          <div className="cam-frame">
            <img src={photo ?? ''} alt="Your photo, not sent yet" />
          </div>
          <p className="hint">Check your photo. Not clear? Retake it. You can send only one photo.</p>
          <div className="row cam-actions">
            <button type="button" disabled={step === 'sending'} onClick={() => open(facing)}>
              Retake
            </button>
            <button type="button" className="primary" disabled={step === 'sending'} onClick={send}>
              {step === 'sending' ? 'Sending…' : 'Send photo'}
            </button>
          </div>
        </>
      ) : (
        <div className="row cam-actions">
          <button type="button" className="primary" onClick={() => open(facing)}>
            Open camera
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function cameraError(e: unknown) {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera access is blocked. Allow the camera for this site in your browser settings, then tap Open camera again.'
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'Your camera is busy (maybe Teams is using it). Turn off your Teams camera for a moment, or play on another device, then try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.'
  return 'Could not open the camera. Open the game link in Chrome or Safari (not inside the Teams app) and try again.'
}
