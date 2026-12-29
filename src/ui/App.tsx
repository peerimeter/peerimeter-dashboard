import { useState } from 'react'
import { Activity, Check, ChevronRight, Globe2, Plus, RefreshCw, Shield, Users, X } from 'lucide-react'
import { ServiceVersionText } from './ServiceVersionText'
import { DashboardModal } from './DashboardModal'
import { LoginScreen, SessionRestoreScreen } from './LoginScreen'
import { Sidebar } from './Sidebar'
import { PeersTableSection, WelcomeSection } from './PeersTableSection'
import { PeerHealthGraph } from './PeerHealthGraph'
import { useDashboardController } from './useDashboardController'
import { CLICredentialsManager, CliConsentPage } from './CliAccess'
import './delete-peer.css'

export function App() {
  const {
    credentials, setCredentials, serviceURLs, checkingSession, sessionStorageUnavailable, sessionStorageWarning, api, networks,
    serviceVersion, serviceVersionLoading, selectedID, peers, peersLoading,
    peersLoadFailed, networksLoading, networksLoadFailed, peerNames, active,
    modal, peerConfig, peerConfigLoaded, peerConfigLoadFailed, joinToken,
    showJoinToken, setShowJoinToken, search, setSearch, busy, deletingPeerKeys,
    error, setError, notice, setNotice, copied, selected, peerCountLabel,
    filteredPeers, join, refresh, refreshPeers, pollPeers, signIn, signInWithGitHub, selectNetwork, openPeer, createNetwork, username, authMethod,
    savePeer, setNodeMaintenance, deletePeer, showJoin, openNetworkModal, closeModal, copy, signOut,
    peerDeletionKey,
  } = useDashboardController()
  const cliRequestID = new URLSearchParams(location.search).get('cli_request')
  const [showCliCredentials, setShowCliCredentials] = useState(false)
  const mainNetworks = networks.filter(network => network.kind !== 'maintenance')
  const mainNetwork = selected?.kind === 'maintenance'
    ? mainNetworks.find(network => network.id === selected.parent_network_id) ?? selected
    : selected
  const supportNetworks = mainNetwork ? networks.filter(network => network.kind === 'maintenance' && network.parent_network_id === mainNetwork.id) : []
  const selectedSupportID = selected?.kind === 'maintenance' && selected.parent_network_id === mainNetwork?.id ? selected.id : ''
  if (checkingSession) return <SessionRestoreScreen />

  if (!api) return <LoginScreen credentials={credentials} serviceURLs={serviceURLs} error={error} busy={busy} sessionStorageWarning={sessionStorageUnavailable ? sessionStorageWarning : ''} onCredentialsChange={setCredentials} onSubmit={signIn} onGitHubSignIn={signInWithGitHub} />

  if (cliRequestID) return <CliConsentPage api={api} requestID={cliRequestID} />

  return <div className="app-shell">
    <Sidebar api={api} username={username} authMethod={authMethod} serviceVersion={serviceVersion} serviceVersionLoading={serviceVersionLoading} networks={networks} selectedID={mainNetwork?.id ?? selectedID} networksLoading={networksLoading} onSelectNetwork={(id) => { setShowCliCredentials(false); void selectNetwork(id) }} onCreateNetwork={openNetworkModal} onShowCliCredentials={() => setShowCliCredentials(true)} onSignOut={signOut} />
    <main className="main-panel">
      <header className="topbar">
        <div className="breadcrumbs">
          <span>Networks</span>
          {selected && <><ChevronRight size={13} /><strong>{selected.name}</strong></>}
        </div>
        <div className="top-actions">
          <span className="secure-pill"><span className="live-dot" /> API connected</span>
          <button className="icon-button" aria-label="Refresh data" onClick={() => void refresh()}>
            <RefreshCw size={16} className={busy ? 'spin' : ''} />
          </button>
          <div className="avatar">P</div>
        </div>
      </header>
      {sessionStorageUnavailable && <div className="alert" role="status">{sessionStorageWarning}</div>}
      {error && <div className="alert error-alert" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></button></div>}
      {notice && <div className="alert success-alert" role="status"><Check size={15} /><span>{notice}</span><button type="button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={15} /></button></div>}
      {showCliCredentials ? <CLICredentialsManager api={api} networks={networks} onBack={() => setShowCliCredentials(false)} /> : !selected ? <WelcomeSection loading={networksLoading} failed={networksLoadFailed} onRefresh={() => void refresh()} onCreateNetwork={openNetworkModal} /> : <>
        <section className="page-heading">
          <div>
            <div className="network-picker">
              <label><span>Main network</span><select aria-label="Select main network" value={mainNetwork?.id ?? ''} onChange={(event) => { setShowCliCredentials(false); void selectNetwork(event.target.value) }}>{mainNetworks.map((network) => <option key={network.id} value={network.id}>{network.name}</option>)}</select></label>
              <label><span>Support network</span><select aria-label="Select support network" value={selectedSupportID} disabled={supportNetworks.length === 0} onChange={(event) => { setShowCliCredentials(false); void selectNetwork(event.target.value || mainNetwork?.id || '') }}><option value="">{supportNetworks.length ? 'No support network' : 'No support network'}</option>{supportNetworks.map((network) => <option key={network.id} value={network.id}>{network.name}</option>)}</select></label>
              <button className="icon-button" type="button" aria-label="Create network" onClick={openNetworkModal}><Plus size={16} /></button>
            </div>
            <div className="eyebrow">NETWORK OVERVIEW <span className="heading-dot">/</span> {selected.id}</div>
            <h1>{selected.name}</h1>
            <p>{selected.kind === 'maintenance' ? 'Read-only support tunnel overview for this network.' : 'Manage peer registrations for this network.'}</p>
          </div>
          {selected.kind !== 'maintenance' && (
            <button className="button primary" onClick={() => void showJoin()}>
              <Plus size={16} /> Add a peer
            </button>
          )}
        </section>
        <section className="stats-grid">
          <Stat icon={<Users size={17} />} label="Registered peers" value={peersLoading ? <span className="skeleton-bar skeleton-number" aria-hidden="true" /> : peerCountLabel} hint={peersLoading ? 'Loading network peers' : peersLoadFailed ? 'Could not load peer count' : 'Registered on this network'} />
          <Stat icon={<Globe2 size={17} />} label="Network range" value={selected.cidr} hint="Private IPv4 address space" />
          <Stat icon={<Activity size={17} />} label="Network status" value="Active" hint="Service API reachable" active />
        </section>
        {selected.kind !== 'maintenance' && !peersLoading && !peersLoadFailed && <PeerHealthGraph key={selected.id} api={api} networkID={selected.id} peers={peers} names={peerNames} />}
        <PeersTableSection api={api} selected={selected} peers={peers} peerNames={peerNames} filteredPeers={filteredPeers} peersLoading={peersLoading} peersLoadFailed={peersLoadFailed} peerCountLabel={peerCountLabel} search={search} onSearch={setSearch} onRefresh={() => void refreshPeers()} onPoll={pollPeers} onJoin={() => void showJoin()} onOpenPeer={(peer) => void openPeer(peer)} />
        <footer className="page-footer">
          <span><Shield size={13} /> Direct WireGuard mesh · No relay</span>
          <span>Peerimeter Service <ServiceVersionText version={serviceVersion} loading={serviceVersionLoading} /></span>
        </footer>
      </>}
    </main>

      {modal && (
        <DashboardModal
          modal={modal}
          active={active}
          selected={selected}
          peerConfig={peerConfig}
          peerConfigLoaded={peerConfigLoaded}
          peerConfigLoadFailed={peerConfigLoadFailed}
          join={join}
          joinToken={joinToken}
          showJoinToken={showJoinToken}
          copied={copied}
          error={error}
          busy={busy}
          deletingPeer={Boolean(api && active && deletingPeerKeys.has(peerDeletionKey(api.baseURL, selectedID, active.node_id)))}
          onClose={closeModal}
          onCreateNetwork={createNetwork}
          onSavePeer={savePeer}
          onStartMaintenance={() => void setNodeMaintenance('running')}
          onStopMaintenance={() => void setNodeMaintenance('stopped')}
          onDeletePeer={deletePeer}
          onToggleJoinToken={() => setShowJoinToken((shown) => !shown)}
          onCopy={(text, label) => void copy(text, label)}
        />
      )}
  </div>
}

function Stat({ icon, label, value, hint, active = false }: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  hint: string
  active?: boolean
}) {
  return (
    <article className="stat-card">
      <div className="stat-icon">{icon}</div>
      <span className="stat-label">{label}</span>
      <strong className={active ? 'stat-value status-value' : 'stat-value'}>
        {active && <i />}
        {value}
      </strong>
      <small>{hint}</small>
    </article>
  )
}
