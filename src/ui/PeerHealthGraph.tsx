import { ChevronDown, ChevronRight, History } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PathHealth, Peer, PeerHealthSnapshot, ServiceAPI } from '../api'
import { formatDateTime } from './datetime'
import { readBooleanPreference, writeBooleanPreference } from './preferences'
import { EndpointAuditModal } from './EndpointAuditModal'
import './peer-health-graph.css'

const MAX_GRAPH_NODES = 16
const REPORT_LIFETIME = 60_000
const HANDSHAKE_LIFETIME = 180_000
const REFRESH_INTERVAL = 10_000

type HealthView = { snapshot: PeerHealthSnapshot; loadedAt: number }
type Point = { x: number; y: number }
type GraphNode = { id: string; point: Point }
type Edge = { source: Point; target: Point; state: PathHealth['state']; selected: boolean }

export function currentPeerPaths(view: HealthView | null, localTime: number): Map<string, Map<string, PathHealth>> {
  const results = new Map<string, Map<string, PathHealth>>()
  if (!view) return results
  const now = Date.parse(view.snapshot.server_time) + Math.max(0, localTime - view.loadedAt)
  for (const report of view.snapshot.reports) {
    const received = Date.parse(report.received_at)
    const observed = Date.parse(report.observed_at)
    if (!Number.isFinite(received) || !Number.isFinite(observed) || now - Math.min(received, observed) >= REPORT_LIFETIME) continue
    const paths = new Map<string, PathHealth>()
    for (const path of report.paths) {
      const handshake = Date.parse(path.last_verified_handshake ?? '')
      if (path.state === 'healthy' && (!Number.isFinite(handshake) || now - handshake > HANDSHAKE_LIFETIME)) {
        paths.set(path.peer_id, { ...path, state: 'unknown', evidence: 'verification_expired' })
      } else {
        paths.set(path.peer_id, path)
      }
    }
    results.set(report.node_id, paths)
  }
  return results
}

function usePeerHealth(api: ServiceAPI, networkID: string) {
  const [view, setView] = useState<HealthView | null>(null)
  const [status, setStatus] = useState<'loading' | 'live' | 'unavailable'>('loading')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let stopped = false
    let nextPoll: ReturnType<typeof setTimeout>
    const abort = new AbortController()
    async function refresh() {
      const startedAt = Date.now()
      try {
        const snapshot = await api.peerHealth(networkID, AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]))
        if (!stopped) {
          setView({ snapshot, loadedAt: startedAt })
          setStatus('live')
        }
      } catch {
        if (!stopped) {
          setView(null)
          setStatus('unavailable')
        }
      } finally {
        if (!stopped) nextPoll = setTimeout(() => void refresh(), REFRESH_INTERVAL)
      }
    }
    void refresh()
    const clock = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      stopped = true
      abort.abort()
      clearTimeout(nextPoll)
      clearInterval(clock)
    }
  }, [api, networkID])
  return { paths: useMemo(() => currentPeerPaths(view, now), [view, now]), status }
}

