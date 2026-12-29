import { useEffect, useMemo, useRef, useState } from 'react'
import { defaultServiceURL, joinCommands, rememberServiceURL, savedServiceURLs, ServiceAPI } from '../api'
import type { AuthSession, Network, Peer, PeerConfig } from '../api'
import { slug } from './format'
import { clearSavedSession, githubLoginURL, resolveOAuthServiceURL, saveSession, sessionRestoreStrategy, startGitHubSignIn } from './sessionStorage'
import { loadMissingPeerNames } from './peerNames'
import { networkIDFromURL, networkURL } from './networkURL'

type Credentials = { url: string; key: string; authMode?: 'session' | 'password' | 'github' }
const SESSION_STORAGE_KEY = 'peerimeter.session'
const COPY_RESET_MS = 1_800
const SESSION_RESTORE_TIMEOUT_MS = 8_000
const PEER_LOAD_TIMEOUT_MS = 15_000
const configuredServiceURL = import.meta.env.VITE_SERVICE_URL
const SESSION_STORAGE_WARNING = 'This tab cannot use session storage. Password sign-in and an active cookie session still work; GitHub sign-in and session recovery after refresh are unavailable.'
type RequestCounter = React.MutableRefObject<number>

function beginRequest(counter: RequestCounter, sessionCounter?: RequestCounter) {
  const requestID = ++counter.current
  const requestSessionID = sessionCounter?.current
  return () => counter.current === requestID
    && (sessionCounter === undefined || sessionCounter.current === requestSessionID)
}

function useDashboardRequestState() {
  const sessionID = useRef(0)
  function captureSession() {
    const requestSessionID = sessionID.current
    return () => sessionID.current === requestSessionID
  }
  return {
    peerLoadID: useRef(0),
    refreshLoadID: useRef(0),
    serviceVersionLoadID: useRef(0),
    sessionID,
    captureSession,
    peerNameEditID: useRef<Record<string, number>>({}),
    peerConfigLoadID: useRef(0),
    joinLoadID: useRef(0),
  }
}

function useDashboardModal() {
  const [active, setActive] = useState<Peer | null>(null)
  const [modal, setModal] = useState<'network' | 'peer' | 'join' | null>(null)
  const [peerConfig, setPeerConfig] = useState<PeerConfig>({ version: 1 })
  const [peerConfigLoaded, setPeerConfigLoaded] = useState(false)
  const [peerConfigLoadFailed, setPeerConfigLoadFailed] = useState(false)
  const [joinToken, setJoinToken] = useState('')
  const [showJoinToken, setShowJoinToken] = useState(false)

  function reset() {
    setActive(null)
    setModal(null)
    setPeerConfig({ version: 1 })
    setPeerConfigLoaded(false)
    setPeerConfigLoadFailed(false)
    setJoinToken('')
    setShowJoinToken(false)
  }

  return {
    active,
    setActive,
    modal,
    setModal,
    peerConfig,
    setPeerConfig,
    peerConfigLoaded,
    setPeerConfigLoaded,
    peerConfigLoadFailed,
    setPeerConfigLoadFailed,
    joinToken,
    setJoinToken,
    showJoinToken,
    setShowJoinToken,
    reset,
  }
}

const saved = (): Credentials => {
  const serviceURL = savedServiceURLs(configuredServiceURL, location.origin)[0] ?? defaultServiceURL(configuredServiceURL, location.origin)
  try { return JSON.parse(sessionStorage.getItem(SESSION_STORAGE_KEY) ?? 'null') ?? { url: serviceURL, key: '' } }
  catch { return { url: serviceURL, key: '' } }
}
const peerDeletionKey = (serviceID: string, networkID: string, peerID: string) => JSON.stringify([serviceID, networkID, peerID])

