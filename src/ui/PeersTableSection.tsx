import { AlertTriangle, Check, ChevronRight, Cpu, Globe2, LoaderCircle, Plus, RefreshCw, Search, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentReleaseCatalog, AgentUpdateJob, AgentUpdateProtectionMode, Network, Peer, ServiceAPI } from '../api'
import { isAgentUpdateTargetCountValid, isAgentUpdateTargetSatisfied, isMaintenanceProtectionReady, isRetryableCurrentJob, MAX_AGENT_UPDATE_TARGETS, mergeAgentUpdateJobs, planUpdateWaves, reconcileAgentUpdateJobs } from './agentUpdates'
import { compareAgentVersions, isStableReleaseTag } from './agentVersion'
import { formatDateTime } from './datetime'
import { shortKey } from './format'
import { isPeerOnline } from './peerStatus'
import './agent-updates.css'

const PEER_REFRESH_INTERVAL_MS = 60_000

export function WelcomeSection({ loading, failed, onRefresh, onCreateNetwork }: {
  loading: boolean
  failed: boolean
  onRefresh: () => void
  onCreateNetwork: () => void
}) {
  if (loading) return <section className="welcome"><div className="loading-line" role="status"><span className="live-dot" />Loading networks…</div></section>

  return <section className="welcome">
    <div className="welcome-orb"><Globe2 size={28} /></div>
    <span className="eyebrow">PEERIMETER DASHBOARD</span>
    <h1>{failed ? 'Could not load networks.' : 'Start with a network.'}</h1>
    <p>{failed ? 'Try refreshing the service data.' : 'Create your first private network, then invite peers from any platform.'}</p>
    {failed
      ? <button className="button primary" onClick={onRefresh}><RefreshCw size={16} /> Try again</button>
      : <button className="button primary" onClick={onCreateNetwork}><Plus size={16} /> Create network</button>}
  </section>
}

type PeersTableSectionProps = {
  api: ServiceAPI
  selected: Network
  peers: Peer[]
  peerNames: Record<string, string>
  filteredPeers: Peer[]
  peersLoading: boolean
  peersLoadFailed: boolean
  peerCountLabel: string
  search: string
  onSearch: (value: string) => void
  onRefresh: () => void
  onJoin: () => void
  onOpenPeer: (peer: Peer) => void
}

export function PeersTableSection({ api, selected, peers, peerNames, filteredPeers, peersLoading, peersLoadFailed, peerCountLabel, search, onSearch, onRefresh, onJoin, onOpenPeer }: PeersTableSectionProps) {
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh

  useEffect(() => {
    const refreshTimer = window.setInterval(() => onRefreshRef.current(), PEER_REFRESH_INTERVAL_MS)
    return () => window.clearInterval(refreshTimer)
  }, [selected.id])

  const updates = useAgentUpdates(api, selected.id, peers, onRefresh)
  return <section className="content-card">
    <div className="card-heading">
      <div><h2>Peers <span className={peersLoading ? 'count-badge count-badge-loading' : 'count-badge'}>{peersLoading ? <span className="skeleton-bar skeleton-count-badge" aria-hidden="true" /> : peerCountLabel}</span></h2><p>Registered devices in {selected.name}</p></div>
      <div className="table-actions">
        <label className="search-box"><Search size={15} /><input placeholder="Search peers" value={search} onChange={(event) => onSearch(event.target.value)} /></label>
        <button className="button secondary compact" onClick={onJoin}><Plus size={15} /> Add peer</button>
      </div>
    </div>
    {peersLoading && peers.length === 0
      ? <PeerTableSkeleton />
      : peersLoadFailed && peers.length === 0
        ? <PeerLoadError onRefresh={onRefresh} />
        : peers.length === 0
          ? <EmptyPeerList onJoin={onJoin} />
          : <>
            {peersLoading && <p className="small" role="status">Refreshing peers…</p>}
            {peersLoadFailed && <PeerLoadError onRefresh={onRefresh} />}
            <PeerTable peers={filteredPeers} peerNames={peerNames} search={search} onOpenPeer={onOpenPeer}
              latestTag={updates.catalog?.latest_tag} jobByNode={updates.jobByNode} selectedIDs={updates.selectedIDs}
              canSelect={updates.canSelect} canUpdate={updates.canUpdate} isAlreadyOnTarget={updates.isAlreadyOnTarget}
              updateReason={updates.updateReason} onTogglePeer={updates.togglePeer}
              onUpdatePeer={updates.selectPeerForUpdate} />
          </>}
    <AgentUpdatesControls updates={updates} peers={peers} peerNames={peerNames} selected={selected} />
  </section>
}

function PeerTableSkeleton() {
  return <div className="table-wrap peer-skeleton" role="status" aria-label="Loading peers">
    <table className="peer-table" aria-hidden="true"><thead><tr><th scope="col"><span className="sr-only">Select</span></th><th scope="col">PEER</th><th scope="col">STATUS</th><th scope="col">AGENT VERSION</th><th scope="col">LAST SYNC</th><th scope="col">TUNNEL ADDRESS</th><th scope="col">MAINTENANCE ADDRESS</th><th scope="col">ENDPOINT</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody>
      {[0, 1, 2, 3].map((row) => <tr key={row}>
        <td /><td><div className="peer-name"><span className="skeleton-avatar" /><span className="skeleton-copy"><span className="skeleton-bar skeleton-peer-title" /><span className="skeleton-bar skeleton-peer-subtitle" /></span></div></td>
        <td><span className="skeleton-bar skeleton-peer-status" /></td><td><span className="skeleton-bar skeleton-address" /></td><td><span className="skeleton-bar skeleton-address" /></td><td><span className="skeleton-bar skeleton-address" /></td><td><span className="skeleton-bar skeleton-address" /></td><td><span className="skeleton-bar skeleton-endpoint" /></td><td><span className="skeleton-bar skeleton-action" /></td>
      </tr>)}
    </tbody></table>
  </div>
}

