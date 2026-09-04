import React, { useState, useRef, useEffect, useCallback } from 'react'
import { api } from '../services/api'

const MAX_TAP_RECORD_MS = 10000
const MAX_HOTKEY_RECORD_MS = 90000

function MicIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <rect x="9" y="4" width="6" height="10" rx="3" stroke="currentColor" strokeWidth="2" />
      <path d="M6 11a6 6 0 0 0 12 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 17v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 20h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function SpeakerIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path d="M4 10h4l5-4v12l-5-4H4z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M17 9a4 4 0 0 1 0 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M19.5 7a7 7 0 0 1 0 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export default function VoiceOrb({ studentId, onResult, speakText }) {
  const WAVE_BARS = [8, 14, 22, 16, 10, 18, 26, 20, 12, 18, 24, 17, 9]
  const [isRecording, setIsRecording] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isHotkeyActive, setIsHotkeyActive] = useState(false)
  const [voiceError, setVoiceError] = useState('')

  const mediaRecorder = useRef(null)
  const activeStream = useRef(null)
  const recordTimeout = useRef(null)
  const chunks = useRef([])
  const audioPlayer = useRef(new Audio())
  const pressedKeysRef = useRef(new Set())
  const isHotkeyHeldRef = useRef(false)
  const generationSessionRef = useRef(0)

  const clearRecordTimeout = () => {
    if (recordTimeout.current) {
      window.clearTimeout(recordTimeout.current)
      recordTimeout.current = null
    }
  }

  const releaseStream = () => {
    if (activeStream.current) {
      activeStream.current.getTracks().forEach((track) => track.stop())
      activeStream.current = null
    }
  }

  const stopSpeaking = useCallback(() => {
    if (audioPlayer.current) {
      try {
        audioPlayer.current.pause()
        audioPlayer.current.currentTime = 0
        audioPlayer.current.removeAttribute('src')
        audioPlayer.current.load()
      } catch (_) {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch (_) {}
    }
    setIsSpeaking(false)
  }, [])

  const stopRecordingSession = useCallback(() => {
    clearRecordTimeout()
    const recorder = mediaRecorder.current
    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop()
      } catch (e) {
        console.warn('Recorder stop error:', e)
      }
    }
    setIsRecording(false)
    setIsHotkeyActive(false)
  }, [])


  const fallbackSpeech = useCallback((text, sessionId) => {
    if (sessionId !== undefined && generationSessionRef.current !== sessionId) return
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(text)
        utterance.onend = () => {
          if (sessionId === undefined || generationSessionRef.current === sessionId) {
            setIsSpeaking(false)
          }
        }
        utterance.onerror = () => setIsSpeaking(false)
        window.speechSynthesis.speak(utterance)
        return
      } catch (e) {
        console.warn('Browser speech synthesis fallback failed:', e)
      }
    }
    setIsSpeaking(false)
  }, [])

  const handleTTS = useCallback(async (text, sessionId) => {
    if (!text) return
    if (sessionId !== undefined && generationSessionRef.current !== sessionId) return

    const trimmedText = String(text || '').trim()
    if (!trimmedText) return

    const ttsText = trimmedText.length > 1000 ? `${trimmedText.slice(0, 1000)}...` : trimmedText
    setIsSpeaking(true)

    try {
      const audioUrl = await api.textToSpeech(ttsText)
      if (sessionId !== undefined && generationSessionRef.current !== sessionId) {
        return
      }

      audioPlayer.current.onended = null
      audioPlayer.current.onerror = null
      audioPlayer.current.src = audioUrl

      const playPromise = audioPlayer.current.play()
      if (playPromise !== undefined) {
        playPromise.catch((playErr) => {
          if (sessionId !== undefined && generationSessionRef.current !== sessionId) return
          console.warn('Audio element play failed, falling back to speech synthesis:', playErr)
          fallbackSpeech(ttsText, sessionId)
        })
      }

      audioPlayer.current.onended = () => {
        if (sessionId === undefined || generationSessionRef.current === sessionId) {
          setIsSpeaking(false)
        }
      }

      audioPlayer.current.onerror = () => {
        if (sessionId !== undefined && generationSessionRef.current !== sessionId) return
        fallbackSpeech(ttsText, sessionId)
      }
    } catch (err) {
      if (sessionId !== undefined && generationSessionRef.current !== sessionId) return
      console.warn('TTS API failed, falling back to speech synthesis:', err)
      fallbackSpeech(ttsText, sessionId)
    }
  }, [fallbackSpeech])

  const handleSTT = useCallback(async (blob, sessionId) => {
    try {
      const { text } = await api.speechToText(blob)
      if (generationSessionRef.current !== sessionId) return

      const question = String(text || '').trim()
      if (!question) {
        const fallback = 'I could not hear you clearly. Hold Ctrl+Win while speaking and release to send.'
        setVoiceError(fallback)
        handleTTS(fallback, sessionId)
        return
      }

      // Step 2: Chat query
      const { answer, chat_id } = await api.chatQuery(studentId, question, 'voice')
      if (generationSessionRef.current !== sessionId) return

      onResult({ question, answer, chatId: chat_id })

      // Step 3: Speak back response
      handleTTS(answer, sessionId)
    } catch (err) {
      if (generationSessionRef.current !== sessionId) return
      console.error('STT/Chat failed', err)
      const fallback = 'I had trouble processing that. Please try once more.'
      setVoiceError(fallback)
      handleTTS(fallback, sessionId)
    }
  }, [studentId, onResult, handleTTS])

  const startRecordingSession = useCallback(async ({ isHotkey = false } = {}) => {
    // If currently speaking or generating, immediately interrupt and stop responding!
    stopSpeaking()
    generationSessionRef.current += 1
    const currentSessionId = generationSessionRef.current

    setIsProcessing(false)
    setVoiceError('')

    if (mediaRecorder.current && mediaRecorder.current.state === 'recording') {
      return
    }

    try {
      if (!studentId) {
        setVoiceError('Student session missing. Please log in again.')
        return
      }

      if (typeof MediaRecorder === 'undefined') {
        setVoiceError('Recording is not supported in this browser.')
        return
      }

      releaseStream()

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      activeStream.current = stream
      const recorder = new MediaRecorder(stream)
      mediaRecorder.current = recorder
      chunks.current = []

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunks.current.push(e.data)
        }
      }

      recorder.onstop = async () => {
        clearRecordTimeout()

        const blob = new Blob(chunks.current, { type: 'audio/webm' })
        releaseStream()

        // If user already started a newer session, ignore old recording
        if (generationSessionRef.current !== currentSessionId) {
          return
        }

        if (!blob.size || blob.size < 300) {
          setVoiceError('No speech detected. Hold Ctrl+Win while talking.')
          return
        }

        setIsProcessing(true)
        await handleSTT(blob, currentSessionId)
        if (generationSessionRef.current === currentSessionId) {
          setIsProcessing(false)
        }
      }

      recorder.start(150)
      setIsRecording(true)
      if (isHotkey) {
        setIsHotkeyActive(true)
      }

      clearRecordTimeout()
      const maxMs = isHotkey ? MAX_HOTKEY_RECORD_MS : MAX_TAP_RECORD_MS
      recordTimeout.current = window.setTimeout(() => {
        stopRecordingSession()
      }, maxMs)
    } catch (err) {
      console.error('Mic access failed', err)
      setVoiceError('Microphone access denied or unavailable.')
      releaseStream()
      setIsRecording(false)
      setIsHotkeyActive(false)
    }
  }, [studentId, stopSpeaking, stopRecordingSession, handleSTT])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearRecordTimeout()
      releaseStream()
      stopSpeaking()

      const recorder = mediaRecorder.current
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch (_) {}
      }
    }
  }, [stopSpeaking])

  // Handle speakText prop changes (e.g. greeting on login)
  useEffect(() => {
    if (!speakText) return

    generationSessionRef.current += 1
    const sid = generationSessionRef.current

    const timerId = window.setTimeout(() => {
      handleTTS(speakText, sid)
    }, 0)

    return () => {
      window.clearTimeout(timerId)
    }
  }, [speakText, handleTTS])

  // Global Keyboard Event Listener for Ctrl + Windows key (Push-to-Talk)
  useEffect(() => {
    const isControlKey = (e) =>
      e.key === 'Control' ||
      e.code === 'ControlLeft' ||
      e.code === 'ControlRight' ||
      e.ctrlKey

    const isWindowsKey = (e) =>
      e.key === 'Meta' ||
      e.key === 'OS' ||
      e.code === 'MetaLeft' ||
      e.code === 'MetaRight' ||
      e.code === 'OSLeft' ||
      e.code === 'OSRight' ||
      e.metaKey

    const handleKeyDown = (e) => {
      pressedKeysRef.current.add(e.code || e.key)

      const ctrlActive =
        e.ctrlKey ||
        isControlKey(e) ||
        pressedKeysRef.current.has('ControlLeft') ||
        pressedKeysRef.current.has('ControlRight') ||
        pressedKeysRef.current.has('Control')

      const winActive =
        e.metaKey ||
        isWindowsKey(e) ||
        pressedKeysRef.current.has('MetaLeft') ||
        pressedKeysRef.current.has('MetaRight') ||
        pressedKeysRef.current.has('Meta') ||
        pressedKeysRef.current.has('OS')

      // Also support Ctrl+Space as an alternative convenient hotkey
      const spaceActive = ctrlActive && (e.code === 'Space' || e.key === ' ')

      if ((ctrlActive && winActive) || spaceActive) {
        try {
          e.preventDefault()
          e.stopPropagation()
        } catch (_) {}

        if (e.repeat) return

        if (!isHotkeyHeldRef.current) {
          isHotkeyHeldRef.current = true

          // Stop any active or pending speech immediately
          stopSpeaking()

          // Start listening immediately
          startRecordingSession({ isHotkey: true })
        }
      }
    }

    const handleKeyUp = (e) => {
      const code = e.code || e.key
      pressedKeysRef.current.delete(code)

      const isCtrlRel =
        e.key === 'Control' ||
        e.code === 'ControlLeft' ||
        e.code === 'ControlRight'

      const isWinRel =
        e.key === 'Meta' ||
        e.key === 'OS' ||
        e.code === 'MetaLeft' ||
        e.code === 'MetaRight'

      const isSpaceRel = e.code === 'Space' || e.key === ' '

      if (isCtrlRel || isWinRel || isSpaceRel) {
        if (isHotkeyHeldRef.current) {
          isHotkeyHeldRef.current = false
          // User released the key combination: stop listening and send for response
          stopRecordingSession()
        }
      }
    }

    const handleBlur = () => {
      pressedKeysRef.current.clear()
      if (isHotkeyHeldRef.current) {
        isHotkeyHeldRef.current = false
        stopRecordingSession()
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    window.addEventListener('keyup', handleKeyUp, { capture: true })
    window.addEventListener('blur', handleBlur)

    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
      window.removeEventListener('keyup', handleKeyUp, { capture: true })
      window.removeEventListener('blur', handleBlur)
    }
  }, [startRecordingSession, stopRecordingSession, stopSpeaking])

  const toggleRecording = async () => {
    if (isProcessing) return

    if (isRecording) {
      stopRecordingSession()
    } else {
      await startRecordingSession({ isHotkey: false })
    }
  }

  const waveformStateClass = isRecording
    ? 'voice-wave--recording'
    : isProcessing
      ? 'voice-wave--processing'
    : isSpeaking
      ? 'voice-wave--speaking'
      : 'voice-wave--idle'

  const statusText = isRecording
    ? isHotkeyActive
      ? 'Listening... (Release Ctrl+Win to send)'
      : 'Listening... (Tap to stop)'
    : isProcessing
      ? 'Thinking...'
    : isSpeaking
      ? 'Speaking (Hold Ctrl+Win to interrupt)'
      : 'Hold Ctrl+Win to talk (or Tap)'

  return (
    <div className="fixed bottom-3 md:bottom-5 left-1/2 -translate-x-1/2 z-50 w-[min(88vw,32rem)] pointer-events-none flex flex-col items-center">
      <button
        type="button"
        onClick={toggleRecording}
        title={statusText}
        className={`voice-wave-shell ${waveformStateClass} pointer-events-auto shadow-2xl transition-all`}
      >
        <span className="voice-wave-panel" />

        <span className="voice-wave-bars voice-wave-bars--left" aria-hidden="true">
          {WAVE_BARS.map((height, idx) => (
            <span
              key={`left-${idx}`}
              className="voice-wave-bar"
              style={{ height: `${height}px`, animationDelay: `${idx * 0.05}s` }}
            />
          ))}
        </span>

        <span className="voice-wave-bars voice-wave-bars--right" aria-hidden="true">
          {[...WAVE_BARS].reverse().map((height, idx) => (
            <span
              key={`right-${idx}`}
              className="voice-wave-bar"
              style={{ height: `${height}px`, animationDelay: `${idx * 0.05}s` }}
            />
          ))}
        </span>

        <span className="voice-wave-center">
          {isSpeaking ? (
            <SpeakerIcon className="h-5 w-5 text-indigo-200" />
          ) : isRecording ? (
            <MicIcon className="h-5 w-5 text-rose-300 animate-pulse" />
          ) : isProcessing ? (
            <SpeakerIcon className="h-5 w-5 text-indigo-300 animate-spin" />
          ) : (
            <MicIcon className="h-5 w-5" />
          )}
        </span>
      </button>

      <div className="mt-1.5 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#121422]/90 border border-[#2b2e48]/80 text-[11px] backdrop-blur-md pointer-events-auto">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isRecording
              ? 'bg-rose-500 animate-ping'
              : isSpeaking
                ? 'bg-indigo-400 animate-pulse'
              : isProcessing
                ? 'bg-amber-400'
                : 'bg-emerald-500'
          }`}
        />
        <span className="text-gray-300 font-medium">{statusText}</span>
        {!isRecording && !isSpeaking && !isProcessing && (
          <span className="hidden sm:inline-block text-[10px] text-indigo-300/80 bg-indigo-950/60 px-1 rounded border border-indigo-800/40 font-mono">
            Ctrl + ⊞ Win
          </span>
        )}
      </div>

      {voiceError && (
        <p className="mt-1 text-center text-[11px] text-rose-300 bg-rose-950/80 px-2 py-0.5 rounded border border-rose-800/50 pointer-events-none">
          {voiceError}
        </p>
      )}
    </div>
  )
}

