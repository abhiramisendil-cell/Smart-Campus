import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Search,
  Server,
  Settings,
  UserCog,
  Wrench,
  X,
} from 'lucide-react';
import { AdminDashboard, type AdminSection } from './components/AdminDashboard';
import {
  BookingDetailModal,
  CancelBookingModal,
  RescheduleBookingModal,
} from './components/BookingModals';
import { CampusoraLogo } from './components/CampusoraLogo';
import {
  DepartmentDashboard,
  type DepartmentSection,
} from './components/DepartmentDashboard';
import { LoginPage } from './components/LoginPage';
import {
  GlobalSearchModal,
  NotificationDrawer,
  ProfileModal,
} from './components/NotificationCenter';
import {
  ResourceManagerDashboard,
  type ManagerSection,
} from './components/ResourceManagerDashboard';
import { fetchBootstrap, setAuthToken } from './lib/api';
import type { Booking, UserAccount, WorkspaceData } from './types';

type ActiveRoute =
  | `admin:${AdminSection}`
  | `dept:${DepartmentSection}`
  | `mgr:${ManagerSection}`;

interface NavItem {
  label: string;
  route: ActiveRoute;
  Icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export default function App() {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [activeRoute, setActiveRoute] = useState<ActiveRoute>('admin:overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const [nowClock, setNowClock] = useState(() => new Date());

  // Overlays & Global Search
  const [searchInput, setSearchInput] = useState('');
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowClock(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const data = await fetchBootstrap();
      setWorkspace(data);
    } catch (err: unknown) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to load workspace.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadWorkspace();
    }
  }, [user, loadWorkspace]);

  const handleAuthenticated = (loggedUser: UserAccount) => {
    setUser(loggedUser);
    if (loggedUser.role === 'ADMIN') setActiveRoute('admin:overview');
    else if (loggedUser.role === 'RESOURCE_MANAGER') setActiveRoute('mgr:overview');
    else setActiveRoute('dept:overview');
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setWorkspace(null);
    setProfileMenuOpen(false);
  };

  const unreadCount = useMemo(
    () => (workspace?.notifications ?? []).filter((n) => n.is_read === 0).length,
    [workspace]
  );

  const pendingApprovalsCount = useMemo(
    () =>
      (workspace?.bookings ?? []).filter((b) => b.status === 'PENDING').length +
      (workspace?.reschedulingRequests ?? []).filter((r) => r.status === 'PENDING').length,
    [workspace]
  );

  const activeConflictsCount = useMemo(
    () => (workspace?.conflictRecords ?? []).filter((c) => !c.resolved_at).length,
    [workspace]
  );

  const navItems: NavItem[] = useMemo(() => {
    if (!user) return [];
    if (user.role === 'ADMIN') {
      return [
        { label: 'Dashboard Overview', route: 'admin:overview', Icon: LayoutDashboard },
        { label: 'Manage Resources', route: 'admin:resources', Icon: Server },
        { label: 'Manage Departments', route: 'admin:departments', Icon: Building2 },
        { label: 'All Bookings', route: 'admin:bookings', Icon: ClipboardList },
        {
          label: 'Booking Approvals',
          route: 'admin:approvals',
          Icon: CheckSquare,
          badge: pendingApprovalsCount,
        },
        {
          label: 'Conflict Management',
          route: 'admin:conflicts',
          Icon: AlertTriangle,
          badge: activeConflictsCount,
        },
        { label: 'Reports', route: 'admin:reports', Icon: BarChart3 },
        { label: 'Settings', route: 'admin:settings', Icon: Settings },
      ];
    }

    if (user.role === 'DEPARTMENT') {
      return [
        { label: 'Dashboard', route: 'dept:overview', Icon: LayoutDashboard },
        { label: 'Book a Resource', route: 'dept:book', Icon: CalendarPlus },
        { label: 'Check Availability', route: 'dept:availability', Icon: MapPin },
        { label: 'My Bookings', route: 'dept:bookings', Icon: CalendarCheck },
        { label: 'Booking History', route: 'dept:history', Icon: History },
        {
          label: 'Notifications',
          route: 'dept:notifications',
          Icon: Bell,
          badge: unreadCount,
        },
      ];
    }

    return [
      { label: 'Dashboard', route: 'mgr:overview', Icon: LayoutDashboard },
      { label: 'Assigned Resources', route: 'mgr:resources', Icon: Server },
      { label: 'Daily Booking Schedule', route: 'mgr:schedule', Icon: CalendarDays },
      { label: 'Booking Verification', route: 'mgr:verification', Icon: ClipboardCheck },
      { label: 'Maintenance Records', route: 'mgr:maintenance', Icon: Wrench },
    ];
  }, [user, pendingApprovalsCount, activeConflictsCount, unreadCount]);

  // Enforce strict role-based route boundary
  const resolvedRoute: ActiveRoute = useMemo(() => {
    if (!user) return 'admin:overview';
    if (user.role === 'ADMIN' && activeRoute.startsWith('admin:')) return activeRoute;
    if (user.role === 'DEPARTMENT' && activeRoute.startsWith('dept:')) return activeRoute;
    if (user.role === 'RESOURCE_MANAGER' && activeRoute.startsWith('mgr:')) return activeRoute;
    if (user.role === 'ADMIN') return 'admin:overview';
    if (user.role === 'RESOURCE_MANAGER') return 'mgr:overview';
    return 'dept:overview';
  }, [user, activeRoute]);

  const activePageTitle = useMemo(() => {
    return navItems.find((item) => item.route === resolvedRoute)?.label || 'Dashboard';
  }, [navItems, resolvedRoute]);

  if (!user) {
    return <LoginPage onAuthenticated={handleAuthenticated} />;
  }

  const renderSidebarLinks = (isMobile = false) => (
    <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
      {navItems.map((item) => {
        const Icon = item.Icon;
        const active = resolvedRoute === item.route;
        return (
          <button
            key={item.route}
            type="button"
            onClick={() => {
              setActiveRoute(item.route);
              if (isMobile) setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-[#2563EB] text-white font-semibold'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon
                className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`}
              />
              {(!sidebarCollapsed || isMobile) && (
                <span className="truncate">{item.label}</span>
              )}
            </span>
            {typeof item.badge === 'number' &&
              item.badge > 0 &&
              (!sidebarCollapsed || isMobile) && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-md bg-[#0F9D8A] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                  {item.badge}
                </span>
              )}
          </button>
        );
      })}

      <div className="pt-4 mt-4 border-t border-white/10 space-y-1">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
        >
          <LogOut className="w-4 h-4 text-slate-400 shrink-0" />
          {(!sidebarCollapsed || isMobile) && <span>Logout</span>}
        </button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex">
      {/* Left Navigation Sidebar */}
      <aside
        className={`hidden lg:flex flex-col campusora-sidebar text-white shrink-0 transition-all duration-200 no-print ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="px-4 h-16 border-b border-white/10 flex items-center justify-between gap-2">
          <CampusoraLogo size={34} compact={sidebarCollapsed} variant="dark" />
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        {renderSidebarLinks(false)}

        {!sidebarCollapsed && (
          <div className="p-4 border-t border-white/10 text-[11px] text-slate-300 space-y-0.5">
            <div className="font-semibold text-white truncate">{user.full_name}</div>
            <div className="text-slate-400 truncate">
              {user.role === 'ADMIN'
                ? 'Administrator'
                : user.role === 'RESOURCE_MANAGER'
                  ? 'Resource Manager'
                  : user.department_name || 'Department'}
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/50 flex">
          <aside className="w-68 campusora-sidebar text-white h-full flex flex-col">
            <div className="px-4 h-16 border-b border-white/10 flex items-center justify-between">
              <CampusoraLogo size={34} variant="dark" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarLinks(true)}
          </aside>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean White Top Bar */}
        <header className="h-16 px-4 lg:px-7 border-b border-slate-200 bg-white flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg border border-slate-300 bg-white text-[#334155] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-base sm:text-lg text-[#172554] truncate">
                {activePageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative">
            <div className="hidden md:block text-xs text-[#64748B] tabular-nums pr-2">
              {nowClock.toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}{' '}
              · {nowClock.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
            </div>

            <div className="relative hidden sm:block w-52 lg:w-64">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onFocus={() => setSearchModalOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setSearchModalOpen(true);
                }}
                placeholder="Search bookings or resources..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-slate-300 focus:border-[#2563EB] focus:bg-white focus:outline-none text-xs text-[#1E293B]"
              />
            </div>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              aria-label="Notifications"
              className="relative p-2 rounded-lg border border-slate-300 bg-white hover:bg-[#F8FAFC] text-[#334155] cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-[#F8FAFC] cursor-pointer"
            >
              <div className="w-7 h-7 rounded-md bg-[#172554] text-white flex items-center justify-center font-display font-bold text-xs">
                {user.full_name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div className="hidden sm:block text-left leading-tight">
                <div className="text-xs font-semibold text-[#1E293B]">{user.full_name}</div>
                <div className="text-[10px] text-[#64748B]">
                  {user.role === 'ADMIN'
                    ? 'Admin'
                    : user.role === 'RESOURCE_MANAGER'
                      ? 'Resource Manager'
                      : user.department_name || 'Department'}
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 top-12 w-48 rounded-lg bg-white border border-slate-200 shadow-lg p-1.5 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setProfileOpen(true);
                  }}
                  className="w-full text-left px-3 py-2 rounded-md hover:bg-[#F8FAFC] text-[#1E293B] flex items-center gap-2 cursor-pointer"
                >
                  <UserCog className="w-3.5 h-3.5 text-[#2563EB]" />
                  Profile Settings
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left px-3 py-2 rounded-md hover:bg-rose-50 text-rose-700 flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Logout
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {loadingWorkspace && !workspace ? (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-24 rounded-xl campusora-card opacity-60" />
              ))}
            </div>
          ) : workspaceError ? (
            <div className="campusora-card rounded-xl p-8 text-center space-y-3">
              <div className="text-sm font-semibold text-rose-700">{workspaceError}</div>
              <button
                type="button"
                onClick={() => void loadWorkspace()}
                className="px-4 py-2 rounded-lg bg-[#2563EB] text-xs font-semibold text-white cursor-pointer"
              >
                Retry Loading Workspace
              </button>
            </div>
          ) : workspace ? (
            <>
              {user.role === 'ADMIN' && resolvedRoute.startsWith('admin:') && (
                <AdminDashboard
                  section={resolvedRoute.replace('admin:', '') as AdminSection}
                  user={user}
                  workspace={workspace}
                  onRefresh={loadWorkspace}
                  onNavigate={(sec) => setActiveRoute(`admin:${sec}`)}
                  onSelectBooking={(b) => setSelectedBooking(b)}
                />
              )}

              {user.role === 'DEPARTMENT' && resolvedRoute.startsWith('dept:') && (
                <DepartmentDashboard
                  section={resolvedRoute.replace('dept:', '') as DepartmentSection}
                  user={user}
                  workspace={workspace}
                  onRefresh={loadWorkspace}
                  onNavigate={(sec) => setActiveRoute(`dept:${sec}`)}
                  onSelectBooking={(b) => setSelectedBooking(b)}
                  onOpenCancel={(b) => setCancelTarget(b)}
                  onOpenReschedule={(b) => setRescheduleTarget(b)}
                />
              )}

              {user.role === 'RESOURCE_MANAGER' && resolvedRoute.startsWith('mgr:') && (
                <ResourceManagerDashboard
                  section={resolvedRoute.replace('mgr:', '') as ManagerSection}
                  user={user}
                  workspace={workspace}
                  onRefresh={loadWorkspace}
                  onNavigate={(sec) => setActiveRoute(`mgr:${sec}`)}
                  onSelectBooking={(b) => setSelectedBooking(b)}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Shared Modals */}
      {selectedBooking && (
        <BookingDetailModal
          booking={selectedBooking}
          user={user}
          onClose={() => setSelectedBooking(null)}
          onRefresh={loadWorkspace}
          onOpenCancel={(b) => setCancelTarget(b)}
          onOpenReschedule={(b) => setRescheduleTarget(b)}
        />
      )}

      {cancelTarget && (
        <CancelBookingModal
          booking={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onRefresh={loadWorkspace}
        />
      )}

      {rescheduleTarget && (
        <RescheduleBookingModal
          booking={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onRefresh={loadWorkspace}
        />
      )}

      {workspace && (
        <>
          <NotificationDrawer
            open={notificationsOpen}
            onClose={() => setNotificationsOpen(false)}
            notifications={workspace.notifications}
            onRefresh={loadWorkspace}
          />
          <GlobalSearchModal
            open={searchModalOpen}
            onClose={() => setSearchModalOpen(false)}
            workspace={workspace}
            initialQuery={searchInput}
            onSelectBooking={(b) => setSelectedBooking(b)}
          />
        </>
      )}

      <ProfileModal
        open={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onUpdated={(updated) => setUser(updated)}
      />
    </div>
  );
}