type AgentUpdatesState = ReturnType<typeof useAgentUpdates>
type ReleaseCatalogRequest = (signal?: AbortSignal) => Promise<AgentReleaseCatalog>

function useAgentUpdates(api: ServiceAPI, networkID: string, peers: Peer[], onPeersRefresh: () => void) {
  const [catalog, setCatalog] = useState<AgentReleaseCatalog | null>(null)
  const [catalogError, setCatalogError] = useState('')
  const [jobs, setJobs] = useState<AgentUpdateJob[]>([])
  const [jobsLoaded, setJobsLoaded] = useState(false)
  const [jobsError, setJobsError] = useState('')
  const [selection, setSelection] = useState('latest')
  const [protectionMode, setProtectionMode] = useState<'auto' | AgentUpdateProtectionMode>('auto')
  const [retainMaintenanceOnSuccess, setRetainMaintenanceOnSuccess] = useState(false)
  const [selectedIDs, setSelectedIDs] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)
  const [rollingPlan, setRollingPlan] = useState<{
    networkID: string
    releaseTag: string
    protectionMode?: AgentUpdateProtectionMode
    retainOnSuccess: boolean
    activeJobIDs: string[]
    remainingWaves: string[][]
  } | null>(null)
  const rollingDispatchRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const networkGeneration = useRef(0)
  const jobMutationGeneration = useRef(0)
  const mutationJobGenerations = useRef(new Map<string, number>())
  const currentNetworkID = useRef(networkID)
  const currentAPI = useRef(api)
  const jobsRef = useRef(jobs)
  const onPeersRefreshRef = useRef(onPeersRefresh)
  const confirmingRef = useRef(confirming)
  const selectionRef = useRef(selection)
  const catalogRef = useRef(catalog)
  const peersSnapshotRef = useRef(peers)
  const pendingSuccessRefreshIDs = useRef(new Set<string>())
  currentNetworkID.current = networkID
  currentAPI.current = api
  jobsRef.current = jobs
  onPeersRefreshRef.current = onPeersRefresh
  confirmingRef.current = confirming
  selectionRef.current = selection
  catalogRef.current = catalog
  if (peersSnapshotRef.current !== peers) {
    peersSnapshotRef.current = peers
    pendingSuccessRefreshIDs.current.clear()
  }

  function mergeJobs(updates: AgentUpdateJob[]): AgentUpdateJob[] {
    const generation = ++jobMutationGeneration.current
    for (const update of updates) mutationJobGenerations.current.set(update.id, generation)
    jobsRef.current = mergeAgentUpdateJobs(jobsRef.current, updates)
    setJobs((current) => mergeAgentUpdateJobs(current, updates))
    return jobsRef.current
  }

  function reconcileListedJobs(snapshot: AgentUpdateJob[], observedMutationGeneration: number): AgentUpdateJob[] {
    const preserveIDs = new Set([...mutationJobGenerations.current]
      .filter(([, generation]) => generation > observedMutationGeneration)
      .map(([id]) => id))
    jobsRef.current = reconcileAgentUpdateJobs(jobsRef.current, snapshot, preserveIDs)
    setJobs((current) => reconcileAgentUpdateJobs(current, snapshot, preserveIDs))
    return jobsRef.current
  }

  async function loadCatalog(requestCatalog: ReleaseCatalogRequest, signal?: AbortSignal) {
    setCatalogRefreshing(true)
    setCatalogError('')
    try {
      const value = await requestCatalog(signal)
      if (signal?.aborted) return
      if (!value.available) {
        setCatalog(value)
        setCatalogError(value.error || 'The service release catalog is unavailable')
        return
      }
      if (!isStableReleaseTag(value.latest_tag) || value.releases.length > 10 || !value.releases.every((release) => isStableReleaseTag(release.tag))) {
        throw new Error('The service returned an invalid release catalog')
      }
      setCatalog(value)
      const currentSelection = selectionRef.current
      const currentCatalog = catalogRef.current
      const previousTarget = currentSelection === 'latest' ? currentCatalog?.latest_tag : currentSelection
      const nextTarget = currentSelection === 'latest' ? value.latest_tag : currentSelection
      const selectedReleaseRemoved = currentSelection !== 'latest' && !value.releases.some((release) => release.tag === currentSelection)
      if (confirmingRef.current && (previousTarget !== nextTarget || selectedReleaseRemoved)) {
        setConfirming(false)
        setNotice(selectedReleaseRemoved
          ? `Release ${currentSelection} is no longer available. Choose another target and confirm again.`
          : `Release catalog changed from ${previousTarget ?? 'the previous target'} to ${nextTarget}. Review the target and confirm again.`)
      }
    } catch (cause) {
      if (!signal?.aborted) setCatalogError(cause instanceof Error ? cause.message : 'The release catalog is unavailable')
    } finally {
      if (!signal?.aborted) setCatalogRefreshing(false)
    }
  }

  async function refreshCatalog(signal?: AbortSignal) {
    await loadCatalog((requestSignal) => api.agentReleaseCatalog(requestSignal), signal)
  }

  async function forceRefreshCatalog() {
    await loadCatalog((requestSignal) => api.refreshAgentReleaseCatalog(requestSignal))
  }

  useEffect(() => {
    const controller = new AbortController()
    void refreshCatalog(controller.signal)
    return () => controller.abort()
  }, [api])

  useEffect(() => {
    const requestGeneration = ++networkGeneration.current
    let active = true
    let timeout: number | undefined
    const loadJobs = async () => {
      const observedMutationGeneration = jobMutationGeneration.current
      try {
        const nextJobs = await api.agentUpdateJobs(networkID)
        if (active && networkGeneration.current === requestGeneration) {
          const previousByID = new Map(jobsRef.current.map((job) => [job.id, job]))
          const mergedJobs = reconcileListedJobs(nextJobs, observedMutationGeneration)
          const newlySucceeded = mergedJobs.filter((job) => job.state === 'succeeded' && previousByID.get(job.id)?.state !== 'succeeded' && !pendingSuccessRefreshIDs.current.has(job.id))
          for (const job of newlySucceeded) pendingSuccessRefreshIDs.current.add(job.id)
          setJobsLoaded(true)
          setJobsError('')
          if (newlySucceeded.length > 0) onPeersRefreshRef.current()
          for (const [jobID, generation] of mutationJobGenerations.current) {
            if (generation <= observedMutationGeneration) mutationJobGenerations.current.delete(jobID)
          }
        }
      } catch (cause) {
        if (active && networkGeneration.current === requestGeneration) {
          setJobsLoaded(false)
          setJobsError(cause instanceof Error ? cause.message : 'Could not load update jobs')
        }
      }
      if (active && networkGeneration.current === requestGeneration) timeout = window.setTimeout(() => void loadJobs(), 5_000)
    }
    setJobs([])
    setJobsLoaded(false)
    setSelectedIDs([])
    setJobsError('')
    setBusy(false)
    setConfirming(false)
    setActionError('')
    setNotice('')
    setRollingPlan(null)
    rollingDispatchRef.current = false
    pendingSuccessRefreshIDs.current.clear()
    mutationJobGenerations.current.clear()
    jobsRef.current = []
    if (networkID) void loadJobs()
    return () => { active = false; networkGeneration.current++; if (timeout !== undefined) window.clearTimeout(timeout) }
  }, [api, networkID])

  const jobByNode = useMemo(() => {
    const index = new Map<string, AgentUpdateJob>()
    for (const job of jobs) {
      const current = index.get(job.node_id)
      if (!current || Date.parse(job.updated_at) > Date.parse(current.updated_at)) index.set(job.node_id, job)
    }
    return index
  }, [jobs])
  const latestJobByNode = useRef(jobByNode)
  latestJobByNode.current = jobByNode

  const selectedRelease = catalog?.releases.find((release) => release.tag === (selection === 'latest' ? catalog.latest_tag : selection))
  const targetTag = selection === 'latest' ? catalog?.latest_tag : selection
  function updateBlocker(peer: Peer): string {
    if (!catalog?.available) return 'The service release catalog is unavailable.'
    if (!jobsLoaded) return 'Current update jobs could not be verified.'
    if (peer.managed !== true) return 'This peer is not confirmed as a managed agent.'
    if (peer.agent_update_supported !== true) return 'This agent does not report support for remote updates.'
    const os = peer.os?.toLowerCase()
    if (os === 'android') return 'Android remote updates are not supported.'
    if (os !== 'linux' && os !== 'darwin' && os !== 'windows') return 'The peer operating system is unknown or unsupported.'
    const arch = peer.arch?.toLowerCase()
    if (arch !== 'amd64' && arch !== 'arm64') return 'The peer architecture is unknown or unsupported.'
    const asset = selectedRelease?.assets.find((item) => item.os === os && item.arch === arch)
    if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.sha256)) return 'No verified release artifact is available for this platform.'
    const job = jobByNode.get(peer.node_id)
    if (job && isActiveUpdate(job.state)) return `An update is already ${job.state.replaceAll('_', ' ')}.`
    return ''
  }
  function isAlreadyOnTarget(peer: Peer): boolean {
    const latestJob = jobByNode.get(peer.node_id)
    const awaitingPeerRefresh = latestJob !== undefined && pendingSuccessRefreshIDs.current.has(latestJob.id)
    return isAgentUpdateTargetSatisfied(peer.agent_cli_version, targetTag, latestJob, awaitingPeerRefresh)
  }
  function updateReason(peer: Peer): string {
    const blocker = updateBlocker(peer)
    if (blocker) return blocker
    return isAlreadyOnTarget(peer) ? `Already running ${targetTag}.` : ''
  }
  function canSelect(peer: Peer): boolean { return Boolean(catalog?.available && selectedRelease && !updateBlocker(peer)) }
  function canUpdate(peer: Peer): boolean { return canSelect(peer) && !isAlreadyOnTarget(peer) }
  useEffect(() => {
    if (!jobsLoaded) return
    setSelectedIDs((current) => current.filter((nodeID) => {
      const peer = peers.find((item) => item.node_id === nodeID)
      return peer !== undefined && canSelect(peer)
    }))
  }, [jobs, jobsLoaded, peers, catalog, selection])
  function togglePeer(nodeID: string) {
    setSelectedIDs((current) => current.includes(nodeID) ? current.filter((id) => id !== nodeID) : [...current, nodeID])
  }
  function selectPeerForUpdate(nodeID: string) {
    setSelectedIDs([nodeID])
    setConfirming(true)
  }
  function changeRelease(value: string) {
    setSelection(value)
    setSelectedIDs([])
  }
  async function submitUpdate() {
    const tag = selection === 'latest' ? catalog?.latest_tag : selection
    const updateIDs = selectedIDs.filter((id) => {
      const peer = peers.find((item) => item.node_id === id)
      return peer && canUpdate(peer)
    })
    if (!tag || !isAgentUpdateTargetCountValid(updateIDs.length) || !selectedIDs.every((id) => {
      const peer = peers.find((item) => item.node_id === id)
      return peer && canSelect(peer)
    })) return
    const actionGeneration = networkGeneration.current
    const actionNetworkID = networkID
    const actionAPI = api
    const isCurrentAction = () => networkGeneration.current === actionGeneration && currentNetworkID.current === actionNetworkID && currentAPI.current === actionAPI
    setBusy(true)
    setActionError('')
    setNotice('')
    setRollingPlan(null)
    rollingDispatchRef.current = false
    try {
      const requestedMode = protectionMode === 'auto' ? undefined : protectionMode
      const retainOnSuccess = protectionMode !== 'none' && retainMaintenanceOnSuccess
      const waves = planUpdateWaves(updateIDs, peers)
      const created = await api.createAgentUpdateJobs(networkID, tag, waves[0], requestedMode, retainOnSuccess)
      if (!isCurrentAction()) return
      mergeJobs(created)
      if (waves.length > 1) {
        setRollingPlan({
          networkID,
          releaseTag: tag,
          protectionMode: requestedMode,
          retainOnSuccess,
          activeJobIDs: created.map((j) => j.id),
          remainingWaves: waves.slice(1),
        })
        setNotice(`Queued wave 1/${waves.length} (${created.length} peer${created.length === 1 ? '' : 's'}) for ${tag}; remaining waves will start automatically.`)
      } else {
        setNotice(`Queued ${created.length} update${created.length === 1 ? '' : 's'} for ${tag}.`)
      }
      setSelectedIDs([])
      setConfirming(false)
    } catch (cause) {
      if (isCurrentAction()) setActionError(cause instanceof Error ? cause.message : 'Could not queue agent updates')
    } finally { if (isCurrentAction()) setBusy(false) }
  }
  async function retryJob(jobID: string) {
    const actionGeneration = networkGeneration.current
    const actionNetworkID = networkID
    const actionAPI = api
    const isCurrentAction = () => networkGeneration.current === actionGeneration && currentNetworkID.current === actionNetworkID && currentAPI.current === actionAPI
    setBusy(true)
    setActionError('')
    try {
      const retried = await api.retryAgentUpdate(networkID, jobID)
      if (!isCurrentAction()) return
      mergeJobs([retried])
      setNotice(`Retry queued for ${retried.release_tag}.`)
    } catch (cause) {
      if (isCurrentAction()) setActionError(cause instanceof Error ? cause.message : 'Could not retry the update')
    } finally { if (isCurrentAction()) setBusy(false) }
  }
  async function releaseMaintenance(jobID: string) {
    const actionGeneration = networkGeneration.current
    const actionNetworkID = networkID
    const actionAPI = api
    const isCurrentAction = () => networkGeneration.current === actionGeneration && currentNetworkID.current === actionNetworkID && currentAPI.current === actionAPI
    setBusy(true)
    setActionError('')
    try {
      const released = await api.releaseMaintenanceTunnel(networkID, jobID)
      if (!isCurrentAction()) return
      mergeJobs([released])
      setNotice(`Released maintenance tunnel for ${released.node_id}.`)
    } catch (cause) {
      if (isCurrentAction()) setActionError(cause instanceof Error ? cause.message : 'Could not release maintenance tunnel')
    } finally { if (isCurrentAction()) setBusy(false) }
  }
  async function retryFailedJobs() {
    const isBulkRetryable = (job: AgentUpdateJob) => isRetryableCurrentJob(job, jobByNode) && (job.state === 'failed' || job.state === 'expired')
    const retryable = jobs.filter(isBulkRetryable)
    if (retryable.length === 0) return
    const actionGeneration = networkGeneration.current
    const actionNetworkID = networkID
    const actionAPI = api
    const isCurrentAction = () => networkGeneration.current === actionGeneration && currentNetworkID.current === actionNetworkID && currentAPI.current === actionAPI
    setBusy(true)
    setActionError('')
    setNotice('')
    setRollingPlan(null)
    rollingDispatchRef.current = false
    const retried: AgentUpdateJob[] = []
    let failed = 0
    let skipped = 0
    for (let offset = 0; offset < retryable.length; offset += 4) {
      if (!isCurrentAction()) break
      const pendingBatch = retryable.slice(offset, offset + 4)
      const currentBatch = pendingBatch.filter((job) => isRetryableCurrentJob(job, latestJobByNode.current))
      skipped += pendingBatch.length - currentBatch.length
      const batch = await Promise.all(currentBatch.map(async (job) => {
        try { return await api.retryAgentUpdate(networkID, job.id) }
        catch { failed++; return null }
      }))
      retried.push(...batch.filter((job): job is AgentUpdateJob => job !== null))
    }
    if (!isCurrentAction()) return
    if (retried.length > 0) {
      mergeJobs(retried)
      setNotice(`Retried ${retried.length} failed or expired update${retried.length === 1 ? '' : 's'}${skipped ? `; skipped ${skipped} superseded job${skipped === 1 ? '' : 's'}` : ''}.`)
    }
    else if (skipped > 0) setNotice(`Skipped ${skipped} superseded job${skipped === 1 ? '' : 's'}.`)
    if (failed > 0) setActionError(`${failed} failed or expired update${failed === 1 ? '' : 's'} could not be retried.`)
    if (isCurrentAction()) setBusy(false)
  }
  useEffect(() => {
    if (!rollingPlan || rollingPlan.networkID !== networkID || rollingPlan.remainingWaves.length === 0 || rollingDispatchRef.current) return
    const activeJobs = rollingPlan.activeJobIDs.map((id) => jobs.find((j) => j.id === id))
    if (activeJobs.some((j) => !j)) return
    const halted = activeJobs.find((j) => j && ['failed', 'expired', 'rolled_back', 'maintenance_retained', 'released'].includes(j.state))
    if (halted) {
      setRollingPlan(null)
      setActionError(`Rolling update paused: ${halted.node_id} ended in ${halted.state.replaceAll('_', ' ')}.`)
      return
    }
    if (!activeJobs.every((j) => j?.state === 'succeeded')) return
    rollingDispatchRef.current = true
    const nextWave = rollingPlan.remainingWaves[0]
    const restWaves = rollingPlan.remainingWaves.slice(1)
    const planSnapshot = rollingPlan
    void (async () => {
      try {
        const created = await api.createAgentUpdateJobs(planSnapshot.networkID, planSnapshot.releaseTag, nextWave, planSnapshot.protectionMode, planSnapshot.retainOnSuccess)
        if (currentNetworkID.current !== planSnapshot.networkID) return
        mergeJobs(created)
        if (restWaves.length > 0) {
          setRollingPlan({ ...planSnapshot, activeJobIDs: created.map((j) => j.id), remainingWaves: restWaves })
          setNotice(`Queued next rolling wave (${created.length} peer${created.length === 1 ? '' : 's'}) for ${planSnapshot.releaseTag}.`)
        } else {
          setRollingPlan(null)
          setNotice(`Queued final rolling wave (${created.length} peer${created.length === 1 ? '' : 's'}) for ${planSnapshot.releaseTag}.`)
        }
      } catch (cause) {
        if (currentNetworkID.current === planSnapshot.networkID) {
          setRollingPlan(null)
          setActionError(cause instanceof Error ? cause.message : 'Could not queue next rolling update wave')
        }
      } finally {
        rollingDispatchRef.current = false
      }
    })()
  }, [api, jobs, networkID, rollingPlan])

  return {
    catalog, catalogError, catalogRefreshing, jobs, jobsError, jobsLoaded, selection, protectionMode, setProtectionMode, retainMaintenanceOnSuccess, setRetainMaintenanceOnSuccess, selectedIDs, confirming, setConfirming, busy,
    actionError, notice, jobByNode, canSelect, canUpdate, isAlreadyOnTarget, updateReason, togglePeer, selectPeerForUpdate,
    changeRelease, submitUpdate, retryJob, releaseMaintenance, retryFailedJobs, refreshCatalog, forceRefreshCatalog,
  }
}

