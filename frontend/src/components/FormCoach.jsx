// The form check (lib/form-coach, store/useFormCoach.ts): the camera, the whole screen, one set.
// The phone stands on the floor or a shelf; you see yourself with the pose drawn over you, the rep
// count as large as the screen allows, the depth of the rep you are in, and one correction at a
// time, on screen and out loud. Finish reads the set back (reps, clean reps, tempo, range, what to
// work on) and writes it into the set it was opened from.
//
// Everything runs on the phone: the picture never leaves it (lib/form-coach/pose.ts).
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { useFormCoach } from '../store/useFormCoach.ts'
import { t, tn } from '../lib/i18n.js'
import { useWakeLock } from '../lib/wakelock.js'
import { setOverlayBack } from '../lib/back.js'
import { speak, voiceOpts } from '../lib/speech.js'
import { createPoseReader, BONES, JOINTS } from '../lib/form-coach/pose.ts'
import { createSession } from '../lib/form-coach/session.ts'
import { analyzerFor } from '../lib/form-coach/catalog.ts'
import { faultText, viewText } from '../lib/form-coach/faults.ts'
import { CLEAN } from '../lib/form-coach/summary.ts'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

const VOICE_KEY = 'gym_formcoach_voice'
const COUNTDOWN = 3
const voiceSaved = () => { try { return localStorage.getItem(VOICE_KEY) !== '0' } catch { return true } }
const fmtClock = sec => { const s = Math.max(0, Math.floor(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const fmt1 = x => (Math.round(x * 10) / 10).toFixed(1)
const cssVar = (el, name, fb) => { try { return getComputedStyle(el).getPropertyValue(name).trim() || fb } catch { return fb } }

/** Draws the pose over the picture, laid out the way the video is (object-fit: cover). */
function drawPose(canvas, video, pts, tone) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cw = canvas.clientWidth, ch = canvas.clientHeight
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  if (!pts || !video.videoWidth) return
  const vw = video.videoWidth, vh = video.videoHeight
  const k = Math.max(cw / vw, ch / vh)
  const dx = (cw - vw * k) / 2, dy = (ch - vh * k) / 2
  const at = p => [dx + p.x * vw * k, dy + p.y * vh * k]
  const ok = p => p && (p.visibility ?? 1) > 0.45
  const line = Math.max(3, Math.min(cw, ch) / 110)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // A dark halo under each line, so the skeleton reads on a light wall as well as a dark one.
  for (const [w, color] of [[line + 3, 'rgba(0,0,0,.45)'], [line, tone]]) {
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.beginPath()
    for (const [a, b] of BONES) {
      const p = pts[a], q = pts[b]
      if (!ok(p) || !ok(q)) continue
      const [x1, y1] = at(p), [x2, y2] = at(q)
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2)
    }
    ctx.stroke()
  }
  for (const i of JOINTS) {
    const p = pts[i]
    if (!ok(p)) continue
    const [x, y] = at(p)
    ctx.beginPath(); ctx.arc(x, y, line * 1.25, 0, Math.PI * 2)
    ctx.fillStyle = '#fff'; ctx.fill()
    ctx.lineWidth = 2; ctx.strokeStyle = tone; ctx.stroke()
  }
}

function useFullscreen(ref) {
  const [on, setOn] = useState(false)
  const can = typeof document !== 'undefined' && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled)
  useEffect(() => {
    const sync = () => setOn(!!(document.fullscreenElement || document.webkitFullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => { document.removeEventListener('fullscreenchange', sync); document.removeEventListener('webkitfullscreenchange', sync) }
  }, [])
  const toggle = useCallback(() => {
    const el = ref.current
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)
      else if (el) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)
    } catch { /* the browser said no */ }
  }, [ref])
  const exit = useCallback(() => {
    try { if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document) } catch { /* */ }
  }, [])
  return { can, on, toggle, exit }
}

function Stat({ label, value, unit }) {
  return <div className="fc-stat">
    <span className="fc-stat-v">{value}{unit ? <small>{unit}</small> : null}</span>
    <span className="fc-stat-l">{label}</span>
  </div>
}

function ScoreRing({ score }) {
  const R = 44, C = 2 * Math.PI * R
  const tone = score >= CLEAN ? 'good' : score >= 60 ? 'fair' : 'poor'
  return <div className={'fc-score ' + tone}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r={R} className="fc-score-bg" />
      <circle cx="50" cy="50" r={R} className="fc-score-fg" strokeDasharray={C} strokeDashoffset={C * (1 - Math.max(0, Math.min(100, score)) / 100)} />
    </svg>
    <div className="fc-score-in"><b>{score}</b><span>{t('Form score')}</span></div>
  </div>
}

