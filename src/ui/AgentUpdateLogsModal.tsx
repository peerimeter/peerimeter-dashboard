import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AgentUpdateJob, Peer } from '../api'
import { isRetryableCurrentJob } from './agentUpdates'
import { formatDateTime } from './datetime'
import './endpoint-audit-modal.css'

const PAGE_SIZE = 20

export function AgentUpdateLogsModal({
  jobs,
  peers,
  peerNames,
  jobByNode,
  busy,
  actionError,
  notice,
  onRetry,
  onReleaseMaintenance,
  onRetryFailed,
  onClose,
}: {
  jobs: AgentUpdateJob[]
  peers: Peer[]
  peerNames: Record<string, string>
  jobByNode: Map<string, AgentUpdateJob>
  busy: boolean
  actionError?: string
  notice?: string
  onRetry: (id: string) => void
  onReleaseMaintenance: (id: string) => void
  onRetryFailed: () => void
  onClose: () => void
}) {
  const [page, setPage] = useState(0)
  const dialogRef = useRef<HTMLElement>(null)

  const sortedJobs = [...jobs].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  const pageCount = Math.max(1, Math.ceil(sortedJobs.length / PAGE_SIZE))
  const clampedPage = Math.min(page, pageCount - 1)
  const visible = sortedJobs.slice(clampedPage * PAGE_SIZE, (clampedPage + 1) * PAGE_SIZE)
  const isRetryable = (job: AgentUpdateJob) => isRetryableCurrentJob(job, jobByNode)
  const retryableCount = sortedJobs.filter((job) => isRetryable(job) && (job.state === 'failed' || job.state === 'expired')).length

  useEffect(() => {
    if (page !== clampedPage) setPage(clampedPage)
  }, [page, clampedPage])

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current
    const firstFocusable = dialog?.querySelector<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )
    firstFocusable?.focus()
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ) ?? [])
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

  return (
    <div className="modal-backdrop audit-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section ref={dialogRef} className="modal audit-modal" role="dialog" aria-modal="true" aria-labelledby="update-logs-title" tabIndex={-1}>
        <header className="modal-heading">
          <div><span className="eyebrow">AGENT UPDATES · {sortedJobs.length} JOBS</span><h2 id="update-logs-title">Agent update logs</h2></div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {retryableCount > 0 && (
              <button className="button secondary compact" type="button" disabled={busy} onClick={onRetryFailed}>
                Retry failed/expired ({retryableCount})
              </button>
            )}
            <button className="row-action" type="button" aria-label="Close agent update logs" onClick={onClose}><X size={16} /></button>
          </div>
        </header>
        <div className="modal-body audit-body">
          {actionError && <p className="update-message update-error" role="alert">{actionError}</p>}
          {notice && <p className="update-message update-success" role="status">{notice}</p>}
          {sortedJobs.length === 0 ? (
            <p className="no-results">No agent update jobs were recorded for this network.</p>
          ) : (
            <>
              <div className="audit-list">
                {visible.map((job) => {
                  const peer = peers.find((item) => item.node_id === job.node_id)
                  const name = peerNames[job.node_id] || peer?.name || job.node_id
                  return (
                    <article className="audit-event" key={job.id}>
                      <div className="audit-event-heading">
                        <span className={`update-state state-${job.state}`}><i />{job.state.replaceAll('_', ' ')}</span>
                        <strong>{name}</strong>
                        <span>{job.release_tag}</span>
                        {job.protection_mode === 'maintenance_tunnel' && (
                          <span className="update-protection-badge">maintenance{job.bastion_node_id ? ` via ${job.bastion_node_id}` : ''}</span>
                        )}
                        <time dateTime={job.updated_at}>{formatDateTime(new Date(job.updated_at))}</time>
                      </div>
                      <div className="audit-facts">
                        <span>Queued <time dateTime={job.queued_at}>{formatDateTime(new Date(job.queued_at))}</time></span>
                        {job.maintenance_last_handshake_at && (
                          <span>Maintenance handshake <time dateTime={job.maintenance_last_handshake_at}>{formatDateTime(new Date(job.maintenance_last_handshake_at))}</time></span>
                        )}
                        {job.main_last_handshake_at && (
                          <span>Main handshake <time dateTime={job.main_last_handshake_at}>{formatDateTime(new Date(job.main_last_handshake_at))}</time></span>
                        )}
                      </div>
                      {job.safe_error && <p className="update-job-error">{job.safe_error}</p>}
                      {(job.state === 'maintenance_retained' || isRetryable(job)) && (
                        <div className="modal-actions" style={{ marginTop: '8px' }}>
                          {job.state === 'maintenance_retained' && (
                            <button className="button secondary compact" type="button" disabled={busy} onClick={() => onReleaseMaintenance(job.id)}>Release maintenance</button>
                          )}
                          {isRetryable(job) && (
                            <button className="button secondary compact" type="button" disabled={busy} onClick={() => onRetry(job.id)}>Retry</button>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
              <nav className="audit-pagination" aria-label="Agent update log pages">
                <span>{sortedJobs.length} total · Page {clampedPage + 1} of {pageCount}</span>
                <div>
                  <button className="button secondary" type="button" disabled={clampedPage === 0} onClick={() => setPage((current) => current - 1)}>
                    <ChevronLeft size={14} />Previous
                  </button>
                  <button className="button secondary" type="button" disabled={clampedPage + 1 >= pageCount} onClick={() => setPage((current) => current + 1)}>
                    Next<ChevronRight size={14} />
                  </button>
                </div>
              </nav>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