function isActiveUpdate(status?: AgentUpdateJob['state']): boolean {
  return status !== undefined && [
    'queued',
    'waiting_for_agent',
    'maintenance_starting',
    'awaiting_maintenance_handshake',
    'awaiting_maintenance_ssh',
    'downloading',
    'verifying',
    'installing',
    'restarting',
    'awaiting_main_handshake',
    'awaiting_main_ssh',
    'maintenance_retained',
  ].includes(status)
}

function AgentUpdatesControls({ updates, peers, peerNames, selected }: { updates: AgentUpdatesState; peers: Peer[]; peerNames: Record<string, string>; selected: Network }) {
  const confirmationRef = useRef<HTMLElement | null>(null)
  const busyRef = useRef(updates.busy)
  busyRef.current = updates.busy
  const release = updates.selection === 'latest'
    ? updates.catalog?.releases.find((item) => item.tag === updates.catalog?.latest_tag)
    : updates.catalog?.releases.find((item) => item.tag === updates.selection)
  const selectedPeers = peers.filter((peer) => updates.selectedIDs.includes(peer.node_id))
  const targetPeers = selectedPeers.filter(updates.canUpdate)
  const skippedPeers = selectedPeers.filter(updates.isAlreadyOnTarget)
  const targetTag = updates.selection === 'latest' ? updates.catalog?.latest_tag : updates.selection
  const overTargetLimit = !isAgentUpdateTargetCountValid(targetPeers.length) && targetPeers.length > MAX_AGENT_UPDATE_TARGETS

  useEffect(() => {
    if (!updates.confirming) return
    const dialog = confirmationRef.current
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog) return
    const activeDialog = dialog

    const focusableElements = () => [...activeDialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    )]
    focusableElements()[0]?.focus()
    function trapDialogFocus(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busyRef.current) {
        updates.setConfirming(false)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = focusableElements()
      if (focusable.length === 0) {
        event.preventDefault()
        activeDialog.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    activeDialog.addEventListener('keydown', trapDialogFocus)
    return () => {
      activeDialog.removeEventListener('keydown', trapDialogFocus)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [updates.confirming, updates.setConfirming])
  return <div className="agent-updates">
    <div className="agent-updates-heading"><div><h3>Agent updates</h3><p>Update managed desktop agents to a verified stable release.</p></div>
      {updates.catalog?.stale && <span className="update-stale"><AlertTriangle size={13} /> Release data is stale</span>}
      <button className="button secondary compact" disabled={updates.catalogRefreshing} onClick={() => void updates.forceRefreshCatalog()}>
        <RefreshCw size={14} className={updates.catalogRefreshing ? 'spin' : ''} /> {updates.catalogRefreshing ? 'Refreshing releases…' : 'Refresh releases'}
      </button>
    </div>
    {updates.catalogError && <p className="update-message update-error" role="alert">Release catalog unavailable: {updates.catalogError} <button className="button secondary compact" onClick={() => void updates.refreshCatalog()}>Retry</button></p>}
    {updates.catalog?.available && <div className="update-controls">
      <label className="update-release-select">Target release
        <select value={updates.selection} onChange={(event) => updates.changeRelease(event.target.value)}>
          <option value="latest">Latest — {updates.catalog.latest_tag}</option>
          {updates.catalog.releases.map((item) => <option key={item.tag} value={item.tag}>{item.tag} · {formatDateTime(new Date(item.published_at))}</option>)}
        </select>
      </label>
      <span className="update-selected-count">{targetPeers.length} update target{targetPeers.length === 1 ? '' : 's'}{skippedPeers.length ? ` · ${skippedPeers.length} already on target` : ''}</span>
      <button className="button primary compact" disabled={updates.busy || !targetPeers.length || overTargetLimit || !selectedPeers.every((peer) => updates.canSelect(peer))} onClick={() => updates.setConfirming(true)}>
        <Upload size={14} /> Update selected
      </button>
      {updates.selectedIDs.length > 0 && <button className="button secondary compact" onClick={() => updates.changeRelease(updates.selection)}>Clear selection</button>}
    </div>}
    {updates.catalog?.available && <p className="update-target-note">Update availability compares each installed version with latest stable ({updates.catalog.latest_tag}); this selection sets the requested target.</p>}
    {overTargetLimit && <p className="update-message update-error" role="alert">A single update request can include at most {MAX_AGENT_UPDATE_TARGETS} peers. Deselect {targetPeers.length - MAX_AGENT_UPDATE_TARGETS} update target{targetPeers.length - MAX_AGENT_UPDATE_TARGETS === 1 ? '' : 's'}; already-on-target peers do not count.</p>}
    {updates.actionError && !updates.confirming && <p className="update-message update-error" role="alert">{updates.actionError}</p>}
    {updates.notice && <p className="update-message update-success" role="status"><Check size={14} />{updates.notice}</p>}
    {updates.jobsError && <p className="update-message update-error" role="status">Could not refresh update jobs: {updates.jobsError}</p>}
    <AgentUpdateJobs jobs={updates.jobs} peers={peers} peerNames={peerNames} jobByNode={updates.jobByNode} busy={updates.busy || !updates.jobsLoaded} onRetry={updates.retryJob} onReleaseMaintenance={updates.releaseMaintenance} onRetryFailed={updates.retryFailedJobs} />
    {updates.confirming && <div className="update-confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !updates.busy) updates.setConfirming(false) }}>
      <section ref={confirmationRef} className="update-confirm" role="dialog" aria-modal="true" aria-labelledby="update-confirm-title" tabIndex={-1}>
        <div className="update-confirm-header"><div><span className="eyebrow">CONFIRM AGENT UPDATE</span><h3 id="update-confirm-title">Update {targetPeers.length} peer{targetPeers.length === 1 ? '' : 's'}?</h3></div>
          <button className="icon-button" aria-label="Close confirmation" disabled={updates.busy} onClick={() => updates.setConfirming(false)}><X size={16} /></button></div>
        <div className="update-confirm-body"><p>Each selected managed agent will install the exact stable release below. The release tag is pinned when jobs are created.</p>
          <strong>{targetTag ?? 'Release unavailable'}</strong>
          {release && <small>Published {formatDateTime(new Date(release.published_at))}</small>}
          <label className="update-protection-select">
            <span>Protection mode</span>
            <select aria-label="Protection mode" value={updates.protectionMode} disabled={updates.busy} onChange={(event) => updates.setProtectionMode(event.target.value as 'auto' | AgentUpdateProtectionMode)}>
              <option value="auto">Auto ({isMaintenanceProtectionReady(peers, targetPeers.map((peer) => peer.node_id)) ? 'maintenance tunnel ready' : 'standard'})</option>
              <option value="maintenance_tunnel">Maintenance tunnel (require)</option>
              <option value="maintenance_ssh">Maintenance tunnel + manual SSH confirm</option>
              <option value="none">Standard (no maintenance tunnel)</option>
            </select>
          </label>
          {updates.protectionMode !== 'none' && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={updates.retainMaintenanceOnSuccess}
                disabled={updates.busy}
                onChange={(event) => updates.setRetainMaintenanceOnSuccess(event.target.checked)}
              />
              <span>Keep maintenance tunnel running after successful update</span>
            </label>
          )}
          <ul>{targetPeers.map((peer) => <li key={peer.node_id}>{peer.name || peer.node_id} <span>{peer.os}/{peer.arch}</span></li>)}</ul>
          {skippedPeers.length > 0 && <p className="update-message" role="status">Already on {targetTag}; skipped: {skippedPeers.map((peer) => peer.name || peer.node_id).join(', ')}.</p>}
          {(() => {
            const waves = planUpdateWaves(targetPeers.map((peer) => peer.node_id), peers)
            if (waves.length <= 1) return null
            return <p className="update-message" role="status">Rolling bastion order: {waves.map((wave, i) => `Wave ${i + 1}: ${wave.length === 1 ? (peerNames[wave[0]] || wave[0]) : `${wave.length} peers`}`).join(' → ')}</p>
          })()}
          {overTargetLimit && <p className="update-message update-error" role="alert">Select no more than {MAX_AGENT_UPDATE_TARGETS} update targets. Current target count: {targetPeers.length}.</p>}
          {updates.actionError && <p className="update-message update-error" role="alert">{updates.actionError}</p>}
          <div className="update-confirm-actions"><button className="button secondary" disabled={updates.busy} onClick={() => updates.setConfirming(false)}>Cancel</button>
            <button className="button primary" disabled={updates.busy || !targetPeers.length || overTargetLimit || !selectedPeers.every((peer) => updates.canSelect(peer))} onClick={() => void updates.submitUpdate()}>
              {updates.busy ? <LoaderCircle size={15} className="spin" /> : <Upload size={15} />}{updates.busy ? 'Queueing…' : 'Confirm update'}
            </button></div>
        </div>
      </section>
    </div>}
    {selected && <span className="sr-only">Update jobs for {selected.name}</span>}
  </div>
}

function AgentUpdateJobs({ jobs, peers, peerNames, jobByNode, busy, onRetry, onReleaseMaintenance, onRetryFailed }: { jobs: AgentUpdateJob[]; peers: Peer[]; peerNames: Record<string, string>; jobByNode: Map<string, AgentUpdateJob>; busy: boolean; onRetry: (id: string) => void; onReleaseMaintenance: (id: string) => void; onRetryFailed: () => void }) {
  const [showAllJobs, setShowAllJobs] = useState(false)
  const [focusedJobID, setFocusedJobID] = useState<string | null>(null)
  if (jobs.length === 0) return null
  const sortedJobs = [...jobs].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  const recentJobs = sortedJobs.slice(0, 10)
  const focusedJob = focusedJobID ? sortedJobs.find((job) => job.id === focusedJobID) : undefined
  const visibleJobs = showAllJobs
    ? sortedJobs
    : focusedJob && !recentJobs.some((job) => job.id === focusedJob.id)
      ? [...recentJobs, focusedJob].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      : recentJobs
  const isRetryable = (job: AgentUpdateJob) => isRetryableCurrentJob(job, jobByNode)
  const retryableCount = jobs.filter((job) => isRetryable(job) && (job.state === 'failed' || job.state === 'expired')).length
  return <div className="update-jobs">
    <div className="update-jobs-heading"><h4>Recent update jobs</h4>
      {jobs.length > 10 && <button className="button secondary compact" onClick={() => setShowAllJobs((visible) => !visible)}>{showAllJobs ? 'Show recent 10' : `Show all jobs (${jobs.length})`}</button>}
      {retryableCount > 0 && <button className="button secondary compact" disabled={busy} onClick={onRetryFailed}>Retry failed/expired ({retryableCount})</button>}
    </div>
    <div className="update-job-list">
      {visibleJobs.map((job) => {
        const peer = peers.find((item) => item.node_id === job.node_id)
        const name = peerNames[job.node_id] || peer?.name || job.node_id
        return <article
          className="update-job"
          key={job.id}
          onFocusCapture={() => setFocusedJobID(job.id)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedJobID(null)
          }}
        >
          <div className="update-job-main"><span className={`update-state state-${job.state}`}><i />{job.state.replaceAll('_', ' ')}</span><b>{name}</b><span>{job.release_tag}</span>{job.protection_mode === 'maintenance_tunnel' && <span className="update-protection-badge">maintenance{job.bastion_node_id ? ` via ${job.bastion_node_id}` : ''}</span>}</div>
          <span className="update-job-times">
            <time dateTime={job.queued_at}>Queued {formatDateTime(new Date(job.queued_at))}</time>
            <time dateTime={job.updated_at}>Updated {formatDateTime(new Date(job.updated_at))}</time>
            {job.maintenance_last_handshake_at && <time dateTime={job.maintenance_last_handshake_at}>Maintenance handshake {formatDateTime(new Date(job.maintenance_last_handshake_at))}</time>}
            {job.main_last_handshake_at && <time dateTime={job.main_last_handshake_at}>Main handshake {formatDateTime(new Date(job.main_last_handshake_at))}</time>}
          </span>
          {job.safe_error && <p className="update-job-error">{job.safe_error}</p>}
          {job.state === 'maintenance_retained' && <button className="button secondary compact" disabled={busy} onClick={() => onReleaseMaintenance(job.id)}>Release maintenance</button>}
          {isRetryable(job) && <button className="button secondary compact" disabled={busy} onClick={() => onRetry(job.id)}>Retry</button>}
        </article>
      })}
    </div>
  </div>
}