export function useDashboardController() {
  const [credentials, setCredentials] = useState(saved)
  const [sessionStorageUnavailable, setSessionStorageUnavailable] = useState(() => {
    try { sessionStorage.getItem(SESSION_STORAGE_KEY); return false }
    catch { return true }
  })
  const [serviceURLs, setServiceURLs] = useState(() => savedServiceURLs(configuredServiceURL, location.origin))
  const [checkingSession, setCheckingSession] = useState(() => {
    const current = saved()
    return sessionRestoreStrategy(current) !== null
  })
  const [api, setAPI] = useState<ServiceAPI | null>(null)
  const [username, setUsername] = useState('')
  const [authMethod, setAuthMethod] = useState<AuthSession['auth_method']>('api_key')
  const [networks, setNetworks] = useState<Network[]>([])
  const [serviceVersion, setServiceVersion] = useState('')
  const [serviceVersionLoading, setServiceVersionLoading] = useState(false)
  const [selectedID, setSelectedID] = useState('')
  const [peers, setPeers] = useState<Peer[]>([])
  const [peersLoading, setPeersLoading] = useState(false)
  const [peersLoadFailed, setPeersLoadFailed] = useState(false)
  const [networksLoading, setNetworksLoading] = useState(false)
  const [networksLoadFailed, setNetworksLoadFailed] = useState(false)
  const [peerNames, setPeerNames] = useState<Record<string, string>>({})
  const {
    active,
    setActive,
    modal,
    setModal,
    peerConfig,
    setPeerConfig,
    peerConfigLoaded,
    peerConfigLoadFailed,
    setPeerConfigLoadFailed,
    setPeerConfigLoaded,
    joinToken,
    setJoinToken,
    showJoinToken,
    setShowJoinToken,
    reset: resetModalState,
  } = useDashboardModal()
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [deletingPeerKeys, setDeletingPeerKeys] = useState<Set<string>>(() => new Set())
  const deletingPeerKeysRef = useRef(new Set<string>())
  const [error, setErrorState] = useState('')
  const errorOwnerRef = useRef<'action' | 'peer-load' | null>(null)
  function setError(update: React.SetStateAction<string>) {
    errorOwnerRef.current = typeof update === 'string' && update === '' ? null : 'action'
    setErrorState(update)
  }
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState('')
  const { peerLoadID, refreshLoadID, serviceVersionLoadID, sessionID, peerNameEditID, peerConfigLoadID, joinLoadID, captureSession } = useDashboardRequestState()
  const peerNameNetworkIDRef = useRef('')
  const failedPeerNameIDsRef = useRef(new Set<string>())

  const selectedIDRef = useRef(selectedID)
  const modalRef = useRef(modal)
  const activePeerIDRef = useRef(active?.node_id)
  selectedIDRef.current = selectedID
  modalRef.current = modal
  activePeerIDRef.current = active?.node_id

  const selected = networks.find((network) => network.id === selectedID) ?? null
  const peerCountLabel = peersLoadFailed ? '—' : String(peers.length)
  const filteredPeers = peers.filter((peer) => `${peerNames[peer.node_id] ?? ''} ${peer.node_id} ${peer.tunnel_address ?? ''} ${peer.public_key}`.toLowerCase().includes(search.toLowerCase()))
  const join = useMemo(() => joinToken && selected ? joinCommands() : null, [joinToken, selected])

  async function loadPeers(client: ServiceAPI, networkID: string, isCurrent = () => true, preserveExisting = false, quiet = false) {
    const isPeerLoadCurrent = beginRequest(peerLoadID)
    const nameEditSnapshot = { ...peerNameEditID.current }
    if (!preserveExisting) {
      setPeers([])
      setPeerNames({})
    }
    if (!quiet) {
      setPeersLoading(Boolean(networkID))
      setPeersLoadFailed(false)
    }
    if (!networkID) return
    if (peerNameNetworkIDRef.current !== networkID) {
      peerNameNetworkIDRef.current = networkID
      failedPeerNameIDsRef.current.clear()
    }
    const abortController = new AbortController()
    const timeoutID = window.setTimeout(() => abortController.abort(), PEER_LOAD_TIMEOUT_MS)
    try {
      const nextPeers = await client.peers(networkID, abortController.signal)
      if (!isPeerLoadCurrent() || !isCurrent()) return
      setPeers(nextPeers)
      setPeersLoadFailed(false)
      setPeersLoading(false)
      const existingNames = preserveExisting ? peerNames : {}
      const namesToResolve = Object.fromEntries(Object.entries(existingNames).filter(([nodeID]) => !failedPeerNameIDsRef.current.has(nodeID)))
      const { names, failures } = await loadMissingPeerNames(networkID, nextPeers, namesToResolve, (id, nodeID, signal) => client.peerConfig(id, nodeID, signal), abortController.signal)
      if (isPeerLoadCurrent() && isCurrent()) {
        const peerIDs = new Set(nextPeers.map((peer) => peer.node_id))
        failedPeerNameIDsRef.current = new Set(failures.filter((nodeID) => peerIDs.has(nodeID)))
        setPeerNames((previous) => {
          const next = Object.fromEntries(Object.entries(preserveExisting ? previous : {}).filter(([nodeID]) => peerIDs.has(nodeID)))
          for (const [nodeID, name] of Object.entries(names)) {
            if ((peerNameEditID.current[nodeID] ?? 0) === (nameEditSnapshot[nodeID] ?? 0)) next[nodeID] = name
          }
          return next
        })
        if (failures.length > 0) {
          setPeerLoadError(`Could not load the name for ${failures.length} peer${failures.length === 1 ? '' : 's'}.`)
        } else {
          clearPeerLoadError()
        }
      }
    } catch (cause) {
      if (isPeerLoadCurrent() && isCurrent()) {
        setPeersLoading(false)
        setPeersLoadFailed(true)
        setPeerLoadError(abortController.signal.aborted ? 'Peer refresh timed out' : cause instanceof Error ? cause.message : 'Could not load peers')
      }
    } finally {
      window.clearTimeout(timeoutID)
    }
  }

  async function refreshPeers() {
    setError('')
    const client = api
    const networkID = selectedIDRef.current
    if (!client || !networkID) return
    await loadPeers(client, networkID, captureSession(), true)
  }

  function setPeerLoadError(message: string) {
    if (errorOwnerRef.current === 'action') return
    errorOwnerRef.current = 'peer-load'
    setErrorState(message)
  }

  function clearPeerLoadError() {
    if (errorOwnerRef.current === 'peer-load') {
      errorOwnerRef.current = null
      setErrorState('')
    }
  }

  async function pollPeers() {
    const client = api
    const networkID = selectedIDRef.current
    if (!client || !networkID) return
    await loadPeers(client, networkID, captureSession(), true, true)
  }

  async function refresh(client = api, networkID = selectedID, isCurrent = () => true, knownNetworks?: Network[]) {
    if (!client) return
    const isRefreshRequestCurrent = beginRequest(refreshLoadID, sessionID)
    const isRefreshCurrent = () => isRefreshRequestCurrent() && isCurrent()
    const isVersionRequestCurrent = beginRequest(serviceVersionLoadID, sessionID)
    peerLoadID.current++
    setPeersLoading(true)
    setPeersLoadFailed(false)
    setNetworksLoading(true)
    setBusy(true)
    setError('')
    setServiceVersionLoading(true)
    try {
      void client.version().then((currentVersion) => {
        if (isVersionRequestCurrent() && isCurrent()) {
          setServiceVersion(currentVersion)
          setServiceVersionLoading(false)
        }
      }).catch(() => {
        if (isVersionRequestCurrent() && isCurrent()) {
          setServiceVersion('')
          setServiceVersionLoading(false)
        }
      })
      const items = knownNetworks ?? await client.networks()
      if (!isRefreshCurrent()) return
      setNetworksLoading(false)
      setNetworksLoadFailed(false)
      setNetworks(items)
      const requestedID = networkID || networkIDFromURL(location.href)
      const fallbackNetwork = items.find((network) => network.kind !== 'maintenance') ?? items[0]
      const nextID = items.some((network) => network.id === requestedID) ? requestedID : fallbackNetwork?.id ?? ''
      const preserveSelectedNetwork = nextID !== '' && nextID === selectedIDRef.current
      if (!preserveSelectedNetwork) {
        setPeers([])
        setPeerNames({})
      }
      setSelectedID(nextID)
      updateNetworkURL(nextID)
      void loadPeers(client, nextID, isRefreshCurrent, preserveSelectedNetwork)
    } catch (cause) {
      if (isRefreshCurrent()) {
        setPeersLoading(false)
        setPeersLoadFailed(true)
        setNetworksLoading(false)
        setNetworksLoadFailed(true)
        setError(cause instanceof Error ? cause.message : 'Could not load service data')
      }
    }
    finally { if (isRefreshCurrent()) setBusy(false) }
  }

  useEffect(() => {
    const current = saved()
    setCredentials(current)
    const restoreStrategy = sessionRestoreStrategy(current)
    if (!restoreStrategy) {
      setCheckingSession(false)
      return
    }
    const hasSavedSessionState = Boolean(current.key || current.authMode === 'github' || current.authMode === 'session')
    const client = restoreStrategy === 'session'
      ? new ServiceAPI(current.url, '', 'session')
      : new ServiceAPI(current.url, current.key, 'bearer')
    let restoreActive = true
    const timeoutID = window.setTimeout(() => {
      restoreActive = false
      if (!clearSavedSession(SESSION_STORAGE_KEY)) setSessionStorageUnavailable(true)
      setCredentials({ url: current.url, key: '' })
      if (hasSavedSessionState) setError('Could not restore your session. Please sign in again.')
      setBusy(false)
      setCheckingSession(false)
    }, SESSION_RESTORE_TIMEOUT_MS)
    const restore = async () => {
      if (client.authMode === 'bearer') {
        await client.exchangeAPIKey(current.key)
        const sessionClient = new ServiceAPI(current.url, '', 'session')
        const session = await sessionClient.session()
        return { client: sessionClient, items: await sessionClient.verify(), session }
      }
      const session = await client.session()
      return { client, items: await client.verify(), session }
    }
    restore().then(async ({ client: restoredClient, items, session: restoredSession }) => {
      if (!restoreActive) return
      await refresh(restoredClient, '', () => restoreActive, items)
      if (!restoreActive) return
      setCredentials({ url: current.url, key: '', authMode: 'session' })
      if (!saveSession(SESSION_STORAGE_KEY, { url: current.url, key: '', authMode: 'session' })) setSessionStorageUnavailable(true)
      const rememberedURLs = rememberServiceURL(current.url)
      setServiceURLs([...new Set([...rememberedURLs, ...savedServiceURLs(configuredServiceURL, location.origin)])])
      setUsername(restoredSession.username)
      setAuthMethod(restoredSession.auth_method)
      setAPI(restoredClient)
      setCheckingSession(false)
    }).catch(() => {
      if (!restoreActive) return
      if (hasSavedSessionState && !clearSavedSession(SESSION_STORAGE_KEY)) setSessionStorageUnavailable(true)
      setCredentials({ url: current.url, key: '' })
      if (hasSavedSessionState) setError('Could not restore your session. Please sign in again.')
      setCheckingSession(false)
    }).finally(() => {
      window.clearTimeout(timeoutID)
    })
    return () => {
      restoreActive = false
      window.clearTimeout(timeoutID)
    }
  }, [])

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const isSignInCurrent = beginRequest(sessionID)
    const signedInCredentials = { ...credentials, url: credentials.url.trim() }
    const bearerClient = new ServiceAPI(signedInCredentials.url, signedInCredentials.key, 'bearer')
    try {
      await bearerClient.exchangeAPIKey(signedInCredentials.key)
      const client = new ServiceAPI(signedInCredentials.url, '', 'session')
      const verifiedSession = await client.session()
      await client.verify()
      if (!isSignInCurrent()) return
      const sessionCredentials = { url: signedInCredentials.url, key: '', authMode: 'session' as const }
      if (!saveSession(SESSION_STORAGE_KEY, sessionCredentials)) setSessionStorageUnavailable(true)
      setCredentials(sessionCredentials)
      setUsername(verifiedSession.username)
      setAuthMethod(verifiedSession.auth_method)
      const rememberedURLs = rememberServiceURL(signedInCredentials.url)
      setServiceURLs([...new Set([...rememberedURLs, ...savedServiceURLs(configuredServiceURL, location.origin)])])
      setAPI(client); await refresh(client, '', isSignInCurrent)
    } catch (cause) { if (isSignInCurrent()) setError(cause instanceof Error ? cause.message : 'Could not connect to Peerimeter Service') }
    finally { if (isSignInCurrent()) setBusy(false) }
  }

  function signInWithGitHub() {
    let targetURL: string
    try { targetURL = resolveOAuthServiceURL(credentials.url, location.origin) }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Service URL must be an absolute HTTP(S) URL')
      return
    }
    const githubCredentials = { url: targetURL, key: '', authMode: 'session' as const }
    const redirectURL = githubLoginURL(targetURL, location.search, location.origin)
    if (!startGitHubSignIn(SESSION_STORAGE_KEY, githubCredentials, () => location.assign(redirectURL))) {
      setSessionStorageUnavailable(true)
      setError('GitHub sign-in needs session storage. Enable it or use password sign-in.')
    }
  }

  async function selectNetwork(id: string) {
    refreshLoadID.current++
    const isSelectionCurrent = captureSession()
    setNetworksLoading(false)
    setSelectedID(id)
    updateNetworkURL(id)
    setActive(null)
    setJoinToken('')
    setShowJoinToken(false)
    setError('')
    joinLoadID.current++
    if (!api || !id) {
      setPeers([])
      setPeerNames({})
      setPeersLoading(false)
      setPeersLoadFailed(false)
      return
    }
    const client = api
    setBusy(true)
    try { await loadPeers(client, id, isSelectionCurrent, id === selectedIDRef.current) }
    finally { if (isSelectionCurrent()) setBusy(false) }
  }

  async function openPeer(peer: Peer) {
    const isPeerConfigCurrent = beginRequest(peerConfigLoadID, sessionID)
    const networkID = selectedID
    setActive(peer)
    setPeerConfig({ version: 1 })
    setPeerConfigLoaded(false)
    setPeerConfigLoadFailed(false)
    setError('')
    setModal('peer')
    try {
      const config = await api?.peerConfig(networkID, peer.node_id)
      if (!isPeerConfigCurrent()) return
      setPeerConfig(config ?? { version: 1, name: peer.node_id, notes: '' })
      setPeerConfigLoaded(true)
    } catch (cause) {
      if (isPeerConfigCurrent()) {
        setPeerConfigLoadFailed(true)
        setError(cause instanceof Error ? cause.message : 'Could not load peer details')
      }
    }
  }

  async function createNetwork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!api) return
    const client = api
    const isCreateNetworkCurrent = captureSession()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const network = { version: 1, name, id: slug(String(form.get('id') || name)), cidr: String(form.get('cidr') ?? '').trim() }
    setBusy(true)
    setError('')
    try {
      await client.createNetwork(network)
      if (!isCreateNetworkCurrent()) return
      closeModal()
      setNotice('Network created')
      await refresh(client, network.id, isCreateNetworkCurrent)
    } catch (cause) { if (isCreateNetworkCurrent()) setError(cause instanceof Error ? cause.message : 'Could not create network') }
    finally { if (isCreateNetworkCurrent()) setBusy(false) }
  }

  async function setNodeMaintenance(desiredState: 'running' | 'stopped') {
    if (!api || !active) return
    const isCurrent = captureSession()
    setBusy(true)
    setError('')
    try {
      const result = desiredState === 'running'
        ? await api.startNodeMaintenance(selectedID, active.node_id)
        : await api.stopNodeMaintenance(selectedID, active.node_id)
      if (!isCurrent()) return
      const nextDesired = result.maintenance_desired_state as 'running' | 'stopped'
      setPeers((previous) => previous.map((item) => item.node_id === active.node_id ? { ...item, maintenance_desired_state: nextDesired } : item))
      setActive((previous) => previous && previous.node_id === active.node_id ? { ...previous, maintenance_desired_state: nextDesired } : previous)
      setNotice(`Maintenance tunnel ${desiredState === 'running' ? 'start' : 'stop'} requested for ${active.node_id}.`)
    } catch (cause) {
      if (isCurrent()) setError(cause instanceof Error ? cause.message : 'Could not update maintenance tunnel state')
    } finally {
      if (isCurrent()) setBusy(false)
    }
  }

  async function savePeer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!api || !active) return
    const isSavePeerCurrent = captureSession()
    const form = new FormData(event.currentTarget)
    const tunnelAddress = String(form.get('tunnel_address') ?? '').trim()
    const mtuRaw = String(form.get('mtu') ?? '').trim()
    const keepaliveRaw = String(form.get('keepalive') ?? '').trim()
    const maintenanceBastion = form.get('maintenance_bastion') === 'on'
    const settingsPatch: { tunnel_address?: string; mtu?: number; keepalive?: number; maintenance_bastion?: boolean } = {}
    if (tunnelAddress && tunnelAddress !== (active.tunnel_address ?? '')) {
      settingsPatch.tunnel_address = tunnelAddress
    }
    if (maintenanceBastion !== Boolean(active.maintenance_bastion)) {
      settingsPatch.maintenance_bastion = maintenanceBastion
    }
    if (mtuRaw === '' && peerConfig.mtu !== undefined) {
      setError('MTU cannot be cleared once configured')
      return
    }
    if (mtuRaw !== '') {
      const mtu = Number(mtuRaw)
      if (!Number.isInteger(mtu) || mtu < 576 || mtu > 65535) {
        setError('MTU must be an integer between 576 and 65535')
        return
      }
      if (mtu !== (peerConfig.mtu ?? active.mtu)) {
        settingsPatch.mtu = mtu
      }
    }
    if (keepaliveRaw === '' && peerConfig.keepalive !== undefined) {
      setError('Keepalive cannot be cleared once configured')
      return
    }
    if (keepaliveRaw !== '') {
      const keepalive = Number(keepaliveRaw)
      if (!Number.isInteger(keepalive) || keepalive < 0 || keepalive > 65535) {
        setError('Keepalive must be an integer between 0 and 65535')
        return
      }
      if (keepalive !== (peerConfig.keepalive ?? active.keepalive)) {
        settingsPatch.keepalive = keepalive
      }
    }
    const config = {
      ...peerConfig,
      version: 1,
      name: String(form.get('name') ?? '').trim(),
      notes: String(form.get('notes') ?? '').trim(),
    }
    setBusy(true)
    setError('')
    try {
      if (Object.keys(settingsPatch).length > 0) {
        await api.updateNodeSettings(selectedID, active.node_id, settingsPatch)
        if (!isSavePeerCurrent()) return
        setPeers((previous) => previous.map((item) => item.node_id === active.node_id ? { ...item, ...settingsPatch } : item))
        setActive((previous) => previous && previous.node_id === active.node_id ? { ...previous, ...settingsPatch } : previous)
      }
      if (!isSavePeerCurrent()) return
      const nextConfig = {
        ...config,
        ...(settingsPatch.mtu !== undefined ? { mtu: settingsPatch.mtu } : {}),
        ...(settingsPatch.keepalive !== undefined ? { keepalive: settingsPatch.keepalive } : {}),
      }
      await api.savePeerConfig(selectedID, active.node_id, nextConfig)
      if (!isSavePeerCurrent()) return
      peerNameEditID.current = { ...peerNameEditID.current, [active.node_id]: (peerNameEditID.current[active.node_id] ?? 0) + 1 }
      failedPeerNameIDsRef.current.delete(active.node_id)
      setPeerConfig(nextConfig)
      setPeerNames((previous) => ({ ...previous, [active.node_id]: String(nextConfig.name) }))
      if (settingsPatch.tunnel_address !== undefined || settingsPatch.maintenance_bastion !== undefined) {
        const isPeerRefreshCurrent = beginRequest(peerLoadID, sessionID)
        const updatedPeers = await api.peers(selectedID)
        if (!isPeerRefreshCurrent()) return
        setPeers(updatedPeers)
      }
      closeModal()
      setNotice('Peer details saved')
    } catch (cause) { if (isSavePeerCurrent()) setError(cause instanceof Error ? cause.message : 'Could not save peer') }
    finally { if (isSavePeerCurrent()) setBusy(false) }
  }

  async function deletePeer() {
    if (!api || !active) return
    const client = api
    const peerID = active.node_id
    const networkID = selectedID
    const deletionKey = peerDeletionKey(client.baseURL, networkID, peerID)
    if (deletingPeerKeysRef.current.has(deletionKey)) return
    deletingPeerKeysRef.current.add(deletionKey)
    setDeletingPeerKeys((current) => new Set(current).add(deletionKey))
    const isDeleteSessionCurrent = captureSession()
    const modalInstanceID = peerConfigLoadID.current
    const isDeleteModalCurrent = () => isDeleteSessionCurrent()
      && peerConfigLoadID.current === modalInstanceID
      && selectedIDRef.current === networkID
      && modalRef.current === 'peer'
      && activePeerIDRef.current === peerID
    setBusy(true)
    setError('')
    try {
      await client.deletePeer(networkID, peerID)
      if (!isDeleteSessionCurrent()) return
      if (isDeleteModalCurrent()) closeModal()
      setNotice('Peer deleted')
      if (selectedIDRef.current === networkID) {
        peerLoadID.current++
        peerNameEditID.current = { ...peerNameEditID.current, [peerID]: (peerNameEditID.current[peerID] ?? 0) + 1 }
        setPeerNames((previous) => { const next = { ...previous }; delete next[peerID]; return next })
        await loadPeers(client, networkID, () => isDeleteSessionCurrent() && selectedIDRef.current === networkID, true)
      }
    } catch (cause) { if (isDeleteSessionCurrent()) setError(cause instanceof Error ? cause.message : 'Could not delete peer') }
    finally {
      deletingPeerKeysRef.current.delete(deletionKey)
      setDeletingPeerKeys((current) => {
        const next = new Set(current)
        next.delete(deletionKey)
        return next
      })
      if (isDeleteSessionCurrent()) setBusy(false)
    }
  }

  async function showJoin() {
    if (!api) return
    const isJoinRequestCurrent = beginRequest(joinLoadID, sessionID)
    const networkID = selectedID
    setError('')
    setJoinToken('')
    setShowJoinToken(false)
    setModal('join')
    try { const token = await api.joinToken(networkID); if (isJoinRequestCurrent()) setJoinToken(token) }
    catch (cause) { if (isJoinRequestCurrent()) setError(cause instanceof Error ? cause.message : 'Could not create join bundle') }
  }

  function openNetworkModal() {
    setError('')
    setModal('network')
  }

  function closeModal() {
    if (modal === 'join') {
      joinLoadID.current++
      setJoinToken('')
      setShowJoinToken(false)
    }
    if (modal === 'peer') peerConfigLoadID.current++
    setModal(null)
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(label)
      window.setTimeout(() => setCopied(''), COPY_RESET_MS)
    }
    catch { setError('Clipboard access is unavailable. Select and copy the command manually.') }
  }

  async function signOut() {
    const currentAPI = api
    if (currentAPI?.authMode === 'session') {
      setBusy(true)
      try {
        await currentAPI.logout()
      } catch (cause) {
        setError(cause instanceof Error ? `Could not end session: ${cause.message}` : 'Could not end session. Please try again.')
        setBusy(false)
        return
      }
      setBusy(false)
    }
    sessionID.current++; refreshLoadID.current++; peerLoadID.current++; peerConfigLoadID.current++; joinLoadID.current++
    if (!clearSavedSession(SESSION_STORAGE_KEY)) setSessionStorageUnavailable(true)
    setAPI(null)
    setUsername('')
    setAuthMethod('api_key')
    serviceVersionLoadID.current++
    setServiceVersion('')
    setServiceVersionLoading(false)
    setNetworks([])
    setPeers([])
    setPeersLoading(false)
    setPeersLoadFailed(false)
    setNetworksLoading(false)
    setNetworksLoadFailed(false)
    setPeerNames({})
    failedPeerNameIDsRef.current.clear()
    peerNameNetworkIDRef.current = ''
    setSelectedID('')
    resetModalState()
    setBusy(false)
    setCredentials({ url: defaultServiceURL(configuredServiceURL, location.origin), key: '' })
  }

  return {
    credentials, setCredentials, serviceURLs, checkingSession, sessionStorageUnavailable, sessionStorageWarning: SESSION_STORAGE_WARNING, api, username, authMethod, networks,
    serviceVersion, serviceVersionLoading, selectedID, peers, peersLoading,
    peersLoadFailed, networksLoading, networksLoadFailed, peerNames, active,
    modal, peerConfig, peerConfigLoaded, peerConfigLoadFailed, joinToken,
    showJoinToken, setShowJoinToken, search, setSearch, busy, deletingPeerKeys,
    error, setError, notice, setNotice, copied, selected, peerCountLabel,
    filteredPeers, join, refresh, refreshPeers, pollPeers, signIn, signInWithGitHub, selectNetwork, openPeer, createNetwork,
    savePeer, setNodeMaintenance, deletePeer, showJoin, openNetworkModal, closeModal, copy, signOut,
    peerDeletionKey,
  }
}

function updateNetworkURL(id: string) {
  window.history.replaceState(window.history.state, '', networkURL(window.location.href, id))
}
