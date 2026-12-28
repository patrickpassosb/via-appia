// Daylight Architectural Live Traffic Replay for Av. Pereira Barreto & Corredor ABD.
// Real Eclipse SUMO v0.5 trajectories (seed=42) with rotated road-aligned vehicle silhouettes,
// interactive Before | After split curtain, 1-click Stacked mode, and click-to-zoom bottlenecks.
(function () {
  "use strict";

  const COPY = {
    pt: {
      beforeLabel: "Antes · Sem sincronia",
      afterShort: {
        "EXP-02": "Depois · Onda Verde (R$ 0)",
        "EXP-06": "Depois · Onda + Horários",
        "EXP-01": "Armadilha · +15s / −15s lateral"
      },
      scenBtns: [
        { id: "EXP-02", label: "1. Onda Verde (R$ 0)" },
        { id: "EXP-06", label: "2. Onda + Horários (−52%)" },
        { id: "EXP-01", label: "Não fazer: Lateral", warn: true }
      ],
      modeSplit: "Cortina",
      modeStack: "Empilhado",
      fullscreen: "Tela cheia ↗",
      backReport: "← Relatório",
      dragHint: "Arraste para comparar",
      resetZoom: "← Ver corredor inteiro",
      zooms: [
        { id: "all", label: "Corredor" },
        { id: "s5", label: "Av. Gilda" },
        { id: "s8", label: "Pilar" },
        { id: "s1", label: "Centro" }
      ],
      stoppedWord: "parados (média ciclo)",
      stoppedWordSm: "parados",
      abdWord: "ABD",
      playAria: "Tocar simulação",
      pauseAria: "Pausar simulação",
      curtainAria: "Divisor Antes e Depois",
      dirSouth: "← São Bernardo",
      dirNorth: "Centro →",
      legend: [
        { cls: "lg-stop", label: "Parado (<5 km/h)" },
        { cls: "lg-slow", label: "Lento" },
        { cls: "lg-flow", label: "Fluindo (>22 km/h)" },
        { cls: "lg-bus", label: "Trólebus ABD" },
        { cls: "lg-sig", label: "Semáforos S1–S9" }
      ],
      foot: "Física real Eclipse SUMO (semente 42, 07:19–07:27). Clique em um cruzamento para dar zoom ou arraste a cortina. Contagens aguardando DET (LAI 12001820269).",
      loading: "Carregando trajetórias reais do SUMO..."
    },
    en: {
      beforeLabel: "Before · Unsynced",
      afterShort: {
        "EXP-02": "After · Green Wave (R$ 0)",
        "EXP-06": "After · Wave + Stagger",
        "EXP-01": "Trap · Steal side green"
      },
      scenBtns: [
        { id: "EXP-02", label: "1. Green Wave (R$ 0)" },
        { id: "EXP-06", label: "2. Wave + Stagger (−52%)" },
        { id: "EXP-01", label: "Trap: Side streets", warn: true }
      ],
      modeSplit: "Split",
      modeStack: "Stacked",
      fullscreen: "Full screen ↗",
      backReport: "← Full report",
      dragHint: "Drag to compare",
      resetZoom: "← Full corridor",
      zooms: [
        { id: "all", label: "All" },
        { id: "s5", label: "Av. Gilda" },
        { id: "s8", label: "Pilar" },
        { id: "s1", label: "Centro" }
      ],
      stoppedWord: "avg stopped",
      stoppedWordSm: "stopped",
      abdWord: "ABD",
      playAria: "Play simulation",
      pauseAria: "Pause simulation",
      curtainAria: "Before and After comparison divider",
      dirSouth: "← São Bernardo",
      dirNorth: "Centro →",
      legend: [
        { cls: "lg-stop", label: "Stopped (<5 km/h)" },
        { cls: "lg-slow", label: "Slow" },
        { cls: "lg-flow", label: "Flowing (>22 km/h)" },
        { cls: "lg-bus", label: "Corredor ABD Bus" },
        { cls: "lg-sig", label: "Signals S1–S9" }
      ],
      foot: "Real Eclipse SUMO physics (seed 42, 07:19–07:27). Drag the divider or click any intersection to zoom. Volumes pending DET e-SIC #12001820269.",
      loading: "Loading real SUMO trajectories..."
    }
  };

  let cachedDataPromise = null;

  function computeHeadings(frames) {
    // Infer smooth road-aligned heading vectors (du, dv) per vehicle ID across keyframes
    // so even dead-stopped cars & articulated trolleybuses align faithfully with curved lanes.
    const lastVec = new Map();
    const firstValidVec = new Map();

    for (let f = 0; f < frames.length; f++) {
      const m0 = frames[f];
      const m1 = f + 1 < frames.length ? frames[f + 1] : null;
      const m2 = f + 2 < frames.length ? frames[f + 2] : null;
      for (const [id, v0] of m0.entries()) {
        let du = 0, dv = 0, found = false;
        if (m1 && m1.has(id)) {
          const p = m1.get(id);
          const a = p.u - v0.u, b = p.v - v0.v;
          if (a * a + b * b > 1.6) { du = a; dv = b; found = true; }
        }
        if (!found && m2 && m2.has(id)) {
          const p = m2.get(id);
          const a = p.u - v0.u, b = p.v - v0.v;
          if (a * a + b * b > 2.2) { du = a; dv = b; found = true; }
        }
        if (found) {
          const len = Math.hypot(du, dv) || 1;
          du /= len; dv /= len;
          lastVec.set(id, [du, dv]);
          if (!firstValidVec.has(id)) firstValidVec.set(id, [du, dv]);
          v0.du = du; v0.dv = dv;
        } else if (lastVec.has(id)) {
          const lv = lastVec.get(id);
          v0.du = lv[0]; v0.dv = lv[1];
        } else {
          v0.du = null; v0.dv = null;
        }
      }
    }
    // Backfill vehicles that started the window already stopped at a red signal
    for (let f = 0; f < frames.length; f++) {
      for (const [id, v0] of frames[f].entries()) {
        if (v0.du === null) {
          const fv = firstValidVec.get(id);
          if (fv) { v0.du = fv[0]; v0.dv = fv[1]; }
          else { v0.du = 1; v0.dv = 0; }
        }
      }
    }
  }

  async function loadReplayData() {
    if (cachedDataPromise) return cachedDataPromise;
    cachedDataPromise = (async () => {
      const b64 = window.CORRIDOR_REPLAY_GZ_B64;
      if (!b64) throw new Error("Missing replay_data.js bundle");
      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const ds = new DecompressionStream("gzip");
      const txt = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).text();
      const raw = JSON.parse(txt);

      const decoded = {};
      const bounds = raw.roads.bounds;
      const uSpan = bounds.uMax - bounds.uMin;
      const vSpan = bounds.vMax - bounds.vMin;
      for (const k of Object.keys(raw.scenarios)) {
        const sc = raw.scenarios[k];
        const colStr = atob(sc.colB64);
        const col = new Uint8Array(colStr.length);
        for (let i = 0; i < colStr.length; i++) col[i] = colStr.charCodeAt(i);
        const nRec = sc.nRec;
        const frames = [];
        let idx = 0;
        for (let f = 0; f < sc.counts.length; f++) {
          const cnt = sc.counts[f];
          const map = new Map();
          for (let i = 0; i < cnt; i++) {
            const id = col[idx] | (col[nRec + idx] << 8);
            const uq = col[2 * nRec + idx] | (col[3 * nRec + idx] << 8);
            const vq = col[4 * nRec + idx] | (col[5 * nRec + idx] << 8);
            const meta = col[6 * nRec + idx];
            idx++;
            map.set(id, {
              u: bounds.uMin + (uq / 65535) * uSpan,
              v: bounds.vMin + (vq / 65535) * vSpan,
              type: (meta >> 6) & 3,
              spd: meta & 63,
              du: 1,
              dv: 0
            });
          }
          frames.push(map);
        }
        computeHeadings(frames);
        // Precompute full-cycle (150s = 75 frames @ 2s) rolling average stopped cars & car speed
        // so offset traffic lights never create misleading 1-second phase-flip spikes in the HUD.
        const tel = sc.tel;
        const winN = 75;
        const rolling = [];
        let sumStop = 0, sumSpd = 0;
        for (let f = 0; f < tel.length; f++) {
          sumStop += tel[f][0];
          sumSpd += tel[f][2];
          if (f >= winN) {
            sumStop -= tel[f - winN][0];
            sumSpd -= tel[f - winN][2];
          }
          const denom = Math.min(f + 1, winN);
          rolling.push([Math.round(sumStop / denom), Math.round(sumSpd / denom)]);
        }
        decoded[k] = { frames, tls: sc.tls, tel, rolling };
      }
      return { raw, decoded };
    })();
    return cachedDataPromise;
  }

  function injectStyles() {
    if (document.getElementById("crp-daylight-styles")) return;
    const st = document.createElement("style");
    st.id = "crp-daylight-styles";
    st.textContent = `
      .crp-root {
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
        color: #0f172a;
      }
      .crp-stage {
        background: #ffffff;
        border: 1px solid #d5dde5;
        border-radius: 16px;
        overflow: hidden;
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.055);
      }
      .crp-root.is-full .crp-stage {
        box-shadow: 0 14px 36px rgba(15, 23, 42, 0.08);
      }
      .crp-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 14px;
        background: #ffffff;
        border-bottom: 1px solid #e6ebf1;
      }
      .crp-seg {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        background: #f1f5f9;
        border-radius: 999px;
        padding: 3px;
        gap: 2px;
      }
      .crp-tab {
        border: none;
        background: transparent;
        color: #475569;
        font-size: 12.5px;
        font-weight: 600;
        padding: 5px 12px;
        border-radius: 999px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.14s, color 0.14s, box-shadow 0.14s;
      }
      .crp-tab:hover { color: #0f172a; }
      .crp-tab.active {
        background: #0b7a6e;
        color: #ffffff;
        box-shadow: 0 1px 3px rgba(11, 122, 110, 0.28);
      }
      .crp-tab.warn.active {
        background: #b93822;
        color: #ffffff;
        box-shadow: 0 1px 3px rgba(185, 56, 34, 0.28);
      }
      .crp-tab:focus-visible, .crp-iconbtn:focus-visible, .crp-chip:focus-visible, .crp-handle:focus-visible {
        outline: 2px solid #0b7a6e;
        outline-offset: 2px;
      }
      .crp-right-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .crp-mode-seg .crp-tab {
        padding: 4px 10px;
        font-size: 12px;
      }
      .crp-mode-seg .crp-tab.active {
        background: #ffffff;
        color: #0f172a;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
      }
      .crp-linkbtn {
        font-size: 12px;
        font-weight: 600;
        color: #475569;
        text-decoration: none;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid #dde3ea;
        background: #ffffff;
        white-space: nowrap;
        transition: border-color 0.12s, color 0.12s, background 0.12s;
      }
      .crp-linkbtn:hover { color: #0f172a; border-color: #94a3b8; background: #f8fafc; }

      /* Viewport */
      .crp-viewport {
        position: relative;
        width: 100%;
        height: 410px;
        background: #f1f3f0;
        user-select: none;
        touch-action: pan-y;
      }
      .crp-root.is-full .crp-viewport { height: 470px; }
      .crp-viewport.is-stack { height: 430px; }
      .crp-root.is-full .crp-viewport.is-stack { height: 500px; }
      .crp-viewport canvas {
        display: block;
        width: 100%;
        height: 100%;
      }

      /* Calm floating status badges inside the map */
      .crp-badge {
        position: absolute;
        top: 12px;
        display: flex;
        align-items: center;
        gap: 8px;
        background: rgba(255, 255, 255, 0.93);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border: 1px solid rgba(15, 23, 42, 0.10);
        border-radius: 10px;
        padding: 6px 11px;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
        pointer-events: none;
        z-index: 6;
      }
      .crp-badge.left { left: 12px; }
      .crp-badge.right { right: 12px; }
      .crp-badge.stack-top { left: 12px; top: 10px; }
      .crp-badge.stack-bot { left: 12px; top: calc(50% + 10px); }
      .crp-bdot {
        width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
      }
      .crp-bdot.bad { background: #dc2626; }
      .crp-bdot.good { background: #0b7a6e; }
      .crp-bdot.warn { background: #d97706; }
      .crp-bmeta { display: flex; flex-direction: column; gap: 1px; }
      .crp-btitle { font-size: 11px; font-weight: 700; color: #475569; line-height: 1.2; }
      .crp-bstat {
        font-size: 13px;
        font-weight: 800;
        color: #0f172a;
        font-variant-numeric: tabular-nums;
        line-height: 1.2;
        display: flex;
        align-items: baseline;
        gap: 6px;
      }
      .crp-bsub { font-size: 11.5px; font-weight: 600; color: #64748b; }
      .crp-delta {
        font-size: 11.5px;
        font-weight: 800;
        padding: 1px 6px;
        border-radius: 999px;
      }
      .crp-delta.good { background: #e6f6f3; color: #075950; }
      .crp-delta.bad { background: #fee2e2; color: #991b1b; }
      .crp-delta.flat { background: #f1f5f9; color: #475569; }

      /* Interactive Split Curtain */
      .crp-curtain {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 2px;
        background: #0f172a;
        box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.85);
        transform: translateX(-1px);
        z-index: 4;
        cursor: ew-resize;
        touch-action: none;
      }
      .crp-curtain::before {
        content: "";
        position: absolute;
        top: 0; bottom: 0; left: -18px; right: -18px;
      }
      .crp-handle {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 38px;
        height: 38px;
        border-radius: 50%;
        background: #ffffff;
        border: 2px solid #0f172a;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.22);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #0f172a;
        cursor: ew-resize;
        transition: transform 0.12s ease, box-shadow 0.12s ease;
      }
      .crp-curtain:hover .crp-handle, .crp-curtain.dragging .crp-handle {
        transform: translate(-50%, -50%) scale(1.08);
        box-shadow: 0 6px 20px rgba(15, 23, 42, 0.28);
      }
      .crp-hint {
        position: absolute;
        top: calc(50% + 27px);
        left: 50%;
        transform: translateX(-50%);
        background: rgba(15, 23, 42, 0.86);
        color: #ffffff;
        font-size: 10.5px;
        font-weight: 600;
        padding: 3px 9px;
        border-radius: 999px;
        white-space: nowrap;
        pointer-events: none;
        transition: opacity 0.25s ease;
      }
      .crp-hint.hidden { opacity: 0; }

      /* Quiet Zoom pills tucked inside bottom-right of map */
      .crp-zoom-dock {
        position: absolute;
        right: 12px;
        bottom: 10px;
        display: inline-flex;
        gap: 3px;
        background: rgba(255, 255, 255, 0.90);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border: 1px solid rgba(15, 23, 42, 0.10);
        border-radius: 999px;
        padding: 3px;
        box-shadow: 0 3px 10px rgba(15, 23, 42, 0.08);
        z-index: 6;
      }
      .crp-chip {
        border: none;
        background: transparent;
        color: #475569;
        font-size: 11px;
        font-weight: 600;
        padding: 4px 9px;
        border-radius: 999px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.12s, color 0.12s;
      }
      .crp-chip:hover { color: #0f172a; background: rgba(15, 23, 42, 0.05); }
      .crp-chip.active { background: #0f172a; color: #ffffff; }

      .crp-reset-zoom {
        position: absolute;
        left: 50%;
        top: 12px;
        transform: translateX(-50%);
        border: 1px solid rgba(15, 23, 42, 0.14);
        background: rgba(255, 255, 255, 0.95);
        color: #0f172a;
        font-size: 11.5px;
        font-weight: 700;
        padding: 5px 12px;
        border-radius: 999px;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(15, 23, 42, 0.10);
        z-index: 7;
      }
      .crp-reset-zoom:hover { background: #0f172a; color: #ffffff; }

      /* Slim bottom playback dock */
      .crp-dock {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 9px 14px;
        background: #ffffff;
        border-top: 1px solid #e6ebf1;
      }
      .crp-iconbtn {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: #0f172a;
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: background 0.12s, transform 0.1s;
      }
      .crp-iconbtn:hover { background: #0b7a6e; }
      .crp-iconbtn:active { transform: scale(0.95); }
      .crp-time {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12.5px;
        font-weight: 700;
        color: #0f172a;
        font-variant-numeric: tabular-nums;
        min-width: 60px;
      }
      .crp-scrub-wrap {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .crp-edge-t {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11px;
        color: #64748b;
        flex-shrink: 0;
      }
      .crp-scrub {
        flex: 1;
        min-width: 0;
        width: 100%;
        accent-color: #0b7a6e;
        height: 4px;
        cursor: pointer;
      }
      .crp-speeds {
        display: inline-flex;
        background: #f1f5f9;
        border-radius: 999px;
        padding: 2px;
        gap: 1px;
        flex-shrink: 0;
      }
      .crp-spd {
        border: none;
        background: transparent;
        color: #475569;
        font-size: 11px;
        font-weight: 700;
        padding: 4px 8px;
        border-radius: 999px;
        cursor: pointer;
      }
      .crp-spd.active { background: #ffffff; color: #0f172a; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.12); }

      /* Clean flush legend outside the stage */
      .crp-meta-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 16px;
        padding: 0 2px;
        font-size: 11.5px;
        color: #475569;
      }
      .crp-leg { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
      .crp-li { display: inline-flex; align-items: center; gap: 5px; }
      .crp-sw { display: inline-block; flex-shrink: 0; }
      .crp-sw.lg-stop { width: 11px; height: 6px; border-radius: 2px; background: #dc2626; border: 1px solid #991b1b; }
      .crp-sw.lg-slow { width: 11px; height: 6px; border-radius: 2px; background: #d97706; }
      .crp-sw.lg-flow { width: 11px; height: 6px; border-radius: 2px; background: #0f766e; }
      .crp-sw.lg-bus { width: 16px; height: 6px; border-radius: 2px; background: #0284c7; border: 1px solid #0369a1; }
      .crp-sw.lg-sig { width: 8px; height: 8px; border-radius: 50%; background: #16a34a; border: 1.5px solid #1e293b; }
      .crp-note { font-size: 11px; color: #64748b; line-height: 1.4; }
      .crp-loading {
        padding: 64px 16px;
        text-align: center;
        color: #64748b;
        font-size: 13px;
        background: #f1f3f0;
      }

      @media (max-width: 640px) {
        .crp-bar { padding: 8px 10px; gap: 6px; }
        .crp-tab { padding: 4px 9px; font-size: 11.5px; }
        .crp-viewport { height: 340px; }
        .crp-viewport.is-stack { height: 380px; }
        .crp-badge { padding: 5px 8px; top: 8px; max-width: calc(50% - 14px); }
        .crp-badge.left { left: 8px; }
        .crp-badge.right { right: 8px; }
        .crp-btitle { font-size: 10px; }
        .crp-bstat { font-size: 11.5px; flex-wrap: wrap; gap: 3px; }
        .crp-bsub { display: none; }
        .crp-edge-t { display: none; }
        .crp-dock { padding: 8px 10px; gap: 6px; }
        .crp-time { font-size: 11.5px; min-width: 54px; }
        .crp-spd { padding: 4px 6px; font-size: 10.5px; }
        .crp-zoom-dock { right: 8px; bottom: 8px; }
        .crp-chip { padding: 3px 7px; font-size: 10.5px; }
        .crp-reset-zoom { top: 54px; font-size: 11px; padding: 4px 10px; }
      }
    `;
    document.head.appendChild(st);
  }

  function formatClock(simSec) {
    const offset = Math.max(0, Math.round(simSec - 900));
    const h = 7 + Math.floor(offset / 3600);
    const m = Math.floor((offset % 3600) / 60);
    const s = offset % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function getTargetBounds(raw, zoomId) {
    const full = raw.roads.bounds;
    if (zoomId === "all") return { ...full };
    const byIdx = Object.fromEntries(raw.signals.map(s => [s.idx, s]));
    if (zoomId === "s5" && byIdx[5]) {
      return { uMin: byIdx[5].u - 410, uMax: byIdx[5].u + 410, vMin: byIdx[5].v - 185, vMax: byIdx[5].v + 185 };
    }
    if (zoomId === "s8" && byIdx[8]) {
      return { uMin: Math.max(full.uMin, byIdx[8].u - 340), uMax: byIdx[8].u + 480, vMin: byIdx[8].v - 185, vMax: byIdx[8].v + 185 };
    }
    if (zoomId === "s1" && byIdx[1] && byIdx[3]) {
      const midU = (byIdx[1].u + byIdx[3].u) / 2;
      const midV = (byIdx[1].v + byIdx[3].v) / 2;
      return { uMin: midU - 410, uMax: Math.min(full.uMax, midU + 410), vMin: midV - 185, vMax: midV + 185 };
    }
    return { ...full };
  }

  const ICON_PLAY = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2.5 1.5l8 4.5-8 4.5z"/></svg>';
  const ICON_PAUSE = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9" rx="0.8"/><rect x="7" y="1.5" width="3" height="9" rx="0.8"/></svg>';
  const ICON_GRIP = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5L2.5 8l3 3.5"/><path d="M10.5 4.5L13.5 8l-3 3.5"/></svg>';

  window.mountCorridorReplay = function mountCorridorReplay(container, opts) {
    injectStyles();
    const options = opts || {};
    let lang = options.lang === "en" ? "en" : "pt";
    let activeAfter = options.initialAfter || "EXP-02";
    let viewMode = "split"; // "split" | "stack"
    let zoomId = "all";
    let splitFrac = 0.50; // Dead-center between R. Mairinque & Av. Gilda, symmetrical between badges!
    let hasDragged = false;
    let speedMult = 4;
    let playing = !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    let curFrame = 94.0; // 07:22:08 — sharp contrast between EXP-00 jam and EXP-02 flow
    let hoveredSigIdx = null;
    let dataObj = null;
    let rafId = null;

    // Smooth camera state for exponential ease-out zoom transitions
    let cam = null;
    let targetCam = null;

    container.innerHTML = `<div class="crp-root ${options.fullscreen ? "is-full" : ""}"><div class="crp-stage"><div class="crp-loading">${COPY[lang].loading}</div></div></div>`;

    function projectPt(u, v, viewB, W, H, yTop, yBot) {
      const padX = 22;
      const sx = (W - padX * 2) / (viewB.uMax - viewB.uMin);
      const sy = (yBot - yTop) / (viewB.vMax - viewB.vMin);
      return [padX + (u - viewB.uMin) * sx, yTop + (viewB.vMax - v) * sy, sx, sy];
    }

    function drawCartographyBase(ctx, raw, viewB, W, yTop, yBot, T) {
      const H = yBot - yTop;
      const isZoomed = (viewB.uMax - viewB.uMin) < 1600;
      const isCompact = W < 520;

      // Warm daylight architectural ground (Apple Maps / NYT Graphics style)
      ctx.fillStyle = "#f1f3f0";
      ctx.fillRect(0, yTop, W, H);

      // Subtle cartographic block grid
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      for (let gx = 48; gx < W; gx += 96) {
        ctx.beginPath(); ctx.moveTo(gx, yTop); ctx.lineTo(gx, yBot); ctx.stroke();
      }
      for (let gy = yTop + 44; gy < yBot; gy += 64) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
      }

      function strokeRoads(lines, color, width, cap) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = cap || "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (const pts of lines) {
          for (let i = 0; i < pts.length; i++) {
            const [x, y] = projectPt(pts[i][0], pts[i][1], viewB, W, H, yTop + 26, yBot - 30);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }

      // 1. Quiet neighborhood street mesh (subtle white fill + hairline edge)
      strokeRoads(raw.roads.bg, "#dfe5ec", isZoomed ? 4.4 : 2.6, "round");
      strokeRoads(raw.roads.bg, "#f9fafb", isZoomed ? 3.0 : 1.5, "round");

      // 2. Cross-streets (crisp casing + seamless bright roadway)
      strokeRoads(raw.roads.cross, "#c2cdd8", isZoomed ? 9.5 : 5.6, "round");
      strokeRoads(raw.roads.cross, "#ffffff", isZoomed ? 7.8 : 4.0, "square");

      // 3. Av. Pereira Barreto main avenue (seamless dual-carriageway architectural road)
      strokeRoads(raw.roads.main, "#aebccb", isZoomed ? 18.0 : 11.5, "round");
      strokeRoads(raw.roads.main, "#ffffff", isZoomed ? 16.0 : 9.6, "square");

      // 4. Dedicated Corredor ABD center trolleybus lane (soft cool-teal transit surface)
      strokeRoads(raw.roads.abd, "#0d9488", isZoomed ? 8.0 : 5.2, "round");
      strokeRoads(raw.roads.abd, "#d6f2ee", isZoomed ? 6.4 : 4.0, "square");

      // 5. Real Corredor ABD station platforms
      if (raw.stations && raw.stations.length) {
        ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, sans-serif";
        for (const st of raw.stations) {
          if (st.u < viewB.uMin || st.u > viewB.uMax) continue;
          const [sx, sy] = projectPt(st.u, st.v, viewB, W, H, yTop + 26, yBot - 30);
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#0284c7";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(sx - 9, sy + 9, 18, 5.5, 2);
          ctx.fill();
          ctx.stroke();
          if (isZoomed) {
            const lbl = "Estação " + st.name;
            ctx.fillStyle = "#0369a1";
            ctx.fillText(lbl, sx - ctx.measureText(lbl).width / 2, sy + 24);
          }
        }
      }

      // Quiet directional compass marks along bottom-left / top-right (never colliding with zoom dock)
      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillStyle = "#64748b";
      if (!isCompact) {
        ctx.fillText(T.dirSouth, 12, yBot - 10);
        if (viewMode === "stack" && yTop === 0) {
          ctx.fillText(T.dirNorth, W - ctx.measureText(T.dirNorth).width - 12, yBot - 10);
        }
      }

      // Clickable intersection street labels
      const labeledIds = isZoomed
        ? new Set([1, 2, 3, 4, 5, 6, 7, 8, 9])
        : (isCompact ? new Set([9, 5, 1]) : new Set([9, 8, 6, 5, 3, 1]));

      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
      for (const s of raw.signals) {
        if (!labeledIds.has(s.idx)) continue;
        if (s.u < viewB.uMin - 40 || s.u > viewB.uMax + 40) continue;
        const [sx, sy] = projectPt(s.u, s.v, viewB, W, H, yTop + 26, yBot - 30);
        const clean = s.name
          .replace(/^S\d+\s*/, "")
          .replace("Av. Lauro Gomes", "Lauro Gomes")
          .replace("Airo", "Airó")
          .replace("Ibira", "Ibirá") || ("S" + s.idx);
        const label = isZoomed ? (`S${s.idx} · ${clean}`) : clean;
        const isHov = hoveredSigIdx === s.idx;

        if (isHov) {
          ctx.beginPath();
          ctx.arc(sx, sy, isZoomed ? 22 : 16, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(11, 122, 110, 0.12)";
          ctx.fill();
          ctx.strokeStyle = "rgba(11, 122, 110, 0.55)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        const tw = ctx.measureText(label).width;
        const lx = Math.max(10, Math.min(W - tw - 12, sx - tw / 2));
        const ly = Math.min(yBot - 24, sy + (isZoomed ? 34 : 26));
        ctx.fillStyle = isHov ? "#0f172a" : "rgba(255, 255, 255, 0.88)";
        ctx.beginPath();
        ctx.roundRect(lx - 5, ly - 10.5, tw + 10, 15, 4);
        ctx.fill();
        ctx.strokeStyle = isHov ? "#0f172a" : "rgba(15, 23, 42, 0.08)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = isHov ? "#ffffff" : "#334155";
        ctx.fillText(label, lx, ly + 0.5);
      }
    }

    function drawTrafficLayer(ctx, raw, scDec, viewB, W, yTop, yBot, frameFloat) {
      const H = yBot - yTop;
      const isZoomed = (viewB.uMax - viewB.uMin) < 1600;
      const maxF = scDec.frames.length - 1;
      const f0 = Math.max(0, Math.min(maxF, Math.floor(frameFloat)));
      const f1 = Math.min(maxF, f0 + 1);
      const alpha = frameFloat - f0;

      // 1. Crisp architectural traffic signals (stop line + compact charcoal lamp housing)
      const sigRow = scDec.tls[f0];
      for (let i = 0; i < raw.signals.length; i++) {
        const s = raw.signals[i];
        if (s.u < viewB.uMin - 40 || s.u > viewB.uMax + 40) continue;
        const [sx, sy] = projectPt(s.u, s.v, viewB, W, H, yTop + 26, yBot - 30);
        const packed = sigRow[i];
        const mainCode = (packed >> 2) & 3; // 0=R, 1=Y, 2=G
        const col = mainCode === 2 ? "#16a34a" : (mainCode === 1 ? "#eab308" : "#dc2626");

        // Crisp crosswalk / stop-bar gate across carriageway
        ctx.strokeStyle = mainCode === 2 ? "rgba(22, 163, 74, 0.35)" : "rgba(220, 38, 38, 0.42)";
        ctx.lineWidth = isZoomed ? 3.0 : 2.0;
        ctx.beginPath();
        ctx.moveTo(sx, sy - (isZoomed ? 16 : 11));
        ctx.lineTo(sx, sy + (isZoomed ? 16 : 11));
        ctx.stroke();

        // Compact charcoal signal housing with bright lamp dot
        const bx = sx;
        const by = sy - (isZoomed ? 22 : 16);
        const r = isZoomed ? 5.2 : 4.2;
        ctx.beginPath();
        ctx.arc(bx, by, r + 1.8, 0, Math.PI * 2);
        ctx.fillStyle = "#1e293b";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      }

      const map0 = scDec.frames[f0];
      const map1 = scDec.frames[f1];

      // 2. Cars & mixed buses — crisp rotated vehicle silhouettes (NO blurry glow blobs!)
      const carLen = isZoomed ? 11.5 : 7.4;
      const carWid = isZoomed ? 5.6 : 3.8;
      const mixLen = isZoomed ? 16.5 : 10.5;
      const mixWid = isZoomed ? 6.6 : 4.4;

      for (const [id, v0] of map0.entries()) {
        if (v0.type === 1) continue; // draw trolleybuses on top
        const v1 = map1.get(id);
        const u = v1 ? v0.u + (v1.u - v0.u) * alpha : v0.u;
        const v = v1 ? v0.v + (v1.v - v0.v) * alpha : v0.v;
        if (u < viewB.uMin - 25 || u > viewB.uMax + 25 || v < viewB.vMin - 25 || v > viewB.vMax + 25) continue;
        const spd = v1 ? v0.spd + (v1.spd - v0.spd) * alpha : v0.spd;
        const [x, y, sx, sy] = projectPt(u, v, viewB, W, H, yTop + 26, yBot - 30);

        const ang = Math.atan2(-v0.dv * sy, v0.du * sx);
        const isMix = v0.type === 2;
        const L = isMix ? mixLen : carLen;
        const B = isMix ? mixWid : carWid;

        let fill = "#0f766e";
        let stroke = "#0a524c";
        if (spd < 5) { fill = "#dc2626"; stroke = "#991b1b"; }
        else if (spd < 22) { fill = "#d97706"; stroke = "#92400e"; }

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        // Subtle contact shadow for daylight crispness
        ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
        ctx.beginPath();
        ctx.roundRect(-L / 2 + 0.7, -B / 2 + 1.0, L, B, 1.8);
        ctx.fill();
        // Vehicle body
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.roundRect(-L / 2, -B / 2, L, B, 1.8);
        ctx.fill();
        ctx.stroke();
        // Tiny front windshield highlight when zoomed
        if (isZoomed) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
          ctx.fillRect(L * 0.14, -B * 0.34, L * 0.22, B * 0.68);
        }
        ctx.restore();
      }

      // 3. Corredor ABD Articulated Trolleybuses (crisp rotated cobalt transit capsules!)
      const bLen = isZoomed ? 24.0 : 16.0;
      const bWid = isZoomed ? 7.8 : 5.4;
      for (const [id, v0] of map0.entries()) {
        if (v0.type !== 1) continue;
        const v1 = map1.get(id);
        const u = v1 ? v0.u + (v1.u - v0.u) * alpha : v0.u;
        const v = v1 ? v0.v + (v1.v - v0.v) * alpha : v0.v;
        if (u < viewB.uMin - 35 || u > viewB.uMax + 35 || v < viewB.vMin - 35 || v > viewB.vMax + 35) continue;
        const [x, y, sx, sy] = projectPt(u, v, viewB, W, H, yTop + 26, yBot - 30);
        const ang = Math.atan2(-v0.dv * sy, v0.du * sx);

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        // Ground shadow
        ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
        ctx.beginPath();
        ctx.roundRect(-bLen / 2 + 1.0, -bWid / 2 + 1.4, bLen, bWid, 2.5);
        ctx.fill();
        // Articulated bus body
        ctx.fillStyle = "#0284c7";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(-bLen / 2, -bWid / 2, bLen, bWid, 2.5);
        ctx.fill();
        ctx.stroke();
        // Center articulation joint + crisp white roof accent
        ctx.fillStyle = "rgba(12, 74, 110, 0.65)";
        ctx.fillRect(-1.0, -bWid / 2 + 0.6, 2.0, bWid - 1.2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
        ctx.fillRect(bLen * 0.24, -bWid * 0.30, bLen * 0.16, bWid * 0.60);
        ctx.restore();
      }
    }

    function drawAll() {
      if (!dataObj || !cam) return;
      const cv = container.querySelector('[data-el="canvas"]');
      if (!cv) return;
      const rect = cv.getBoundingClientRect();
      const W = Math.max(280, Math.round(rect.width));
      const H = Math.max(200, Math.round(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }

      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const T = COPY[lang];
      const { raw, decoded } = dataObj;

      if (viewMode === "split") {
        // Draw shared architectural base map ONCE across full viewport
        drawCartographyBase(ctx, raw, cam, W, 0, H, T);

        const splitPx = Math.round(W * splitFrac);

        // Left side of curtain = BEFORE (EXP-00 Unsynced)
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitPx, H);
        ctx.clip();
        // Whisper-warm tint on the "Before" side so the boundary is subconsciously legible
        ctx.fillStyle = "rgba(220, 38, 38, 0.025)";
        ctx.fillRect(0, 0, splitPx, H);
        drawTrafficLayer(ctx, raw, decoded["EXP-00"], cam, W, 0, H, curFrame);
        ctx.restore();

        // Right side of curtain = AFTER (EXP-02 / EXP-06 / EXP-01)
        ctx.save();
        ctx.beginPath();
        ctx.rect(splitPx, 0, W - splitPx, H);
        ctx.clip();
        ctx.fillStyle = activeAfter === "EXP-01" ? "rgba(217, 119, 6, 0.025)" : "rgba(11, 122, 110, 0.025)";
        ctx.fillRect(splitPx, 0, W - splitPx, H);
        drawTrafficLayer(ctx, raw, decoded[activeAfter], cam, W, 0, H, curFrame);
        ctx.restore();
      } else {
        // Stacked mode: two clean full-width daylight maps separated by a 1px architectural divider
        const mid = Math.floor(H / 2);
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, W, mid); ctx.clip();
        drawCartographyBase(ctx, raw, cam, W, 0, mid, T);
        drawTrafficLayer(ctx, raw, decoded["EXP-00"], cam, W, 0, mid, curFrame);
        ctx.restore();

        ctx.save();
        ctx.beginPath(); ctx.rect(0, mid, W, H - mid); ctx.clip();
        drawCartographyBase(ctx, raw, cam, W, mid, H, T);
        drawTrafficLayer(ctx, raw, decoded[activeAfter], cam, W, mid, H, curFrame);
        ctx.restore();

        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(W, mid); ctx.stroke();
      }

      updateHUD(curFrame);
    }

    function updateHUD(frameFloat) {
      if (!dataObj) return;
      const T = COPY[lang];
      const q = (name) => container.querySelector(`[data-el="${name}"]`);
      const decB = dataObj.decoded["EXP-00"];
      const decA = dataObj.decoded[activeAfter];
      const f = Math.max(0, Math.min(decB.frames.length - 1, Math.round(frameFloat)));
      const simSec = dataObj.raw.winStartS + frameFloat * dataObj.raw.sampleDt;

      const elTime = q("time");
      if (!elTime) return;
      elTime.textContent = formatClock(simSec);

      const b = decB.rolling[f];
      const a = decA.rolling[f];
      const stopDiff = b[0] > 0 ? Math.round(((a[0] - b[0]) / b[0]) * 100) : 0;
      const spdB = Math.round(b[1] / 10);
      const spdA = Math.round(a[1] / 10);
      const isNarrow = container.getBoundingClientRect().width < 520;
      const sw = isNarrow ? T.stoppedWordSm : T.stoppedWord;

      q("bStat").innerHTML = `${b[0]} ${sw} <span class="crp-bsub">· ${spdB} km/h</span>`;
      const dCls = stopDiff <= -5 ? "good" : (stopDiff >= 5 ? "bad" : "flat");
      const dTxt = `${stopDiff <= 0 ? "−" : "+"}${Math.abs(stopDiff)}%`;
      q("aStat").innerHTML = `${a[0]} ${sw} <span class="crp-delta ${dCls}">${dTxt}</span> <span class="crp-bsub">· ${spdA} km/h</span>`;
    }

    function pickSignalAt(clientX, clientY) {
      if (!dataObj || !cam) return null;
      const cv = container.querySelector('[data-el="canvas"]');
      if (!cv) return null;
      const rect = cv.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const W = rect.width;
      const H = rect.height;
      const yTop = viewMode === "stack" && py > H / 2 ? Math.floor(H / 2) : 0;
      const yBot = viewMode === "stack" ? (py > H / 2 ? H : Math.floor(H / 2)) : H;

      let best = null, bestD = 34;
      for (const s of dataObj.raw.signals) {
        const [sx, sy] = projectPt(s.u, s.v, cam, W, yBot - yTop, yTop + 26, yBot - 30);
        const d = Math.hypot(px - sx, py - sy);
        if (d < bestD) { bestD = d; best = s.idx; }
      }
      return best;
    }

    function zoomToSignalIdx(idx) {
      if (idx === 5) setZoom("s5");
      else if (idx === 8 || idx === 9 || idx === 7 || idx === 6) setZoom("s8");
      else setZoom("s1");
    }

    function setZoom(nextZoom) {
      zoomId = nextZoom;
      if (dataObj) targetCam = getTargetBounds(dataObj.raw, zoomId);
      renderDOM();
      drawAll();
    }

    function renderDOM() {
      if (!dataObj) return;
      const T = COPY[lang];
      const maxF = dataObj.decoded["EXP-00"].frames.length - 1;
      const isTrap = activeAfter === "EXP-01";
      const navLink = options.fullscreen
        ? `<a class="crp-linkbtn" href="index.html?lang=${lang}">${T.backReport}</a>`
        : `<a class="crp-linkbtn" href="replay.html?lang=${lang}" target="_blank" rel="noopener">${T.fullscreen}</a>`;

      const badgeBeforeCls = viewMode === "split" ? "left" : "stack-top";
      const badgeAfterCls = viewMode === "split" ? "right" : "stack-bot";

      container.innerHTML = `
        <div class="crp-root ${options.fullscreen ? "is-full" : ""}">
          <div class="crp-stage">
            <div class="crp-bar">
              <div class="crp-seg" data-el="scens" role="tablist">
                ${T.scenBtns.map(b => `<button class="crp-tab ${b.warn ? "warn" : ""} ${activeAfter === b.id ? "active" : ""}" data-scen="${b.id}" type="button" role="tab" aria-selected="${activeAfter === b.id}">${b.label}</button>`).join("")}
              </div>
              <div class="crp-right-actions">
                <div class="crp-seg crp-mode-seg" data-el="modes">
                  <button class="crp-tab ${viewMode === "split" ? "active" : ""}" data-mode="split" type="button">${T.modeSplit}</button>
                  <button class="crp-tab ${viewMode === "stack" ? "active" : ""}" data-mode="stack" type="button">${T.modeStack}</button>
                </div>
                ${navLink}
              </div>
            </div>

            <div class="crp-viewport ${viewMode === "stack" ? "is-stack" : ""}" data-el="vp">
              <canvas data-el="canvas"></canvas>

              <div class="crp-badge ${badgeBeforeCls}">
                <span class="crp-bdot bad"></span>
                <div class="crp-bmeta">
                  <span class="crp-btitle">${T.beforeLabel}</span>
                  <span class="crp-bstat" data-el="bStat">—</span>
                </div>
              </div>

              <div class="crp-badge ${badgeAfterCls}">
                <span class="crp-bdot ${isTrap ? "warn" : "good"}"></span>
                <div class="crp-bmeta">
                  <span class="crp-btitle">${T.afterShort[activeAfter]}</span>
                  <span class="crp-bstat" data-el="aStat">—</span>
                </div>
              </div>

              ${zoomId !== "all" ? `<button class="crp-reset-zoom" type="button" data-el="resetZoom">${T.resetZoom}</button>` : ""}

              ${viewMode === "split" ? `
                <div class="crp-curtain" data-el="curtain" style="left:${(splitFrac * 100).toFixed(2)}%">
                  <div class="crp-handle" data-el="handle" role="slider" tabindex="0" aria-label="${T.curtainAria}" aria-valuemin="10" aria-valuemax="90" aria-valuenow="${Math.round(splitFrac * 100)}">${ICON_GRIP}</div>
                  <div class="crp-hint ${hasDragged ? "hidden" : ""}" data-el="hint">${T.dragHint}</div>
                </div>
              ` : ""}

              <div class="crp-zoom-dock" data-el="zooms">
                ${T.zooms.map(z => `<button class="crp-chip ${zoomId === z.id ? "active" : ""}" data-zoom="${z.id}" type="button">${z.label}</button>`).join("")}
              </div>
            </div>

            <div class="crp-dock">
              <button class="crp-iconbtn" type="button" data-el="play" aria-label="${playing ? T.pauseAria : T.playAria}">${playing ? ICON_PAUSE : ICON_PLAY}</button>
              <span class="crp-time" data-el="time">07:22:08</span>
              <div class="crp-scrub-wrap">
                <span class="crp-edge-t">07:19</span>
                <input class="crp-scrub" data-el="scrub" type="range" min="0" max="${maxF}" step="0.05" value="${curFrame.toFixed(2)}" aria-label="Simulation timeline">
                <span class="crp-edge-t">07:27</span>
              </div>
              <div class="crp-speeds" data-el="speeds">
                ${[1, 4, 10].map(s => `<button class="crp-spd ${speedMult === s ? "active" : ""}" data-spd="${s}" type="button">${s}×</button>`).join("")}
              </div>
            </div>
          </div>

          <div class="crp-meta-foot">
            <div class="crp-leg">
              ${T.legend.map(l => `<span class="crp-li"><span class="crp-sw ${l.cls}"></span>${l.label}</span>`).join("")}
            </div>
            <span class="crp-note">${T.foot}</span>
          </div>
        </div>`;

      const q = (name) => container.querySelector(`[data-el="${name}"]`);

      q("play").addEventListener("click", () => {
        playing = !playing;
        q("play").innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
        q("play").setAttribute("aria-label", playing ? T.pauseAria : T.playAria);
      });

      q("speeds").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-spd]");
        if (!b) return;
        speedMult = Number(b.dataset.spd);
        q("speeds").querySelectorAll(".crp-spd").forEach(el => el.classList.remove("active"));
        b.classList.add("active");
      });

      q("scens").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-scen]");
        if (!b) return;
        activeAfter = b.dataset.scen;
        renderDOM();
        drawAll();
        if (typeof options.onScenarioChange === "function") options.onScenarioChange(activeAfter);
      });

      q("modes").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-mode]");
        if (!b) return;
        viewMode = b.dataset.mode;
        renderDOM();
        drawAll();
      });

      q("zooms").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-zoom]");
        if (!b) return;
        setZoom(b.dataset.zoom);
      });

      const resetBtn = q("resetZoom");
      if (resetBtn) resetBtn.addEventListener("click", () => setZoom("all"));

      q("scrub").addEventListener("input", (e) => {
        curFrame = Number(e.target.value);
        drawAll();
      });

      // Draggable Split Curtain (pointer + touch + keyboard)
      const curtain = q("curtain");
      const vp = q("vp");
      if (curtain && vp) {
        const setSplitFromClientX = (cx) => {
          const r = vp.getBoundingClientRect();
          splitFrac = Math.max(0.08, Math.min(0.92, (cx - r.left) / r.width));
          curtain.style.left = (splitFrac * 100).toFixed(2) + "%";
          const h = q("handle");
          if (h) h.setAttribute("aria-valuenow", String(Math.round(splitFrac * 100)));
          if (!hasDragged) {
            hasDragged = true;
            const hint = q("hint");
            if (hint) hint.classList.add("hidden");
          }
          drawAll();
        };
        curtain.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          curtain.classList.add("dragging");
          curtain.setPointerCapture(e.pointerId);
          setSplitFromClientX(e.clientX);
        });
        curtain.addEventListener("pointermove", (e) => {
          if (!curtain.classList.contains("dragging")) return;
          setSplitFromClientX(e.clientX);
        });
        const stopDrag = () => curtain.classList.remove("dragging");
        curtain.addEventListener("pointerup", stopDrag);
        curtain.addEventListener("pointercancel", stopDrag);

        const handle = q("handle");
        if (handle) {
          handle.addEventListener("keydown", (e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              splitFrac = Math.max(0.08, Math.min(0.92, splitFrac + (e.key === "ArrowRight" ? 0.04 : -0.04)));
              curtain.style.left = (splitFrac * 100).toFixed(2) + "%";
              handle.setAttribute("aria-valuenow", String(Math.round(splitFrac * 100)));
              drawAll();
            }
          });
        }
      }

      // Direct map hover & click-to-zoom on intersections
      const cv = q("canvas");
      if (cv) {
        cv.addEventListener("mousemove", (e) => {
          const hit = pickSignalAt(e.clientX, e.clientY);
          if (hit !== hoveredSigIdx) {
            hoveredSigIdx = hit;
            cv.style.cursor = hit ? "pointer" : "default";
            drawAll();
          }
        });
        cv.addEventListener("mouseleave", () => {
          if (hoveredSigIdx !== null) {
            hoveredSigIdx = null;
            cv.style.cursor = "default";
            drawAll();
          }
        });
        cv.addEventListener("click", (e) => {
          const hit = pickSignalAt(e.clientX, e.clientY);
          if (hit !== null) {
            if (zoomId !== "all") setZoom("all");
            else zoomToSignalIdx(hit);
          }
        });
      }
    }

    let lastTs = performance.now();
    function tick(now) {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      if (dataObj) {
        // Smooth exponential ease-out camera zoom
        if (cam && targetCam) {
          const k = 1 - Math.exp(-10 * dt);
          cam.uMin += (targetCam.uMin - cam.uMin) * k;
          cam.uMax += (targetCam.uMax - cam.uMax) * k;
          cam.vMin += (targetCam.vMin - cam.vMin) * k;
          cam.vMax += (targetCam.vMax - cam.vMax) * k;
        }
        if (playing) {
          const maxF = dataObj.decoded["EXP-00"].frames.length - 1;
          curFrame += (dt * speedMult) / dataObj.raw.sampleDt;
          if (curFrame > maxF) curFrame = 0;
          const sc = container.querySelector('[data-el="scrub"]');
          if (sc) sc.value = curFrame.toFixed(2);
        }
        drawAll();
      }
      rafId = requestAnimationFrame(tick);
    }

    const onKeyDown = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) return;
      if (e.key === "Escape" && zoomId !== "all") {
        setZoom("all");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    loadReplayData().then((loaded) => {
      dataObj = loaded;
      cam = getTargetBounds(loaded.raw, zoomId);
      targetCam = { ...cam };
      renderDOM();
      drawAll();
      window.addEventListener("resize", drawAll);
      rafId = requestAnimationFrame(tick);
    }).catch((err) => {
      container.innerHTML = `<div class="crp-root"><div class="crp-stage"><div class="crp-loading">Replay error: ${String(err)}</div></div></div>`;
    });

    return {
      setLang(nextLang) {
        lang = nextLang === "en" ? "en" : "pt";
        if (dataObj) { renderDOM(); drawAll(); }
      },
      setAfter(expId) {
        if (expId === "EXP-02" || expId === "EXP-06" || expId === "EXP-01") {
          activeAfter = expId;
          if (dataObj) { renderDOM(); drawAll(); }
        }
      },
      destroy() {
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener("keydown", onKeyDown);
      }
    };
  };
})();