function PeerLoadError({ onRefresh }: { onRefresh: () => void }) {
  return <div className="empty-state"><div className="empty-icon"><Cpu size={21} /></div><h3>Could not load peers</h3><p>Refresh the network data and try again.</p><button className="button primary" onClick={onRefresh}><RefreshCw size={15} /> Try again</button></div>
}

function EmptyPeerList({ onJoin }: { onJoin: () => void }) {
  return <div className="empty-state"><div className="empty-icon"><Cpu size={21} /></div><h3>No peers registered yet</h3><p>Add a peer to get its install and join commands.</p><button className="button primary" onClick={onJoin}><Plus size={15} /> Add a peer</button></div>
}

function formatLastActive(value?: string): { label: string; dateTime?: string; title?: string } {
  if (!value) return { label: '—' }

  const date = new Date(value)
  const timestamp = date.getTime()
  if (!Number.isFinite(timestamp)) return { label: '—' }

  const elapsedSeconds = Math.round((timestamp - Date.now()) / 1_000)
  const elapsedMinutes = Math.round(elapsedSeconds / 60)
  const elapsedHours = Math.round(elapsedMinutes / 60)
  const elapsedDays = Math.round(elapsedHours / 24)
  const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'always' })
  const label = Math.abs(elapsedSeconds) < 60
    ? relativeTime.format(elapsedSeconds, 'second')
    : Math.abs(elapsedMinutes) < 60
      ? relativeTime.format(elapsedMinutes, 'minute')
      : Math.abs(elapsedHours) < 24
        ? relativeTime.format(elapsedHours, 'hour')
        : relativeTime.format(elapsedDays, 'day')
  return { label, dateTime: date.toISOString(), title: formatDateTime(date) }
}

