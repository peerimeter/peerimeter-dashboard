import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, Copy, Cpu, Eye, EyeOff, KeyRound, Shield, X } from 'lucide-react'
import { joinCommands } from '../api'
import type { Network, Peer, PeerConfig } from '../api'
import { shortKey, slug } from './format'

const dialogFocusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

type DashboardModalProps = {
  modal: 'network' | 'peer' | 'join'
  active: Peer | null
  selected: Network | null
  peerConfig: PeerConfig
  peerConfigLoaded: boolean
  peerConfigLoadFailed: boolean
  join: ReturnType<typeof joinCommands> | null
  joinToken: string
  showJoinToken: boolean
  copied: string
  error: string
  busy: boolean
  deletingPeer: boolean
  onClose: () => void
  onCreateNetwork: React.FormEventHandler<HTMLFormElement>
  onSavePeer: React.FormEventHandler<HTMLFormElement>
  onStartMaintenance: () => void
  onStopMaintenance: () => void
  onDeletePeer: () => void
  onToggleJoinToken: () => void
  onCopy: (text: string, label: string) => void
}

export function DashboardModal(props: DashboardModalProps) {
  const dialogRef = useRef<HTMLElement>(null)
  const closeOnBackdrop = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) props.onClose()
  }
  const manageDialogKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      props.onClose()
      return
    }
    if (event.key !== 'Tab') return

    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(dialogFocusableSelector) ?? [])
    if (focusable.length === 0) {
      event.preventDefault()
      return
    }

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const activeIndex = focusable.indexOf(document.activeElement as HTMLElement)
    if (event.shiftKey && activeIndex <= 0) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (activeIndex === focusable.length - 1 || activeIndex < 0)) {
      event.preventDefault()
      first.focus()
    }
  }

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const firstFocusable = dialogRef.current?.querySelector<HTMLElement>(dialogFocusableSelector)
    firstFocusable?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  return <div className="modal-backdrop" onMouseDown={closeOnBackdrop}>
    <section
      ref={dialogRef}
      className={`modal ${props.modal === 'join' ? 'join-modal' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dashboard-modal-title"
      onKeyDown={manageDialogKeys}
    >
      <ModalHeading {...props} />
      {props.modal === 'network' && <NetworkModal {...props} />}
      {props.modal === 'peer' && props.active && <PeerModal {...props} active={props.active} />}
      {props.modal === 'join' && <JoinModal {...props} />}
    </section>
  </div>
}

function ModalHeading({ modal, active, peerConfig, onClose }: DashboardModalProps) {
  const label = modal === 'network' ? 'NETWORK SETUP' : modal === 'peer' ? 'PEER DETAILS' : 'JOIN NETWORK'
  const title = modal === 'network' ? 'Create a network' : modal === 'peer' ? String(peerConfig.name || active?.node_id || 'Peer') : 'Invite a peer'

  return <header className="modal-heading">
    <div><span className="eyebrow">{label}</span><h2 id="dashboard-modal-title">{title}</h2></div>
    <button className="icon-button" aria-label="Close" onClick={onClose}><X size={17} /></button>
  </header>
}

function NetworkModal({ error, busy, onCreateNetwork, onClose }: DashboardModalProps) {
  const [name, setName] = useState('')
  const [id, setID] = useState('')
  const [idEdited, setIDEdited] = useState(false)

  function updateName(value: string) {
    setName(value)
    if (!idEdited) setID(slug(value))
  }

  return <form className="form-stack modal-body" onSubmit={onCreateNetwork}>
    <p className="modal-intro">Choose a name and a private address range for your WireGuard mesh.</p>
    <label>Network name<input name="name" required maxLength={128} placeholder="Engineering mesh" value={name} onChange={(event) => updateName(event.target.value)} /></label>
    <label>Network ID<input name="id" required maxLength={128} pattern="[A-Za-z0-9_.\-]+" placeholder="engineering-mesh" value={id} onChange={(event) => { setID(event.target.value); setIDEdited(true) }} /></label>
    <label>Private IPv4 CIDR<input name="cidr" required defaultValue="10.90.0.0/24" placeholder="10.90.0.0/24" /><small>Canonical private IPv4 range from /8 through /30. It must not overlap another network.</small></label>
    <ModalError error={error} />
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create network'}</button></div>
  </form>
}

function PeerModal({ active, selected, peerConfig, peerConfigLoaded, peerConfigLoadFailed, error, busy, deletingPeer, onSavePeer, onStartMaintenance, onStopMaintenance, onDeletePeer, onClose }: DashboardModalProps & { active: Peer }) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const readOnly = selected?.kind === 'maintenance'
  const submitPeerForm = (event: React.FormEvent<HTMLFormElement>) => {
    if (readOnly || confirmingDelete || busy || deletingPeer) {
      event.preventDefault()
      return
    }
    onSavePeer(event)
  }

  return <form className="form-stack modal-body" onSubmit={submitPeerForm}>
    <div className="peer-detail-card">
      <div className="peer-avatar large"><Cpu size={19} /></div>
      <div>
        <b>{active.node_id}</b>
        <small>{active.tunnel_address || 'Address pending'} · {active.public_endpoint || 'Endpoint not reported'}</small>
      </div>
    </div>
    <label>
      Display name
      <input
        name="name"
        key={peerConfigLoaded ? 'loaded' : 'loading'}
        maxLength={128}
        disabled={readOnly || busy || confirmingDelete || deletingPeer || !peerConfigLoaded}
        defaultValue={String(peerConfig.name ?? active.node_id)}
        placeholder="Build server"
      />
    </label>
    <label>
      Notes
      <textarea
        name="notes"
        key={peerConfigLoaded ? 'loaded' : 'loading'}
        rows={3}
        maxLength={1000}
        disabled={readOnly || busy || confirmingDelete || deletingPeer || !peerConfigLoaded}
        defaultValue={String(peerConfig.notes ?? '')}
        placeholder="Optional notes about this peer"
      />
    </label>
    <label>
      WireGuard IP
      <input
        name="tunnel_address"
        key={`tunnel-${active.node_id}-${peerConfigLoaded ? 'loaded' : 'loading'}`}
        disabled={readOnly || busy || confirmingDelete || deletingPeer || !peerConfigLoaded}
        defaultValue={active.tunnel_address ?? ''}
        placeholder="10.90.0.1"
      />
    </label>
    <label>
      MTU
      <input
        name="mtu"
        type="number"
        min={576}
        max={65535}
        key={`mtu-${active.node_id}-${peerConfigLoaded ? 'loaded' : 'loading'}`}
        disabled={readOnly || busy || confirmingDelete || deletingPeer || !peerConfigLoaded}
        defaultValue={peerConfig.mtu ?? active.mtu ?? ''}
        placeholder="1420"
      />
    </label>
    <label>
      Keepalive (seconds)
      <input
        name="keepalive"
        type="number"
        min={0}
        max={65535}
        key={`keepalive-${active.node_id}-${peerConfigLoaded ? 'loaded' : 'loading'}`}
        disabled={readOnly || busy || confirmingDelete || deletingPeer || !peerConfigLoaded}
        defaultValue={peerConfig.keepalive ?? active.keepalive ?? ''}
        placeholder="25"
      />
    </label>
    <label className="checkbox-row">
      <input
        name="maintenance_bastion"
        type="checkbox"
        key={`bastion-${active.node_id}-${peerConfigLoaded ? 'loaded' : 'loading'}`}
        disabled={readOnly || busy || confirmingDelete || deletingPeer || !peerConfigLoaded}
        defaultChecked={Boolean(active.maintenance_bastion)}
      />
      <span>Maintenance bastion (always-on admin peer for update handshake verification)</span>
    </label>
    <div className="peer-facts">
      <span>Agent version <code>{active.agent_cli_version || '—'}</code></span>
      <span>Join auth type <code>{active.auth_type === 'cli_credential' ? 'CLI credential' : active.auth_type === 'enrollment_token' ? 'Enrollment token' : '—'}</code></span>
      <span>OS <code>{active.os || '—'}</code></span>
      <span>Architecture <code>{active.arch || 'Unavailable'}</code></span>
      <span>WireGuard engine <code>{active.wireguard_engine || '—'}</code></span>
      <span>WireGuard backend <code>{active.wireguard_backend || '—'}</code></span>
      <span>STUN socket <code>{active.stun_socket || '—'}</code></span>
      <span>Termux app version <code>{active.termux_app_version || '—'}</code></span>
      <span>MTU <code>{active.mtu ?? '—'}</code></span>
      <span>Keepalive <code>{active.keepalive !== undefined ? `${active.keepalive}s` : '—'}</code></span>
      <span>IPv6 (interface) <code>{active.ipv6 ? (active.ipv6.primary_interface ? 'Enabled' : 'Disabled') : '—'}</code></span>
      <span>IPv6 (global) <code>{active.ipv6 ? (active.ipv6.global ? 'Enabled' : 'Disabled') : '—'}</code></span>
      <span>Local DNS (hosts file) <code>{active.hosts_file_managed !== undefined ? (active.hosts_file_managed ? 'Enabled' : 'Disabled') : '—'}</code></span>
      <span>Primary interface <code>{active.primary_interface || '—'} · {active.local_addresses?.join(', ') || '—'}</code></span>
      <span>Tunnel interface <code>{active.interface_name || '—'}</code></span>
      <span>Public key <code>{shortKey(active.public_key)}</code></span>
      <span>Listen port <code>{active.listen_port ?? '—'}</code></span>
      <span>Support interface <code>{active.maintenance_interface_name || (active.maintenance_public_key ? 'pm-support' : 'Not configured')}</code></span>
      <span>Maintenance IP <code>{active.maintenance_tunnel_address || 'Not configured'}</code></span>
      <span>Maintenance tunnel <code>{!active.maintenance_public_key ? 'Not configured' : active.maintenance_active ? 'Running' : 'Stopped'}{active.maintenance_desired_state ? ` (desired: ${active.maintenance_desired_state})` : ''}</code></span>
    </div>
    {!readOnly && active.maintenance_public_key && (
      <div className="modal-actions">
        <button
          type="button"
          className="button secondary"
          disabled={busy || deletingPeer || active.maintenance_desired_state === 'running' || (active.maintenance_active === true && active.maintenance_desired_state !== 'stopped')}
          onClick={onStartMaintenance}
        >
          Start maintenance
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy || deletingPeer || (active.maintenance_active === false && active.maintenance_desired_state !== 'running')}
          onClick={onStopMaintenance}
        >
          Stop maintenance
        </button>
      </div>
    )}
    <p className="readonly-note">{readOnly ? 'Read-only support network view. Edit or manage peers in the parent mesh network.' : 'Deleting this record removes its registration and saved details. This does not revoke the network join token, and this action does not confirm that existing WireGuard traffic has stopped.'}</p>
    <ModalError error={error} />
    {!readOnly && confirmingDelete && <p className="delete-confirmation" role="alert">Delete the registration for <b>{active.node_id}</b>? The network join token will remain valid, so a device with that token can register again.</p>}
    <div className="modal-actions">
      {readOnly ? (
        <button type="button" className="button secondary" onClick={onClose}>Close</button>
      ) : confirmingDelete ? (
        <>
          <button
            type="button"
            className="button secondary"
            disabled={busy || deletingPeer}
            onClick={() => setConfirmingDelete(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button danger"
            disabled={busy || deletingPeer}
            onClick={onDeletePeer}
          >
            {deletingPeer ? 'Deleting…' : busy ? 'Working…' : 'Confirm delete'}
          </button>
        </>
      ) : (
        <>
          <button type="button" className="button secondary" onClick={onClose}>Close</button>
          <button
            type="button"
            className="button danger"
            disabled={busy || deletingPeer || (!peerConfigLoaded && !peerConfigLoadFailed)}
            onClick={() => setConfirmingDelete(true)}
          >
            {deletingPeer ? 'Deleting…' : 'Delete peer'}
          </button>
          <button className="button primary" disabled={busy || deletingPeer || !peerConfigLoaded}>
            {busy ? 'Saving…' : 'Save details'}
          </button>
        </>
      )}
    </div>
  </form>
}

function JoinModal({ selected, join, joinToken, showJoinToken, copied, error, onClose, onToggleJoinToken, onCopy }: DashboardModalProps) {
  return <div className="modal-body join-body">
    <p className="modal-intro">Install the Peerimeter agent and pass the network-scoped token for <b>{selected?.name}</b> through a hidden prompt.</p>
    {!join && !error && <div className="loading-line"><span className="live-dot" />Preparing your join token…</div>}
    {join && <JoinInstructions join={join} joinToken={joinToken} showJoinToken={showJoinToken} copied={copied} onToggleJoinToken={onToggleJoinToken} onCopy={onCopy} />}
    <ModalError error={error} />
    <div className="modal-actions"><button className="button secondary" onClick={onClose}>Done</button></div>
  </div>
}

function JoinInstructions({ join, joinToken, showJoinToken, copied, onToggleJoinToken, onCopy }: {
  join: ReturnType<typeof joinCommands>
  joinToken: string
  showJoinToken: boolean
  copied: string
  onToggleJoinToken: () => void
  onCopy: (text: string, label: string) => void
}) {
  return <>
    <div className="join-token-row">
      <span className="join-token-heading"><KeyRound size={14} /><span><b>Join token</b><small>Reveal to select and copy manually, or use Copy token</small></span></span>
      <div className="join-token-actions">
        {showJoinToken ? (
          <code className="join-token-value" aria-label="Join token value" tabIndex={0}>
            {joinToken}
          </code>
        ) : (
          <span className="join-token-value join-token-masked" aria-label="Join token hidden">
            ••••••••••••••••
          </span>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={showJoinToken ? 'Hide join token' : 'Show join token'}
          aria-pressed={showJoinToken}
          onClick={onToggleJoinToken}
        >
          {showJoinToken ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
        <CopyButton copied={copied === 'token'} label="Copy token" copiedLabel="Copied" onCopy={() => onCopy(joinToken, 'token')} />
      </div>
    </div>
    <PlatformCommand title="Linux & macOS" subtitle="Run in Terminal" icon="$" command={join.unix} copied={copied === 'unix'} onCopy={() => onCopy(join.unix, 'unix')} />
    <PlatformCommand title="Windows" subtitle="Run PowerShell as Administrator" icon="PS" command={join.powershell} copied={copied === 'windows'} onCopy={() => onCopy(join.powershell, 'windows')} windows />
    <div className="token-note"><Shield size={15} /><span>This token authorizes agent access only to this network. The dashboard service key stays in the current browser tab session.</span></div>
  </>
}

function PlatformCommand({ title, subtitle, icon, command, copied, onCopy, windows = false }: {
  title: string
  subtitle: string
  icon: string
  command: string
  copied: boolean
  onCopy: () => void
  windows?: boolean
}) {
  return <div className="platform-block">
    <div className="platform-title">
      <div>
        <span className={windows ? 'platform-icon windows' : 'platform-icon'}>{icon}</span>
        <span><b>{title}</b><small>{subtitle}</small></span>
      </div>
      <CopyButton copied={copied} label="Copy" onCopy={onCopy} />
    </div>
    <pre>{command}</pre>
  </div>
}

function CopyButton({ copied, label, copiedLabel = 'Copied', onCopy }: {
  copied: boolean
  label: string
  copiedLabel?: string
  onCopy: () => void
}) {
  return <button type="button" className="copy-button" onClick={onCopy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? copiedLabel : label}</button>
}

function ModalError({ error }: { error: string }) {
  return error ? <p className="error-text modal-error" role="alert">{error}</p> : null
}
