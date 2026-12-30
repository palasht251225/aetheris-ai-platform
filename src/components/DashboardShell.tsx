"use client";

import React, { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { PanelLeft } from "lucide-react";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();

  // Auto-close mobile drawer on route change
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col font-sans">
      <Navbar />

      {/* Mobile Workspace Bar */}
      <div className="lg:hidden sticky top-[61px] z-30 flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-lg px-4 py-2">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="btn-tactile inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:text-white"
        >
          <PanelLeft className="h-3.5 w-3.5 text-blue-400" />
          Workspace Menu
        </button>
        <span className="text-[11px] font-mono text-zinc-500 truncate max-w-[180px]">
          {pathname}
        </span>
      </div>

      <div className="flex flex-1">
        {/* Desktop Sticky Sidebar */}
        <div className="hidden lg:block shrink-0">
          <Sidebar />
        </div>

        {/* Mobile Slide-Over Drawer with damped backdrop */}
        {drawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="relative z-10 animate-drawer-in shadow-2xl">
              <Sidebar onNavigate={() => setDrawerOpen(false)} />
            </div>
          </div>
        )}

        {/* Animated Main Content Viewport */}
        <main
          key={pathname}
          className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 lg:p-8 max-w-7xl animate-page-enter"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