function LastActive({ value }: { value?: string }) {
  const lastActive = formatLastActive(value)
  if (!lastActive.dateTime) return lastActive.label
  return <time dateTime={lastActive.dateTime} title={lastActive.title}>{lastActive.label}</time>
}

function MaintenanceAddressCell({ peer }: { peer: Peer }) {
  if (!peer.maintenance_public_key) {
    return (
      <span className="peer-maint-cell peer-maint-unconfigured">
        <span className="peer-maint-state"><i />Not configured</span>
      </span>
    )
  }
  const running = Boolean(peer.maintenance_active)
  return (
    <span className={`peer-maint-cell ${running ? 'peer-maint-running' : 'peer-maint-configured'}`}>
      <code className="peer-maint-address">{peer.maintenance_tunnel_address ?? 'pending'}</code>
      <span className="peer-maint-state"><i />{running ? 'Running' : 'Stopped'}</span>
    </span>
  )
}

function PeerTable({ peers, peerNames, search, onOpenPeer, latestTag, jobByNode, selectedIDs, canSelect, canUpdate, isAlreadyOnTarget, updateReason, onTogglePeer, onUpdatePeer }: {
  peers: Peer[]
  peerNames: Record<string, string>
  search: string
  onOpenPeer: (peer: Peer) => void
  latestTag?: string
  jobByNode: Map<string, AgentUpdateJob>
  selectedIDs: string[]
  canSelect: (peer: Peer) => boolean
  canUpdate: (peer: Peer) => boolean
  isAlreadyOnTarget: (peer: Peer) => boolean
  updateReason: (peer: Peer) => string
  onTogglePeer: (nodeID: string) => void
  onUpdatePeer: (nodeID: string) => void
}) {
  return <div className="table-wrap">
    <table className="peer-table"><thead><tr><th scope="col"><span className="sr-only">Select for update</span></th><th scope="col">PEER</th><th scope="col">STATUS</th><th scope="col">AGENT VERSION</th><th scope="col">LAST SYNC</th><th scope="col">TUNNEL ADDRESS</th><th scope="col">MAINTENANCE ADDRESS</th><th scope="col">ENDPOINT</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody>
      {peers.map((peer) => {
        const displayName = peerNames[peer.node_id] || peer.node_id
        const installedVersion = peer.agent_cli_version
        const installedVersionValid = installedVersion !== undefined && compareAgentVersions(installedVersion, installedVersion) !== null
        const versionComparison = installedVersionValid && latestTag ? compareAgentVersions(installedVersion, latestTag) : null
        const versionState = !installedVersionValid ? 'Unknown' : !latestTag ? 'Comparison unavailable' : versionComparison === null ? 'Unknown' : versionComparison < 0 ? 'Update available' : versionComparison === 0 ? 'Current' : 'Ahead'
        const activeJob = jobByNode.get(peer.node_id)
        const eligible = canUpdate(peer)
        const selectable = canSelect(peer)
        const alreadyOnTarget = isAlreadyOnTarget(peer)
        const reason = updateReason(peer)
        const online = isPeerOnline(peer.last_active)
        return <tr
          key={peer.node_id}
          tabIndex={0}
          aria-label={`Open details for ${displayName}`}
          onClick={() => onOpenPeer(peer)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            onOpenPeer(peer)
          }}
        >
        <td><input aria-label={`Select ${displayName} for agent update`} type="checkbox" checked={selectedIDs.includes(peer.node_id)} disabled={!selectable} title={reason || `Update ${displayName}`} onClick={(event) => event.stopPropagation()} onChange={() => onTogglePeer(peer.node_id)} /></td>
        <td><div className="peer-name"><span className="peer-avatar"><Cpu size={15} /></span><span><b>{displayName}{peer.maintenance_bastion && <span className="peer-bastion-badge">Bastion</span>}</b><small>{shortKey(peer.public_key)}</small></span></div></td>
        <td><span className={`peer-status ${online ? 'peer-status-online' : 'peer-status-offline'}`}><i />{online ? 'Online' : 'Offline'}</span></td>
        <td><span className="agent-version"><code>{installedVersionValid ? installedVersion : 'Unknown'}</code><small className={`agent-version-state ${versionState === 'Update available' ? 'version-available' : ''}`} title={!installedVersionValid ? 'The reported agent version is missing or invalid.' : undefined}>{versionState}</small>{alreadyOnTarget && <small className="agent-running-state">Already on selected release</small>}{activeJob && isActiveUpdate(activeJob.state) && <small className="agent-running-state">{activeJob.state.replaceAll('_', ' ')}</small>}{!eligible && !alreadyOnTarget && !isActiveUpdate(activeJob?.state) && <small className="agent-ineligible" title={reason}>{peer.managed === true ? reason : 'Not a managed agent'}</small>}</span></td>
        <td><LastActive value={peer.last_active} /></td>
        <td><code className="peer-tunnel-address">{peer.tunnel_address ?? '—'}</code></td>
        <td><MaintenanceAddressCell peer={peer} /></td>
        <td><span className="endpoint"><i />{peer.public_endpoint || peer.local_addresses?.[0] || 'No address'}</span></td>
        <td><span className="peer-row-actions">{eligible && <button type="button" className="row-update-action" aria-label={`Update ${displayName}`} title={`Update ${displayName}`} onClick={(event) => { event.stopPropagation(); onUpdatePeer(peer.node_id) }}><Upload size={14} /></button>}<button type="button" className="row-action" aria-label={`Edit ${displayName}`} onClick={(event) => { event.stopPropagation(); onOpenPeer(peer) }}><ChevronRight size={16} /></button></span></td>
      </tr>})}
    </tbody></table>
    {peers.length === 0 && <div className="no-results">No peers match “{search}”.</div>}
  </div>
}
