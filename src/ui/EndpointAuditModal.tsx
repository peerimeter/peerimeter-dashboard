import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { EndpointAuditEvent, ServiceAPI } from '../api'
import './endpoint-audit-modal.css'

const PAGE_SIZE = 20
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_RANGE_MS = 7 * 24 * 60 * 60 * 1000

export function EndpointAuditModal({ api, networkID, names, onClose }: {
  api: ServiceAPI; networkID: string; names: Record<string, string>; onClose: () => void
}) {
  const [events, setEvents] = useState<EndpointAuditEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const dialogRef = useRef<HTMLElement>(null)
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      try {
        const end = Date.now()
        const start = end - RETENTION_MS
        const rows: EndpointAuditEvent[] = []
        for (let from = start; from < end;) {
          if (controller.signal.aborted) return
          const to = Math.min(from + MAX_RANGE_MS, end)
          let after = 0
          let until = 0
          let more = true
          while (more) {
            if (controller.signal.aborted) return
            const result = await api.endpointAudit(networkID, new Date(from).toISOString(), new Date(to).toISOString(), after, until, controller.signal)
            if (controller.signal.aborted) return
            rows.push(...result.events)
            after = result.next_after
            until = result.until
            more = result.more
          }
          from = to
        }
        rows.sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at) || b.id - a.id)
        if (active) setEvents(rows)
      } catch (reason) {
        if (active && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load endpoint audit.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false; controller.abort() }
  }, [api, networkID])
  useEffect(() => {
    const dialog = dialogRef.current
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ) ?? [])
    focusable()[0]?.focus()
    function keepFocusInDialog(event: KeyboardEvent) {
      if (event.key === 'Escape') { onClose(); return }
      if (event.key !== 'Tab') return
      const items = focusable()
      const first = items[0]
      const last = items.at(-1)
      if (!first || !last) { event.preventDefault(); dialog?.focus(); return }
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) {
        event.preventDefault(); first.focus()
      }
    }
    dialog?.addEventListener('keydown', keepFocusInDialog)
    return () => dialog?.removeEventListener('keydown', keepFocusInDialog)
  }, [onClose])

  const pageCount = Math.max(1, Math.ceil(events.length / PAGE_SIZE))
  const visible = events.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  return <div className="modal-backdrop audit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section ref={dialogRef} className="modal audit-modal" role="dialog" aria-modal="true" aria-labelledby="audit-title" tabIndex={-1}>
      <header className="modal-heading">
        <div><span className="eyebrow">NETWORK HISTORY · 30 DAYS</span><h2 id="audit-title">Endpoint audit logs</h2></div>
        <button className="row-action" type="button" aria-label="Close endpoint audit" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="modal-body audit-body">
        {loading ? <p role="status">Loading endpoint audit logs…</p> : error ? <p className="error-text" role="alert">{error}</p> : events.length === 0 ? <p className="no-results">No endpoint audit events were recorded for this network.</p> : <>
          <div className="audit-list">{visible.map(event => <article className="audit-event" key={event.id}>
            <div className="audit-event-heading"><strong>{event.kind.replaceAll('_', ' ')}</strong><time dateTime={event.received_at}>{new Date(event.received_at).toLocaleString()} · received</time></div>
            <div className="audit-facts">
              {event.occurred_at && <span>Occurred <time dateTime={event.occurred_at}>{new Date(event.occurred_at).toLocaleString()}</time></span>}
              <span>Origin <b>{event.origin}</b></span>
              <span>Node <code>{names[event.node_id] || event.node_id}</code></span>
              {event.peer_node_id && <span>Peer <code>{names[event.peer_node_id] || event.peer_node_id}</code></span>}
              {event.result && <span>Result <b>{event.result.replaceAll('_', ' ')}</b></span>}
              {event.state && <span>State <b>{event.previous_state ? `${event.previous_state} → ` : ''}{event.state}</b></span>}
              {event.endpoint && <span>Endpoint <code>{event.endpoint}</code></span>}
              {event.old_endpoint && <span>Previous endpoint <code>{event.old_endpoint}</code></span>}
              {event.source && <span>Source <b>{event.source.replaceAll('_', ' ')}</b></span>}
              {event.evidence && <span>Evidence <b>{event.evidence.replaceAll('_', ' ')}</b></span>}
            </div>
          </article>)}</div>
          <nav className="audit-pagination" aria-label="Endpoint audit pages">
            <span>{events.length} events · Page {page + 1} of {pageCount}</span>
            <div><button className="button secondary" type="button" disabled={page === 0} onClick={() => setPage(current => current - 1)}><ChevronLeft size={14} />Previous</button>
              <button className="button secondary" type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(current => current + 1)}>Next<ChevronRight size={14} /></button></div>
          </nav>
        </>}
      </div>
    </section>
  </div>
}
