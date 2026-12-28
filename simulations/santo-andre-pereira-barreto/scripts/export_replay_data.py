#!/usr/bin/env python3
"""
Export real Eclipse SUMO v0.5 vehicle & signal trajectories into web/replay_data.js
for the interactive Live Traffic Replay on Av. Pereira Barreto & Corredor ABD.

Deterministic (seed=42, exact v0.5 demand + signal + TSP logic), zero-server
(base64 gzip payload unpacked via browser DecompressionStream), reproducible from
net/pereira_barreto.net.xml and data/processed/*.json.
"""
from __future__ import annotations

import base64
import gzip
import json
import math
import struct
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import traci  # noqa: E402
from src.demand import generate_routes_file  # noqa: E402
from src.run_experiments import (  # noqa: E402
    EXPERIMENTS,
    GTFS_FILE,
    NET_FILE,
    TOPO_FILE,
    TSP_COOLDOWN_S,
    TSP_DETECT_DIST_M,
    TSP_DOWNSTREAM_OCC_LIMIT,
    TSP_MAX_EXTEND_S,
)
from src.signals import build_tls_additional_file  # noqa: E402

OUT_JS = ROOT / "web" / "replay_data.js"

SEED = 42
# 07:19:00 to 07:27:00 = 480s (3.2 full 150s signal cycles inside morning peak)
# MEASURE_START_S = 900 corresponds to 07:00:00.
WIN_START_S = 2040   # 07:19:00
WIN_END_S = 2520     # 07:27:00
SAMPLE_DT = 2        # 2s keyframes -> 241 frames, 60fps vehicle-ID interpolation

SCENARIO_IDS = ["EXP-00", "EXP-02", "EXP-06", "EXP-01"]


def make_projector(topo: dict):
    """Rotate SUMO coordinates so S09 (Lauro Gomes, SW) -> S01 (Ramiro Colleoni, NE) runs Left -> Right."""
    s01 = topo["corridor_tls"][0]
    s09 = topo["corridor_tls"][8]
    ox, oy = float(s09["x"]), float(s09["y"])
    dx = float(s01["x"]) - ox
    dy = float(s01["y"]) - oy
    theta = math.atan2(dy, dx)
    ct, st = math.cos(-theta), math.sin(-theta)

    def proj(x: float, y: float) -> tuple[float, float]:
        rx = x - ox
        ry = y - oy
        return (rx * ct - ry * st, rx * st + ry * ct)

    return proj, math.degrees(theta)


