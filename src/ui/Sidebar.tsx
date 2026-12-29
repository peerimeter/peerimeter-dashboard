import { ArrowUpRight, CircleHelp, KeyRound, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useState } from 'react'
import { ServiceAPI } from '../api'
import { ServiceVersionText } from './ServiceVersionText'
import { readBooleanPreference, writeBooleanPreference } from './preferences'

export function Sidebar({ api, username, authMethod, serviceVersion, serviceVersionLoading, onShowCliCredentials, onSignOut }: {
  api: ServiceAPI
  username: string
  authMethod: 'api_key' | 'github'
  serviceVersion: string
  serviceVersionLoading: boolean
  onShowCliCredentials: () => void
  onSignOut: () => void
}) {
  const [collapsed, setCollapsed] = useState(() => readBooleanPreference('peerimeter.sidebar-collapsed'))
  function toggleCollapsed() {
    setCollapsed(current => {
      writeBooleanPreference('peerimeter.sidebar-collapsed', !current)
      return !current
    })
  }
  return <aside className={collapsed ? 'sidebar collapsed' : 'sidebar'}>
    <div className="sidebar-brand-row"><Brand /><button className="icon-button sidebar-toggle" type="button" aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} aria-expanded={!collapsed} onClick={toggleCollapsed}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button></div>
    <div className="side-label">WORKSPACE</div>
    <div className="service-tag">
      <span className="live-dot" />
      <span>
        <b>Service <ServiceVersionText version={serviceVersion} loading={serviceVersionLoading} /></b>
        <small>{new URL(api.baseURL).host}</small>
      </span>
    </div>
    <div className="sidebar-bottom">
      <div className="signed-in-user"><span>Signed in as</span><strong>{username || 'superadmin'}</strong><small>{authMethod === 'github' ? 'GitHub SSO' : 'API key'}</small></div>
      <a className="help-card" href="https://github.com/peerimeter/.github/blob/main/README.md#quick-setup-register-agents-through-the-service" target="_blank" rel="noreferrer">
        <CircleHelp size={16} /><span><b>Need a hand?</b><small>Read the setup guide</small></span><ArrowUpRight size={13} />
      </a>
      <button className="logout" onClick={onShowCliCredentials} title={collapsed ? 'CLI credentials' : undefined}><KeyRound size={15} /><span>CLI credentials</span></button>
      <button className="logout" onClick={onSignOut} title={collapsed ? 'Disconnect' : undefined}><LogOut size={15} /><span>Disconnect</span></button>
    </div>
  </aside>
}

export function Brand() {
  const meta = __DASHBOARD_VERSION__ && __DASHBOARD_VERSION__ !== 'dev'
    ? `${__DASHBOARD_VERSION__} · ${__DASHBOARD_COMMIT__}`
    : __DASHBOARD_COMMIT__
  return (
    <a className="brand" href="https://peerimeter.app/" aria-label={`Peerimeter home, dashboard ${meta}`}>
      <span className="brand-icon">p<span>.</span></span>
      <span>peerimeter<small>NETWORK DASHBOARD · {meta}</small></span>
    </a>
  )
}
