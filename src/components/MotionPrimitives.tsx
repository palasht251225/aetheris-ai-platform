"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * Scroll-linked 2px hairline progress indicator fixed at the very top of the viewport.
 */
export function ScrollProgressBar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      const scrollTop = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const pct = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;
      setProgress(pct);
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[70] h-[2px] pointer-events-none bg-transparent"
    >
      <div
        className="h-full origin-left bg-gradient-to-r from-blue-500 via-sky-400 to-emerald-400 transition-transform duration-75 will-change-transform"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}

/**
 * Damped spring reveal wrapper using IntersectionObserver.
 */
export function SpringReveal({
  children,
  delayMs = 0,
  className = "",
  y = 18,
}: {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
  y?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`motion-spring-reveal ${visible ? "is-visible" : ""} ${className}`}
      style={{
        transitionDelay: `${delayMs}ms`,
        ["--reveal-y" as string]: `${y}px`,
      }}
    >
      {children}
    </div>
  );
}

/**
 * Tactile 3D tilt + cursor-tracking radial spotlight surface with damped return physics.
 */
export function TiltSpotlightCard({
  children,
  className = "",
  maxTilt = 4,
  spotlightColor = "rgba(59, 130, 246, 0.14)",
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  spotlightColor?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const stateRef = useRef({
    rx: 0,
    ry: 0,
    trx: 0,
    try: 0,
    px: 50,
    py: 50,
    hovering: false,
    raf: 0,
  });

  const animate = () => {
    const s = stateRef.current;
    const el = ref.current;
    if (!el) return;

    // Critically-damped spring interpolation
    const stiffness = s.hovering ? 0.18 : 0.1;
    s.rx += (s.trx - s.rx) * stiffness;
    s.ry += (s.try - s.ry) * stiffness;

    el.style.transform = `perspective(900px) rotateX(${s.rx.toFixed(2)}deg) rotateY(${s.ry.toFixed(
      2
    )}deg) translate3d(0, ${s.hovering ? -2 : 0}px, 0)`;

    el.style.setProperty("--spot-x", `${s.px}%`);
    el.style.setProperty("--spot-y", `${s.py}%`);
    el.style.setProperty("--spot-opacity", s.hovering ? "1" : "0");

    const settled = Math.abs(s.trx - s.rx) < 0.02 && Math.abs(s.try - s.ry) < 0.02;
    if (!settled || s.hovering) {
      s.raf = requestAnimationFrame(animate);
    } else {
      s.raf = 0;
      el.style.transform = "";
    }
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    const s = stateRef.current;
    s.hovering = true;
    s.px = nx * 100;
    s.py = ny * 100;
    s.trx = (0.5 - ny) * (maxTilt * 2);
    s.try = (nx - 0.5) * (maxTilt * 2);

    if (!s.raf) s.raf = requestAnimationFrame(animate);
  };

  const handleLeave = () => {
    const s = stateRef.current;
    s.hovering = false;
    s.trx = 0;
    s.try = 0;
    if (!s.raf) s.raf = requestAnimationFrame(animate);
  };

  useEffect(() => {
    return () => {
      if (stateRef.current.raf) cancelAnimationFrame(stateRef.current.raf);
    };
  }, []);

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`spotlight-card relative overflow-hidden transition-shadow duration-300 will-change-transform ${className}`}
      style={{ ["--spot-color" as string]: spotlightColor }}
    >
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

/**
 * Magnetic spring wrapper for primary CTA buttons and interactive pills.
 */
export function MagneticWrap({
  children,
  strength = 0.22,
  className = "",
}: {
  children: React.ReactNode;
  strength?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const rect = el.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
    const clampedX = Math.max(-7, Math.min(7, dx));
    const clampedY = Math.max(-5, Math.min(5, dy));
    el.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0)`;
  };

  const handleLeave = () => {
    if (ref.current) {
      ref.current.style.transform = "translate3d(0, 0, 0)";
    }
  };

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`inline-flex transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Subtle ambient mouse-following glow for hero sections (composited, low-opacity).
 */
export function HeroSpotlightField() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    let tx = 50;
    let ty = 30;
    let x = 50;
    let y = 30;
    let raf = 0;

    const tick = () => {
      x += (tx - x) * 0.08;
      y += (ty - y) * 0.08;
      el.style.setProperty("--hero-x", `${x.toFixed(2)}%`);
      el.style.setProperty("--hero-y", `${y.toFixed(2)}%`);
      raf = requestAnimationFrame(tick);
    };

    const onMove = (e: MouseEvent) => {
      const parent = el.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      if (e.clientY > rect.bottom + 100) return;
      tx = ((e.clientX - rect.left) / rect.width) * 100;
      ty = ((e.clientY - rect.top) / rect.height) * 100;
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="hero-ambient-field pointer-events-none absolute inset-0"
    />
  );
}
