import { Link, NavLink, Outlet } from 'react-router-dom';
import { Logo } from './Logo';

const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/create', label: 'Create' },
  { to: '/piano', label: 'Piano' },
  { to: '/library', label: 'Library' },
];

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-night-950/70 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <Link to="/" aria-label="Melora home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="hidden gap-8 text-sm md:flex">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `relative py-1 transition-colors ${
                    isActive
                      ? 'text-ivory after:absolute after:inset-x-0 after:-bottom-1 after:h-px after:bg-peach-300'
                      : 'text-ivory-muted hover:text-ivory'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <Link
            to="/create"
            className="rounded-full bg-peach-300 px-4 py-1.5 text-sm font-medium text-night-950 transition hover:bg-peach-200"
          >
            Get Started
          </Link>
        </div>
        <nav aria-label="Main mobile" className="flex justify-center gap-6 pb-3 text-sm md:hidden">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'text-ivory' : 'text-ivory-muted')}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