def extract_roads_and_stations(topo: dict, proj):
    """Extract real OSM corridor polylines & Corredor ABD station coordinates from the SUMO net."""
    u_min, u_max = -200.0, 2480.0
    v_min, v_max = -320.0, 320.0

    main_edges = (
        set(topo["nb_spine_edges"])
        | set(topo["sb_spine_edges"])
        | {e["id"] if isinstance(e, dict) else e for e in topo.get("pb_edges", [])}
    )
    abd_edges = (
        set(topo["abd_nb_spine_edges"])
        | {e["id"] if isinstance(e, dict) else e for e in topo.get("abd_edges", [])}
    )
    cross_edges = {e["id"] for e in topo["cross_approach_edges"]}

    roads = {0: [], 1: [], 2: [], 3: []}
    tree = ET.parse(NET_FILE)
    root = tree.getroot()

    lane_shapes: dict[str, list[tuple[float, float]]] = {}

    for edge in root.findall("edge"):
        if edge.attrib.get("function") in ("internal", "crossing", "walkingarea"):
            continue
        eid = edge.attrib["id"]
        lanes = edge.findall("lane")
        if not lanes:
            continue
        for ln in lanes:
            lid = ln.attrib["id"]
            if lid in topo.get("corridor_bus_stop_lanes", {}).values() or eid in abd_edges:
                pts_raw = [tuple(map(float, p.split(","))) for p in ln.attrib.get("shape", "").split()]
                lane_shapes[lid] = pts_raw

        lane = lanes[len(lanes) // 2]
        if lane.attrib.get("allow", "") == "pedestrian":
            continue
        shape_str = lane.attrib.get("shape", "")
        if not shape_str:
            continue
        pts = []
        in_box = False
        for pair in shape_str.split():
            xs, ys = pair.split(",")
            u, v = proj(float(xs), float(ys))
            if u_min <= u <= u_max and v_min <= v <= v_max:
                in_box = True
            pts.append((round(u), round(v)))
        if not in_box or len(pts) < 2:
            continue

        simp = [pts[0]]
        for p in pts[1:-1]:
            if abs(p[0] - simp[-1][0]) + abs(p[1] - simp[-1][1]) >= 8:
                simp.append(p)
        simp.append(pts[-1])

        if eid in abd_edges:
            layer = 3
        elif eid in main_edges:
            layer = 2
        elif eid in cross_edges:
            layer = 1
        else:
            length = sum(
                math.hypot(simp[i + 1][0] - simp[i][0], simp[i + 1][1] - simp[i][1])
                for i in range(len(simp) - 1)
            )
            if length < 20:
                continue
            layer = 0
        roads[layer].append(simp)

    # Extract snapped Corredor ABD station markers
    stations = []
    seen_st: set[str] = set()
    raw_stops = topo.get("gtfs_stops_snapped", [])
    if isinstance(raw_stops, dict):
        stop_iter = raw_stops.values()
    else:
        stop_iter = raw_stops
    for st in stop_iter:
        if not isinstance(st, dict):
            continue
        name = str(st.get("stop_name") or st.get("name") or "")
        short = name.replace("Parada Metropolitana ", "").strip()
        if not short or short in seen_st:
            continue
        if "x" in st and "y" in st:
            u, v = proj(float(st["x"]), float(st["y"]))
            seen_st.add(short)
            stations.append({"name": short, "u": round(u, 1), "v": round(v, 1)})

    return (
        {
            "bounds": {"uMin": u_min, "uMax": u_max, "vMin": v_min, "vMax": v_max},
            "bg": roads[0],
            "cross": roads[1],
            "main": roads[2],
            "abd": roads[3],
        },
        stations,
    )


def classify_veh(vid: str) -> int:
    """0=corridor car, 1=Corredor ABD trolleybus, 2=mixed bus, 3=cross-street car."""
    raw = vid[3:] if vid.startswith("wu_") else vid
    if raw.startswith("trolley_"):
        return 1
    if raw.startswith("bus_"):
        return 2
    if raw.startswith("cross_"):
        return 3
    return 0


def signal_code(state: str, links: list[int]) -> int:
    """0=Red, 1=Yellow, 2=Green."""
    if not links:
        return 0
    chars = [state[i] for i in links if i < len(state)]
    if any(c in ("G", "g") for c in chars):
        return 2
    if any(c in ("y", "Y") for c in chars):
        return 1
    return 0


def run_and_capture(spec, topo: dict, gtfs: dict, proj, bounds: dict, tmp_dir: Path) -> dict:
    """Run exact v0.5 SUMO scenario (seed=42) and capture 2s keyframes + telemetry."""
    run_dir = tmp_dir / f"{spec.exp_id}_s{SEED}"
    run_dir.mkdir(parents=True, exist_ok=True)
    rou_path = run_dir / "demand.rou.xml"
    tls_path = run_dir / "tls.add.xml"

    generate_routes_file(
        topo=topo,
        gtfs=gtfs,
        out_rou=rou_path,
        seed=SEED,
        demand_scale=spec.demand_scale,
        stagger_fraction=spec.stagger_fraction,
    )
    tls_meta = build_tls_additional_file(
        topo=topo,
        out_path=tls_path,
        program_id=spec.exp_id.lower().replace("-", "_"),
        main_delta_s=spec.main_delta_s,
        green_wave_speed_kmh=spec.green_wave_speed_kmh,
        wave_direction=spec.wave_direction,
    )

    sumo_cmd = [
        "sumo",
        "--net-file", str(NET_FILE),
        "--route-files", str(rou_path),
        "--additional-files", str(tls_path),
        "--begin", "0",
        "--end", str(WIN_END_S + 2),
        "--seed", str(SEED),
        "--time-to-teleport", "300",
        "--collision.check-junctions", "true",
        "--no-step-log", "true",
        "--no-warnings", "true",
    ]

    active_tls = [t for t in topo["corridor_tls"] if t["is_active_signal"]]
    u_min, u_max = bounds["uMin"], bounds["uMax"]
    v_min, v_max = bounds["vMin"], bounds["vMax"]

    veh_id_map: dict[str, int] = {}
    next_vid = 1

    frames_bin = bytearray()
    frame_counts: list[int] = []
    tls_frames: list[list[int]] = []
    telemetry: list[list[int]] = []

    tsp_last_action: dict[str, float] = {}
    phase_enter_t: dict[str, tuple[int, float]] = {}
    anchor_p0_mod: dict[str, float] = {}
    pending_repay: dict[str, str] = {}
    cum_wait_veh_s = 0.0

    traci.start(sumo_cmd)
    try:
        lane_lengths: dict[str, float] = {}
        if spec.tsp_enabled:
            for meta in tls_meta.values():
                for d in meta.get("abd_detect_lanes", []) + meta.get("main_detect_lanes", []):
                    lane_lengths[d["lane"]] = traci.lane.getLength(d["lane"])

        for step in range(1, WIN_END_S + 1):
            traci.simulationStep()

            if spec.tsp_enabled:
                for tid, meta in tls_meta.items():
                    if not meta["is_active_signal"] or not meta["main_phase_indices"] or not meta["cross_phase_indices"]:
                        continue
                    cyc = meta["cycle_s"]
                    p0_dur = meta["phases"][0]["duration"]
                    cur_ph = traci.trafficlight.getPhase(tid)
                    prev_ph, entered_t = phase_enter_t.get(tid, (-1, 0.0))

                    if cur_ph != prev_ph:
                        phase_enter_t[tid] = (cur_ph, float(step))
                        entered_t = float(step)
                        if cur_ph == 0 and tid not in anchor_p0_mod and prev_ph != -1:
                            anchor_p0_mod[tid] = float(step) % cyc
                        if tid in anchor_p0_mod and tid in pending_repay:
                            kind = pending_repay[tid]
                            rem_now = traci.trafficlight.getNextSwitch(tid) - step
                            if kind == "early" and cur_ph == 0:
                                base_p0 = step - ((step - anchor_p0_mod[tid]) % cyc)
                                cand_end = base_p0 + p0_dur
                                while cand_end <= step + 5.0:
                                    cand_end += cyc
                                target_rem = max(p0_dur, min(p0_dur + TSP_MAX_EXTEND_S + 2.0, cand_end - step))
                                traci.trafficlight.setPhaseDuration(tid, target_rem)
                                del pending_repay[tid]
                            elif kind == "extend" and cur_ph in meta["cross_phase_indices"]:
                                ph_min = meta["phases"][cur_ph]["min_duration_s"]
                                tail_after = sum(meta["phases"][pi]["duration"] for pi in range(cur_ph + 1, len(meta["phases"])))
                                next_p0 = step + rem_now + tail_after
                                drift = ((next_p0 - anchor_p0_mod[tid] + cyc / 2.0) % cyc) - cyc / 2.0
                                if drift > 0.5:
                                    max_trim = max(0.0, rem_now - ph_min)
                                    trim = min(drift, max_trim)
                                    if trim >= 0.5:
                                        traci.trafficlight.setPhaseDuration(tid, rem_now - trim)
                                    if drift - trim <= 0.5 or cur_ph == meta["cross_phase_indices"][-1]:
                                        del pending_repay[tid]
                                else:
                                    del pending_repay[tid]

                    if tid not in anchor_p0_mod or tid in pending_repay:
                        continue
                    if step - tsp_last_action.get(tid, -999.0) < TSP_COOLDOWN_S:
                        continue

                    best_eta = None
                    best_waiting = False
                    seen_lanes: set[str] = set()
                    for entry in meta.get("abd_detect_lanes", []) + meta.get("main_detect_lanes", []):
                        lid = entry["lane"]
                        if lid in seen_lanes:
                            continue
                        seen_lanes.add(lid)
                        vids = traci.lane.getLastStepVehicleIDs(lid)
                        if not vids:
                            continue
                        llen = lane_lengths[lid]
                        for vid in vids:
                            if not (vid.startswith("trolley_") or vid.startswith("bus_") or vid.startswith("wu_trolley_")):
                                continue
                            if traci.vehicle.isStopped(vid):
                                continue
                            dist_to_stop = (llen - traci.vehicle.getLanePosition(vid)) + entry["extra_dist_m"]
                            if not (0.0 <= dist_to_stop <= TSP_DETECT_DIST_M):
                                continue
                            spd_v = traci.vehicle.getSpeed(vid)
                            if spd_v < 1.0 and dist_to_stop <= 110.0:
                                best_waiting = True
                                best_eta = 0.0
                                break
                            eta = dist_to_stop / max(spd_v, 6.5)
                            if best_eta is None or eta < best_eta:
                                best_eta = eta
                        if best_waiting:
                            break
                    if best_eta is None:
                        continue

                    rem_s = traci.trafficlight.getNextSwitch(tid) - step
                    cross_room = sum(
                        max(0.0, meta["phases"][ci]["duration"] - meta["phases"][ci]["min_duration_s"])
                        for ci in meta["cross_phase_indices"]
                    )
                    stage0_last_veh_ph = 1 if (len(meta["phases"]) > 1 and meta["phases"][1]["kind"] == "ped_clear") else 0
                    last_cross_green_ph = meta["cross_phase_indices"][-1]

                    action_kind = None
                    action_sec = 0.0
                    if (
                        cur_ph == stage0_last_veh_ph
                        and 0.0 < rem_s <= 10.0
                        and cross_room >= 2.5
                        and not best_waiting
                        and (rem_s - 1.0) < best_eta <= (rem_s + min(TSP_MAX_EXTEND_S, cross_room))
                    ):
                        action_kind = "extend"
                        action_sec = min(TSP_MAX_EXTEND_S, cross_room, max(2.5, math.ceil(best_eta - rem_s + 2.0)))
                    elif cur_ph == last_cross_green_ph:
                        ph_min = meta["phases"][cur_ph]["min_duration_s"]
                        elapsed = step - entered_t
                        trim_room = max(0.0, (elapsed + rem_s) - ph_min)
                        if elapsed >= ph_min and rem_s >= 3.0 and trim_room >= 2.5 and (best_waiting or best_eta <= rem_s + 4.0):
                            action_kind = "early"
                            action_sec = min(TSP_MAX_EXTEND_S, trim_room, rem_s - 1.0)

                    if not action_kind or action_sec < 2.0:
                        continue
                    out_lanes = meta.get("downstream_guard_lanes") or meta["main_outgoing_lanes"]
                    if max((traci.lane.getLastStepOccupancy(olid) for olid in out_lanes), default=0.0) >= TSP_DOWNSTREAM_OCC_LIMIT:
                        tsp_last_action[tid] = float(step)
                        continue
                    if action_kind == "extend":
                        traci.trafficlight.setPhaseDuration(tid, rem_s + action_sec)
                        pending_repay[tid] = "extend"
                        tsp_last_action[tid] = float(step)
                    else:
                        traci.trafficlight.setPhaseDuration(tid, rem_s - action_sec)
                        pending_repay[tid] = "early"
                        tsp_last_action[tid] = float(step)

            if step < WIN_START_S:
                continue

            vids_now = traci.vehicle.getIDList()
            stopped_now = 0
            for vid in vids_now:
                if traci.vehicle.getSpeed(vid) < 1.0 and not traci.vehicle.isStopped(vid):
                    stopped_now += 1
            cum_wait_veh_s += stopped_now

            if (step - WIN_START_S) % SAMPLE_DT != 0:
                continue

            sig_row = []
            for t in active_tls:
                st_str = traci.trafficlight.getRedYellowGreenState(t["tls_id"])
                m_c = signal_code(st_str, t["main_veh_links"])
                c_c = signal_code(st_str, t["cross_veh_links"])
                sig_row.append((m_c << 2) | c_c)
            tls_frames.append(sig_row)

            car_spds = []
            abd_spds = []
            cross_stop = 0
            all_stop = 0
            kept = 0

            for vid in vids_now:
                x, y = traci.vehicle.getPosition(vid)
                u, v = proj(x, y)
                if not (u_min <= u <= u_max and v_min <= v <= v_max):
                    continue
                spd_ms = traci.vehicle.getSpeed(vid)
                spd_kmh = min(63, int(round(spd_ms * 3.6)))
                vtype = classify_veh(vid)
                is_boarding = traci.vehicle.isStopped(vid)
                if spd_ms < 1.0 and not is_boarding:
                    all_stop += 1
                    if vtype == 3:
                        cross_stop += 1
                if vtype in (0, 3):
                    car_spds.append(spd_ms * 3.6)
                elif vtype == 1 and not is_boarding:
                    abd_spds.append(spd_ms * 3.6)

                if vid not in veh_id_map:
                    veh_id_map[vid] = next_vid
                    next_vid += 1
                ivid = veh_id_map[vid]

                u_q = max(0, min(65535, int(round((u - u_min) / (u_max - u_min) * 65535))))
                v_q = max(0, min(65535, int(round((v - v_min) / (v_max - v_min) * 65535))))
                meta_b = ((vtype & 0x03) << 6) | (spd_kmh & 0x3F)
                frames_bin.extend(struct.pack("<HHHB", ivid & 0xFFFF, u_q, v_q, meta_b))
                kept += 1

            frame_counts.append(kept)
            avg_car = int(round((sum(car_spds) / len(car_spds)) * 10)) if car_spds else 0
            avg_abd = int(round((sum(abd_spds) / len(abd_spds)) * 10)) if abd_spds else 0
            telemetry.append([all_stop, kept, avg_car, avg_abd, cross_stop, int(round((cum_wait_veh_s / 60.0) * 10))])
    finally:
        traci.close()

    # Column-transpose 7-byte records for compact gzip ratio
    n_rec = len(frames_bin) // 7
    col_buf = bytearray(len(frames_bin))
    for col in range(7):
        col_buf[col * n_rec : (col + 1) * n_rec] = frames_bin[col::7]

    print(
        f"Captured {spec.exp_id}: frames={len(frame_counts)}, avg_veh={sum(frame_counts)/len(frame_counts):.1f}, "
        f"final_wait_veh_min={cum_wait_veh_s/60.0:.1f}"
    )
    return {
        "exp_id": spec.exp_id,
        "label": spec.short_label,
        "counts": frame_counts,
        "tls": tls_frames,
        "tel": telemetry,
        "nRec": n_rec,
        "colB64": base64.b64encode(bytes(col_buf)).decode("ascii"),
    }


def main() -> int:
    topo = json.loads(TOPO_FILE.read_text(encoding="utf-8"))
    gtfs = json.loads(GTFS_FILE.read_text(encoding="utf-8"))
    proj, rot_deg = make_projector(topo)
    roads, stations = extract_roads_and_stations(topo, proj)

    short_names = {
        1: "S1 Ramiro Colleoni",
        2: "S2",
        3: "S3 R. Airo",
        4: "S4",
        5: "S5 Av. Gilda",
        6: "S6 R. Mairinque",
        7: "S7 R. Ibira",
        8: "S8 Caminho do Pilar",
        9: "S9 Av. Lauro Gomes",
    }
    active_tls = []
    for idx, t in enumerate(topo["corridor_tls"], 1):
        if not t["is_active_signal"]:
            continue
        u, v = proj(float(t["x"]), float(t["y"]))
        active_tls.append({
            "idx": idx,
            "name": short_names.get(idx, f"S{idx}"),
            "u": round(u, 1),
            "v": round(v, 1),
        })

    spec_by_id = {e.exp_id: e for e in EXPERIMENTS}
    with tempfile.TemporaryDirectory(prefix="via_appia_replay_") as td:
        tmp_dir = Path(td)
        scenarios = {
            eid: run_and_capture(spec_by_id[eid], topo, gtfs, proj, roads["bounds"], tmp_dir)
            for eid in SCENARIO_IDS
        }

    payload = {
        "version": "0.5-replay",
        "seed": SEED,
        "rotDeg": round(rot_deg, 1),
        "winStartS": WIN_START_S,
        "winEndS": WIN_END_S,
        "sampleDt": SAMPLE_DT,
        "roads": roads,
        "stations": stations,
        "signals": active_tls,
        "scenarios": scenarios,
    }
    raw_json = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(raw_json, compresslevel=9)
    gz_b64 = base64.b64encode(gz_bytes).decode("ascii")

    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    OUT_JS.write_text(
        "// Auto-generated from real Eclipse SUMO v0.5 runs (seed=42) by scripts/export_replay_data.py\n"
        f'window.CORRIDOR_REPLAY_GZ_B64 = "{gz_b64}";\n',
        encoding="utf-8",
    )
    print(
        f"Exported {OUT_JS.relative_to(ROOT)} | raw_json={len(raw_json)/1024:.1f} KB "
        f"-> gzip={len(gz_bytes)/1024:.1f} KB -> js={OUT_JS.stat().st_size/1024:.1f} KB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
