import clsx from "clsx";
import { Suspense } from "react";
import { Link, Outlet, ScrollRestoration, useLocation } from "react-router";
import { ExternalLink, Loading, Page } from "./primitives.tsx";

const NAV = [
  { to: "/agreements", label: "Agreements", match: ["/agreements", "/agreement/", "/doc/"] },
  { to: "/evals", label: "Evals", match: ["/evals"] },
  { to: "/method", label: "Method", match: ["/method"] },
  { to: "/connector", label: "Connector", match: ["/connector"] },
] as const;

export const REPOSITORY = "https://github.com/RobOHt/ima-rulebook";

export function Layout() {
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      {/* A hash link would be read by the hash router as a route, so the skip link moves focus itself. */}
      <button
        type="button"
        onClick={() => document.getElementById("main")?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </button>
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
        <Page className="flex min-h-14 flex-wrap items-center gap-x-8">
          <Link to="/" className="flex h-14 shrink-0 items-center text-[15px] font-semibold tracking-tight text-stone-900 hover:text-teal-800">
            IMA Rulebook
          </Link>
          <nav aria-label="Main" className="order-3 -mx-2.5 flex h-11 w-full items-stretch gap-1 overflow-x-auto [scrollbar-width:none] sm:order-none sm:mx-0 sm:h-14 sm:w-auto">
            {NAV.map((item) => {
              const active = item.match.some((m) => pathname === m || pathname.startsWith(m));
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "flex items-center border-b-2 px-2.5 text-sm transition-colors",
                    active ? "border-teal-700 font-medium text-teal-800" : "border-transparent text-stone-600 hover:text-stone-900",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex h-14 shrink-0 items-center text-sm">
            <ExternalLink href={REPOSITORY}>GitHub</ExternalLink>
          </div>
        </Page>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 pb-20 outline-none">
        <Suspense
          fallback={
            <Page>
              <Loading />
            </Page>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <footer className="border-t border-stone-200 bg-white">
        <Page className="py-6 text-xs leading-5 text-stone-500">
          Independent demo by Robin Zhong. Not affiliated with Casper Studios, Ode or any party to these agreements. The agreements are public SEC filings; the portfolios are synthetic.
        </Page>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
