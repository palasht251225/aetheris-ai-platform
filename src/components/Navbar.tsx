"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Image as ImageIcon, Zap, Menu, X, ArrowRight, User, Database, Activity } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { CREATOR_INFO } from "@/data/creator";

const NAV_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard/text-studio", label: "AI Writer", icon: Zap, iconColor: "text-amber-400" },
  { href: "/dashboard/media-studio", label: "Media", icon: ImageIcon, iconColor: "text-sky-400" },
  { href: "/dashboard/knowledge-base", label: "RAG", icon: Database, iconColor: "text-emerald-400" },
  { href: "/dashboard/chat", label: "Copilot" },
  { href: "/dashboard/system", label: "System", icon: Activity, iconColor: "text-blue-400" },
];

export default function Navbar() {
  const pathname = usePathname();
  const { subscription } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav
      className={`sticky top-0 z-50 w-full border-b transition-all duration-300 font-sans ${
        scrolled
          ? "border-zinc-800/90 bg-zinc-950/90 backdrop-blur-2xl shadow-lg shadow-black/30"
          : "border-zinc-800/60 bg-zinc-950/75 backdrop-blur-xl"
      }`}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        {/* Brand Logo & Creator Byline */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 via-sky-500 to-emerald-400 text-white font-black text-sm shadow-md shadow-blue-500/20 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105 group-hover:-rotate-3 group-active:scale-95">
            Æ
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-base tracking-tight text-white">
                Aetheris<span className="text-blue-400">.ai</span>
              </span>
              <span className="rounded-full bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 text-[9px] font-semibold text-blue-400">
                v2.0
              </span>
            </div>
            <p className="text-[10px] text-zinc-400">By {CREATOR_INFO.name}</p>
          </div>
        </Link>

        {/* Desktop Nav Links */}
        <div className="hidden lg:flex items-center gap-1 rounded-full border border-zinc-800/70 bg-zinc-900/50 px-1.5 py-1 text-xs font-medium">
          {NAV_LINKS.map((item) => {
            const isActive =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname?.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-all duration-200 ${
                  isActive
                    ? "bg-zinc-800 text-white shadow-sm"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
                }`}
              >
                {Icon && <Icon className={`h-3.5 w-3.5 ${item.iconColor}`} />}
                <span>{item.label}</span>
              </Link>
            );
          })}
          <Link
            href="/creator"
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-all duration-200 ${
              pathname === "/creator"
                ? "bg-emerald-500/20 text-emerald-300"
                : "text-zinc-300 hover:text-white hover:bg-zinc-800/50"
            }`}
          >
            <User className="h-3.5 w-3.5 text-emerald-400" />
            <span>About Palash</span>
          </Link>
        </div>

        {/* Right Actions */}
        <div className="hidden lg:flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-full bg-zinc-900/90 border border-zinc-800 px-3 py-1 text-xs text-zinc-300">
            <span className="flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-semibold text-white tabular-nums">{subscription.creditsRemaining}</span>
            <span className="text-zinc-500">credits</span>
          </div>

          <Link
            href="/dashboard"
            className="btn-tactile group inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-blue-600/25 hover:bg-blue-500"
          >
            <span>Launch Studio</span>
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5" />
          </Link>
        </div>

        {/* Mobile menu toggle */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label="Toggle navigation menu"
          className="lg:hidden btn-tactile rounded-lg border border-zinc-800 bg-zinc-900/70 p-2 text-zinc-300 hover:text-white"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="lg:hidden animate-page-enter border-b border-zinc-800 bg-zinc-950/95 backdrop-blur-xl px-4 pt-3 pb-5 space-y-1.5 text-xs">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className={`block rounded-xl px-3.5 py-2.5 font-medium transition-colors ${
                pathname === item.href
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
              }`}
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/creator"
            onClick={() => setMobileMenuOpen(false)}
            className="block rounded-xl px-3.5 py-2.5 font-medium text-emerald-400 hover:bg-zinc-900"
          >
            About Palash Tripathi
          </Link>
          <Link
            href="/dashboard/billing"
            onClick={() => setMobileMenuOpen(false)}
            className="block rounded-xl px-3.5 py-2.5 font-medium text-zinc-300 hover:bg-zinc-900"
          >
            Pricing &amp; Credits ({subscription.creditsRemaining} left)
          </Link>
        </div>
      )}
    </nav>
  );
}
