"use client";

// Smoothed pointer parallax and the ember canvas from the design reference.

import { useEffect, useRef } from "react";

type Ember = {
  x: number;
  y: number;
  r: number;
  v: number;
  d: number;
  a: number;
};

export function SceneEffects() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;

    const root = document.documentElement;
    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let raf = 0;
    let stopped = false;

    function onMove(event: PointerEvent) {
      tx = (event.clientX / window.innerWidth) * 2 - 1;
      ty = (event.clientY / window.innerHeight) * 2 - 1;
    }

    function tick() {
      if (stopped) return;
      cx += (tx - cx) * 0.08;
      cy += (ty - cy) * 0.08;
      root.style.setProperty("--px", cx.toFixed(4));
      root.style.setProperty("--py", cy.toFixed(4));
      raf = window.requestAnimationFrame(tick);
    }

    window.addEventListener("pointermove", onMove, { passive: true });
    raf = window.requestAnimationFrame(tick);

    return () => {
      stopped = true;
      window.cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!canvas || reduce) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const surface = canvas;
    const paint = context;

    let stopped = false;
    let raf = 0;
    let resume: ReturnType<typeof setTimeout> | undefined;
    let width = 0;
    let height = 0;
    const parts: Ember[] = [];

    function spawn(part: Ember, init: boolean) {
      part.x = Math.random() * width;
      part.y = init ? Math.random() * height : height + 10;
      part.r = Math.random() * 1.8 + 0.6;
      part.v = Math.random() * 0.5 + 0.25;
      part.d = Math.random() * Math.PI * 2;
      part.a = Math.random() * 0.6 + 0.4;
      return part;
    }

    function size() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = surface.clientWidth;
      height = surface.clientHeight;
      surface.width = width * dpr;
      surface.height = height * dpr;
      paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function frame() {
      if (stopped) return;
      if (document.hidden) {
        resume = setTimeout(() => {
          raf = window.requestAnimationFrame(frame);
        }, 500);
        return;
      }
      paint.clearRect(0, 0, width, height);
      for (const part of parts) {
        part.y -= part.v;
        part.d += 0.01;
        part.x += Math.sin(part.d) * 0.35;
        const flicker = part.a * (0.75 + 0.25 * Math.sin(part.d * 6)) * Math.min(1, part.y / (height * 0.25));
        const glow = paint.createRadialGradient(part.x, part.y, 0, part.x, part.y, part.r * 5);
        glow.addColorStop(0, `rgba(255,226,160,${flicker})`);
        glow.addColorStop(1, "rgba(255,170,70,0)");
        paint.fillStyle = glow;
        paint.beginPath();
        paint.arc(part.x, part.y, part.r * 5, 0, 7);
        paint.fill();
        if (part.y < -10) spawn(part, false);
      }
      raf = window.requestAnimationFrame(frame);
    }

    size();
    for (let index = 0; index < 70; index += 1) {
      parts.push(spawn({ x: 0, y: 0, r: 0, v: 0, d: 0, a: 0 }, true));
    }
    window.addEventListener("resize", size);
    raf = window.requestAnimationFrame(frame);

    return () => {
      stopped = true;
      window.cancelAnimationFrame(raf);
      if (resume !== undefined) clearTimeout(resume);
      window.removeEventListener("resize", size);
    };
  }, []);

  return (
    <div className="scene" aria-hidden="true">
      <div className="layer bg" />
      <div className="layer stars far" />
      <div className="layer stars" />
      <div className="layer rays" />
      <div className="layer fog" />
      <canvas id="embers" ref={canvasRef} />
      <div className="layer shade" />
    </div>
  );
}