function SummaryView({ sum, req, onSave, onRetry, onDiscard }) {
  const hold = sum.kind === 'hold'
  const top = sum.faults.slice(0, 3)
  return <div className="fc-summary">
    <div className="fc-sum-head">
      <span className="fc-kicker">{t('Form check')}</span>
      <h2 className="fc-sum-name">{req.name}</h2>
    </div>
    <ScoreRing score={sum.score} />
    <div className="fc-stats">
      {hold
        ? <>
          <Stat label={t('Held')} value={fmtClock(sum.holdSec)} />
          <Stat label={t('In good form')} value={fmtClock(sum.goodSec)} />
        </>
        : <>
          <Stat label={t('Reps')} value={sum.reps} />
          <Stat label={t('Clean reps')} value={sum.clean} />
          <Stat label={t('Lower (s)')} value={fmt1(sum.down)} />
          <Stat label={t('Pause at the bottom (s)')} value={fmt1(sum.pause)} />
          <Stat label={t('Lift (s)')} value={fmt1(sum.up)} />
          <Stat label={t('Time under tension')} value={fmt1(sum.tut)} unit="s" />
          <Stat label={t('Range of motion')} value={sum.rom} unit="°" />
          <Stat label={t('Consistency')} value={sum.consistency} unit="%" />
        </>}
    </div>
    {!hold && sum.partial > 0 && <p className="fc-note"><Icon name="info" />{t('Not counted, not deep enough: {0}', String(sum.partial))}</p>}
    <div className="fc-work">
      <h3>{top.length ? t('Work on') : t('Clean set')}</h3>
      {top.length
        ? <ul>{top.map(f => <li key={f.key}><Icon name="target" /><span>{faultText(f.key)}</span>
          <em>{hold ? '' : tn('{0} rep', '{0} reps', f.count)}</em></li>)}</ul>
        : <p className="fc-clean"><Icon name="checkCircle" />{t('No form faults seen. Keep it up.')}</p>}
    </div>
    <div className="fc-sum-actions">
      {req.onSave && <Button variant="primary" icon="check" onClick={onSave} disabled={hold ? sum.holdSec < 1 : sum.reps < 1}>{t('Save to the set')}</Button>}
      <div className="fc-sum-row">
        <Button variant="tinted" icon="reset" onClick={onRetry}>{t('Try again')}</Button>
        <Button variant="plain" onClick={onDiscard}>{t('Discard')}</Button>
      </div>
    </div>
  </div>
}

export default function FormCoach() {
  const req = useFormCoach(s => s.req)
  if (!req) return null
  return <FormCoachScreen req={req} />
}

