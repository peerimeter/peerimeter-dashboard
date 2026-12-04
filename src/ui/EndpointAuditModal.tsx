import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { EndpointAuditEvent, ServiceAPI } from '../api'
import { formatDateTime } from './datetime'
import './endpoint-audit-modal.css'

const PAGE_SIZE = 20
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_RANGE_MS = 7 * 24 * 60 * 60 * 1000

type AuditCursor = {
  oldest: number
  rangeStart: number
  rangeEnd: number
  before: number
  until: number
}

type AuditBatch = { events: EndpointAuditEvent[]; cursor: AuditCursor; hasMore: boolean }

function olderAuditRange(cursor: AuditCursor): AuditCursor {
  const rangeEnd = cursor.rangeStart
  return {
    ...cursor,
    rangeStart: Math.max(cursor.oldest, rangeEnd - MAX_RANGE_MS),
    rangeEnd,
    before: 0,
  }
}

async function loadAuditBatch(api: ServiceAPI, networkID: string, initialCursor: AuditCursor, signal: AbortSignal): Promise<AuditBatch> {
  let cursor = initialCursor
  while (cursor.rangeEnd > cursor.oldest) {
    const result = await api.endpointAudit(
      networkID,
      new Date(cursor.rangeStart).toISOString(),
      new Date(cursor.rangeEnd).toISOString(),
      { before: cursor.before || undefined, until: cursor.until || undefined, order: 'desc', signal },
    )
    const responseCursor = {
      ...cursor,
      before: result.next_before ?? 0,
      until: result.until,
    }
    if (result.events.length > 0) {
      const nextCursor = result.more ? responseCursor : olderAuditRange(responseCursor)
      return { events: result.events, cursor: nextCursor, hasMore: nextCursor.rangeEnd > nextCursor.oldest }
    }
    cursor = result.more ? responseCursor : olderAuditRange(responseCursor)
  }
  return { events: [], cursor, hasMore: false }
}

export function EndpointAuditModal({ api, networkID, names, onClose }: {
  api: ServiceAPI; networkID: string; names: Record<string, string>; onClose: () => void
}) {
  const [events, setEvents] = useState<EndpointAuditEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [moreError, setMoreError] = useState('')
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const cursorRef = useRef<AuditCursor>({ oldest: 0, rangeStart: 0, rangeEnd: 0, before: 0, until: 0 })
  const dialogRef = useRef<HTMLElement>(null)
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      setEvents([])
      setMoreError('')
      setPage(0)
      try {
        const end = Date.now()
        const oldest = end - RETENTION_MS
        const rangeEnd = end
        const rangeStart = Math.max(oldest, rangeEnd - MAX_RANGE_MS)
        const batch = await loadAuditBatch(api, networkID, {
          oldest, rangeStart, rangeEnd, before: 0, until: 0,
        }, controller.signal)
        if (controller.signal.aborted) return
        cursorRef.current = batch.cursor
        if (active) {
          setEvents(batch.events)
          setHasMore(batch.hasMore)
        }
      } catch (reason) {
        if (active && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load endpoint audit.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false; controller.abort() }
  }, [api, networkID])

  async function loadNextPage(): Promise<number> {
    if (loadingMore || !hasMore) return events.length
    const controller = new AbortController()
    setLoadingMore(true)
    setMoreError('')
    try {
      const batch = await loadAuditBatch(api, networkID, cursorRef.current, controller.signal)
      cursorRef.current = batch.cursor
      setEvents(current => [...current, ...batch.events])
      setHasMore(batch.hasMore)
      return events.length + batch.events.length
    } catch (reason) {
      setMoreError(reason instanceof Error ? reason.message : 'Could not load more endpoint audit events.')
      return events.length
    } finally {
      setLoadingMore(false)
    }
  }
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
        {loading ? <p role="status">Loading endpoint audit logs…</p> : error ? <p className="error-text" role="alert">{error}</p> : <>
          {events.length === 0 && !hasMore && <p className="no-results">No endpoint audit events were recorded for this network.</p>}
          {events.length > 0 && <>
          <div className="audit-list">{visible.map(event => <article className="audit-event" key={event.id}>
            <div className="audit-event-heading"><strong>{event.kind.replaceAll('_', ' ')}</strong><time dateTime={event.received_at}>{formatDateTime(event.received_at)} · received</time></div>
            <div className="audit-facts">
              {event.occurred_at && <span>Occurred <time dateTime={event.occurred_at}>{formatDateTime(event.occurred_at)}</time></span>}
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
            <span>{events.length} loaded · Page {page + 1}{hasMore ? '+' : ` of ${pageCount}`}</span>
            <div><button className="button secondary" type="button" disabled={page === 0} onClick={() => setPage(current => current - 1)}><ChevronLeft size={14} />Previous</button>
              <button className="button secondary" type="button" disabled={loadingMore || (!hasMore && page + 1 >= pageCount)} onClick={() => {
                const advance = () => setPage(current => current + 1)
                if ((page + 1) * PAGE_SIZE >= events.length && hasMore) {
                  void loadNextPage().then(loadedCount => { if (loadedCount > (page + 1) * PAGE_SIZE) advance() })
                } else advance()
              }}>{loadingMore ? 'Loading…' : 'Next'}<ChevronRight size={14} /></button></div>
          </nav>
          </>}
          {moreError && <div className="error-text" role="alert">{moreError}{events.length > 0 && <> <button className="button secondary" type="button" disabled={loadingMore} onClick={() => { void loadNextPage() }}>Retry</button></>}</div>}
          {events.length === 0 && hasMore && <button className="button secondary" type="button" disabled={loadingMore} onClick={() => { void loadNextPage() }}>{loadingMore ? 'Loading…' : 'Load older events'}</button>}
        </>}
      </div>
    </section>
  </div>
}