export function PeerHealthGraph({ api, networkID, peers, names }: {
  api: ServiceAPI; networkID: string; peers: Peer[]; names: Record<string, string>
}) {
  const [collapsed, setCollapsed] = useState(() => readBooleanPreference('peerimeter.peer-links-collapsed'))
  const { paths, status } = usePeerHealth(api, networkID)
  const [sourceID, setSourceID] = useState('')
  const [targetID, setTargetID] = useState('')
  const [auditOpen, setAuditOpen] = useState(false)
  const auditButtonRef = useRef<HTMLButtonElement>(null)
  const closeAudit = useCallback(() => {
    setAuditOpen(false)
    requestAnimationFrame(() => auditButtonRef.current?.focus())
  }, [])
  const ids = peers.map(peer => peer.node_id)
  const source = ids.includes(sourceID) ? sourceID : ids[0]
  const target = targetID !== source && ids.includes(targetID) ? targetID : ids.find(id => id !== source)
  const label = (id: string) => names[id] || id
  const visibleIDs = [...new Set([source, target, ...ids].filter((id): id is string => Boolean(id)))].slice(0, MAX_GRAPH_NODES)
  const nodes: GraphNode[] = visibleIDs.map((id, index) => {
    const angle = index * 2 * Math.PI / visibleIDs.length - Math.PI / 2
    return { id, point: visibleIDs.length === 1 ? { x: 50, y: 50 } : { x: 50 + 37 * Math.cos(angle), y: 50 + 34 * Math.sin(angle) } }
  })
  const edges = nodes.flatMap(from => nodes.flatMap(to => {
    if (from === to) return []
    const selected = (from.id === source && to.id === target) || (from.id === target && to.id === source)
    const state = paths.get(from.id)?.get(to.id)?.state ?? 'unknown'
    return [{ source: from.point, target: to.point, state, selected }]
  }))
  return <section className="content-card peer-health-card" aria-label="WireGuard peer links">
    <div className="card-heading">
      <div>
        <h2><button className="collapse-heading" type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(current => { writeBooleanPreference('peerimeter.peer-links-collapsed', !current); return !current })}>{collapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}WireGuard peer links</button></h2>
        <p role="status">{status === 'unavailable' ? 'Peer health data is unavailable.' : status === 'loading' ? 'Loading peer health…' : paths.size === 0 ? 'Waiting for agent health reports.' : 'Choose two nodes to inspect each direction.'}</p>
      </div>
      <div className="health-legend" aria-label="Link states">
        <span className="healthy">Healthy</span><span className="degraded">Degraded</span><span className="unknown">Unknown</span>
      </div>
      <button ref={auditButtonRef} className="button secondary audit-open" type="button" onClick={() => setAuditOpen(true)}><History size={14} />Endpoint audit logs</button>
    </div>
    {!collapsed && (nodes.length === 0 ? <div className="no-results">Register a node to view peer links.</div> :
      <div className="health-layout">
        <div className="health-graph">
          <GraphEdges edges={edges} />
          {nodes.map(({ id, point }) =>
            <button key={id} type="button" className="health-node"
              aria-pressed={id === source || id === target} title={label(id)}
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
              onClick={() => id === source ? setTargetID('') : setTargetID(id)}>
              <span>{label(id)}</span>
            </button>
          )}
        </div>
        <div className="health-inspector">
          <label>Reporting node
            <select value={source ?? ''} onChange={event => setSourceID(event.target.value)}>
              {ids.map(id => <option key={id} value={id}>{label(id)}</option>)}
            </select>
          </label>
          <label>Peer node
            <select value={target ?? ''} disabled={!target} onChange={event => setTargetID(event.target.value)}>
              {!target && <option value="">No other node</option>}
              {ids.filter(id => id !== source).map(id => <option key={id} value={id}>{label(id)}</option>)}
            </select>
          </label>
          {source && target && <div className="health-directions">
            <PathDetail from={label(source)} to={label(target)} path={paths.get(source)?.get(target)} />
            <PathDetail from={label(target)} to={label(source)} path={paths.get(target)?.get(source)} />
          </div>}
          {visibleIDs.length < ids.length && <small>Use the node selectors to inspect any pair.</small>}
        </div>
      </div>)}
    {auditOpen && <EndpointAuditModal api={api} networkID={networkID} names={names} onClose={closeAudit} />}
  </section>
}

function PathDetail({ from, to, path }: { from: string; to: string; path?: PathHealth }) {
  const state = path?.state ?? 'unknown'
  const handshake = path?.last_verified_handshake
  return <div className="health-direction">
    <span>{from} → {to}</span>
    <strong className={state}>{state}</strong>
    {handshake && <small>Last verified <time dateTime={handshake}>{formatDateTime(handshake)}</time></small>}
  </div>
}

function GraphEdges({ edges }: { edges: Edge[] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    function draw(element: HTMLCanvasElement, context: CanvasRenderingContext2D) {
      const width = element.clientWidth
      const height = element.clientHeight
      const ratio = window.devicePixelRatio || 1
      element.width = width * ratio
      element.height = height * ratio
      context.scale(ratio, ratio)
      for (const edge of [...edges].sort((a, b) => Number(a.selected) - Number(b.selected))) {
        drawEdge(context, edge, width, height)
      }
    }
    const resize = new ResizeObserver(() => draw(element, context))
    resize.observe(element)
    draw(element, context)
    return () => resize.disconnect()
  }, [edges])
  return <canvas ref={canvas} aria-hidden="true" />
}

function drawEdge(context: CanvasRenderingContext2D, edge: Edge, width: number, height: number) {
  const origin = { x: edge.source.x * width / 100, y: edge.source.y * height / 100 }
  const target = { x: edge.target.x * width / 100, y: edge.target.y * height / 100 }
  const angle = Math.atan2(target.y - origin.y, target.x - origin.x)
  const x = Math.cos(angle)
  const y = Math.sin(angle)
  const end = { x: origin.x + (target.x - origin.x) * 0.76 - y * 5, y: origin.y + (target.y - origin.y) * 0.76 + x * 5 }
  const colors = { healthy: '#53d9aa', degraded: '#efb56c', unknown: '#aeb4bf' }
  context.strokeStyle = colors[edge.state]
  context.globalAlpha = edge.selected ? 0.95 : 0.34
  context.lineWidth = edge.selected ? 2 : 1
  context.setLineDash(edge.state === 'healthy' ? [] : [4, 4])
  context.beginPath()
  context.moveTo(origin.x - y * 5, origin.y + x * 5)
  context.lineTo(end.x, end.y)
  context.stroke()
  context.setLineDash([])
  context.beginPath()
  context.moveTo(end.x - x * 7 + y * 4, end.y - y * 7 - x * 4)
  context.lineTo(end.x, end.y)
  context.lineTo(end.x - x * 7 - y * 4, end.y - y * 7 + x * 4)
  context.stroke()
}