function FormCoachScreen({ req }) {
  const close = useFormCoach(s => s.close)
  const S = useStore(s => s.S)
  const rootRef = useRef(null)
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const readerRef = useRef(null)
  const sessionRef = useRef(null)
  const stageRef = useRef('setup')
  const voiceRef = useRef(voiceSaved())
  const SRef = useRef(S)
  SRef.current = S

  const [facing, setFacing] = useState('user')
  const [load, setLoad] = useState('loading') // loading | ready | noCamera | noModel
  const [stage, setStage] = useState('setup') // setup | countdown | live | paused | summary
  const [count, setCount] = useState(COUNTDOWN)
  const [tick, setTick] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [sum, setSum] = useState(null)
  const [voice, setVoice] = useState(voiceRef.current)
  const fs = useFullscreen(rootRef)
  const target = req.target > 0 ? req.target : 0
  // What kind of set this is and where the phone goes, before a session exists.
  const info = useMemo(() => { const a = analyzerFor(req.spec); return { kind: a.kind, view: a.view } }, [req.spec])
  const startedAt = useRef(0)
  const pausedFor = useRef(0)
  const pausedAt = useRef(0)

  stageRef.current = stage
  useWakeLock(true)

  const say = useCallback((text, queue = false) => {
    if (!voiceRef.current || !text) return
    speak(text, { ...voiceOpts(SRef.current), queue })
  }, [])

  const leave = useCallback(() => { fs.exit(); close() }, [fs, close])

  // Back button and Escape close the screen.
  useEffect(() => {
    setOverlayBack(() => { leave(); return true })
    const onKey = e => { if (e.key === 'Escape' && !document.fullscreenElement) leave() }
    window.addEventListener('keydown', onKey)
    rootRef.current?.focus()
    return () => { setOverlayBack(null); window.removeEventListener('keydown', onKey) }
  }, [leave])

  // The pose model: loaded once per opening.
  useEffect(() => {
    let dead = false
    createPoseReader('full').then(r => { if (dead) r.close(); else { readerRef.current = r; setLoad(l => (l === 'loading' ? 'ready' : l)) } })
      .catch(() => { if (!dead) setLoad('noModel') })
    return () => { dead = true; readerRef.current?.close(); readerRef.current = null }
  }, [])

  // The camera, again when it is flipped.
  useEffect(() => {
    let stream = null, dead = false
    const video = videoRef.current
    if (!navigator.mediaDevices?.getUserMedia) { setLoad('noCamera'); return }
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then(s => {
        if (dead) { s.getTracks().forEach(tr => tr.stop()); return }
        stream = s
        if (video) { video.srcObject = s; video.play().catch(() => {}) }
      })
      .catch(() => { if (!dead) setLoad('noCamera') })
    return () => { dead = true; stream?.getTracks().forEach(tr => tr.stop()); if (video) video.srcObject = null }
  }, [facing])

  // The frame loop: read the pose, draw it, feed the set while it runs.
  useEffect(() => {
    let raf = 0, lastVideoT = -1, lastUi = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const video = videoRef.current, canvas = canvasRef.current, reader = readerRef.current
      if (!video || !canvas || !reader || video.readyState < 2 || video.currentTime === lastVideoT) return
      lastVideoT = video.currentTime
      const now = performance.now()
      let frame = null
      try { frame = reader.read(video, now) } catch { return }
      const st = stageRef.current
      let tk = null
      if (st === 'live' && sessionRef.current) {
        tk = sessionRef.current.push(now, frame)
        if (tk.say) say(tk.say)
      }
      const root = rootRef.current
      const tone = !frame ? 'transparent'
        : tk && tk.live.faults.length ? cssVar(root, '--orange', '#ff9f0a')
          : tk && tk.live.status === 'ready' ? cssVar(root, '--green', '#30d158')
            : 'rgba(255,255,255,.85)'
      drawPose(canvas, video, frame?.img, tone)
      // The screen's numbers at most ten times a second; the drawing at the camera's rate.
      if (now - lastUi > 100 || tk?.live.done) {
        lastUi = now
        setTick(tk || { live: null, reading: frame ? { ok: true } : null, say: null, last: null })
        if (st === 'live') setElapsed((now - startedAt.current - pausedFor.current) / 1000)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [say])

  // 3, 2, 1, go.
  useEffect(() => {
    if (stage !== 'countdown') return
    if (count <= 0) {
      sessionRef.current = createSession(req.spec, { target })
      startedAt.current = performance.now(); pausedFor.current = 0
      setElapsed(0)
      say(t('Go!'))
      setStage('live')
      return
    }
    say(String(count))
    const id = setTimeout(() => setCount(c => c - 1), 1000)
    return () => clearTimeout(id)
  }, [stage, count, req.spec, target, say])

  const start = () => { setSum(null); setTick(null); setCount(COUNTDOWN); setStage('countdown') }
  const pause = () => { pausedAt.current = performance.now(); setStage('paused') }
  const resume = () => { pausedFor.current += performance.now() - pausedAt.current; setStage('live') }
  const finish = () => {
    const s = sessionRef.current?.summary() || null
    setSum(s)
    setStage('summary')
    if (s) say(t('Done. Form score {0}.', String(s.score)))
  }
  const save = () => { if (sum && req.onSave) req.onSave(sum); leave() }
  const toggleVoice = () => {
    const on = !voiceRef.current
    voiceRef.current = on; setVoice(on)
    try { localStorage.setItem(VOICE_KEY, on ? '1' : '0') } catch { /* kept for this time only */ }
  }

  const live = tick?.live || null
  const hold = info.kind === 'hold'
  const view = info.view
  const seen = !!tick?.reading?.ok || (live && live.status !== 'noBody')
  const running = stage === 'live' || stage === 'paused'
  const cue = live && live.status === 'ready' && live.faults[0] ? faultText(live.faults[0]) : null
  const status = !running ? null
    : stage === 'paused' ? t('Paused')
      : !live || live.status === 'noBody' ? t('Step into the picture')
        : live.status === 'away' ? (hold ? t('Get into position') : t('Get into the start position'))
          : null
  const last = tick?.last
  const big = hold ? fmtClock(live?.holdSec || 0) : String(live?.reps || 0)

  return <div ref={rootRef} className={'fc-screen' + (stage === 'summary' ? ' is-summary' : '')} role="dialog" aria-modal="true" aria-label={t('Form check')} tabIndex={-1}>
    <div className={'fc-stage' + (facing === 'user' ? ' is-mirror' : '')}>
      <video ref={videoRef} className="fc-video" playsInline muted autoPlay />
      <canvas ref={canvasRef} className="fc-canvas" />
    </div>
    <div className="fc-shade" aria-hidden="true" />

    <header className="fc-top">
      <button type="button" className="fc-btn" aria-label={t('Close')} title={t('Close')} onClick={leave}><Icon name="xmark" /></button>
      <div className="fc-title">
        <span className="fc-kicker">{t('Form check')}</span>
        <span className="fc-name">{req.name}</span>
      </div>
      <div className="fc-tools">
        <button type="button" className="fc-btn" aria-pressed={voice} aria-label={t('Voice')} title={t('Voice')} onClick={toggleVoice}>
          <Icon name={voice ? 'speaker' : 'bellSlash'} />
        </button>
        <button type="button" className="fc-btn" aria-label={t('Switch camera')} title={t('Switch camera')} onClick={() => setFacing(f => (f === 'user' ? 'environment' : 'user'))}><Icon name="swap" /></button>
        {fs.can && <button type="button" className="fc-btn" aria-pressed={fs.on} aria-label={t('Full screen')} title={t('Full screen')} onClick={fs.toggle}><Icon name={fs.on ? 'minimize' : 'expand'} /></button>}
      </div>
    </header>

    {stage !== 'summary' && <>
      {(load === 'noCamera' || load === 'noModel') && <div className="fc-center fc-card">
        <Icon name="warning" size={28} />
        <h2>{load === 'noCamera' ? t('The camera is not available') : t('The pose model did not load')}</h2>
        <p>{load === 'noCamera' ? t('Allow the camera for this app in your browser or phone settings, then try again.') : t('Check your connection and try again. It is downloaded once, then kept.')}</p>
        <Button variant="primary" onClick={leave}>{t('Close')}</Button>
      </div>}

      {load === 'loading' && <div className="fc-center fc-loading"><span className="fc-spin" aria-hidden="true" /><span>{t('Loading the pose model')}</span></div>}

      {load === 'ready' && stage === 'setup' && <div className="fc-setup fc-card">
        <div className="fc-setup-row"><Icon name="phoneScreen" /><span>{viewText(view)}</span></div>
        <div className="fc-setup-row"><Icon name={seen ? 'checkCircle' : 'person'} className={seen ? 'is-ok' : ''} />
          <span>{seen ? t('You are in the picture') : t('Step back until your whole body shows')}</span></div>
        {target > 0 && <div className="fc-setup-row"><Icon name="target" /><span>{hold ? t('Target: {0}', fmtClock(target)) : t('Target: {0}', tn('{0} rep', '{0} reps', target))}</span></div>}
        <Button variant="primary" icon="play" onClick={start}>{t('Start')}</Button>
      </div>}

      {stage === 'countdown' && <div className="fc-center fc-count" aria-live="assertive"><span key={count}>{count > 0 ? count : t('Go!')}</span></div>}

      {running && <>
        <div className="fc-hud">
          <div className="fc-big" aria-live="polite">
            <span className="fc-big-n">{big}</span>
            {target > 0 && <span className="fc-big-of">{hold ? t('of {0}', fmtClock(target)) : t('of {0}', String(target))}</span>}
            <span className="fc-big-l">{hold ? t('In good form: {0}', fmtClock(live?.goodSec || 0)) : t('Reps')}</span>
          </div>
          <div className="fc-meta">
            <span><Icon name="stopwatch" />{fmtClock(elapsed)}</span>
            {!hold && last && last.counted && <span><Icon name="gauge" />{t('Last rep: {0}', `${fmt1(last.down)} · ${fmt1(last.pause)} · ${fmt1(last.up)} s`)}</span>}
            {!hold && last && last.counted && <span className={'fc-pill ' + (last.score >= CLEAN ? 'good' : last.score >= 60 ? 'fair' : 'poor')}>{last.score}</span>}
          </div>
        </div>
        {!hold && <div className="fc-depth" aria-hidden="true">
          <div className="fc-depth-fill" style={{ height: `${Math.round(Math.max(0, Math.min(1, live?.depth || 0)) * 100)}%` }} />
          <div className="fc-depth-mark" />
        </div>}
        <div className={'fc-cue' + (status ? ' is-status' : cue ? ' is-fault' : ' is-good')} aria-live="polite">
          <Icon name={status ? 'person' : cue ? 'warning' : 'checkCircle'} />
          <span>{status || cue || t('Good form')}</span>
        </div>
        <div className="fc-ctrl">
          {stage === 'paused'
            ? <button type="button" className="fc-ctrl-side" onClick={resume}><Icon name="play" /><span>{t('Resume')}</span></button>
            : <button type="button" className="fc-ctrl-side" onClick={pause}><Icon name="pause" /><span>{t('Pause')}</span></button>}
          <button type="button" className="fc-ctrl-main" onClick={finish}><Icon name="stop" /><span>{t('Finish')}</span></button>
        </div>
      </>}
    </>}

    {stage === 'summary' && sum && <SummaryView sum={sum} req={req} onSave={save} onRetry={start} onDiscard={leave} />}
    {stage === 'summary' && !sum && <div className="fc-center fc-card"><p>{t('Nothing was recorded.')}</p><Button variant="primary" onClick={start}>{t('Try again')}</Button></div>}
  </div>
}
