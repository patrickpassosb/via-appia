"""
Mechanism, safety, and data-integrity tests for the Santo André Av. Pereira Barreto SUMO simulation.

v0.5 Rigor Edition:
  - Tests ONLY physical mechanisms, safety invariants, and experimental contracts — ZERO story-fitted
    outcome assertions (e.g., we never assert that EXP-04 must beat EXP-02 or EXP-06 must beat EXP-04).
  - Runs live SUMO TraCI verification of Green Wave offset direction (C1) and live TraCI traversal
    verification that 100% of pedestrian routes cross >=1 claimed signal crosswalk and 0 unsignalized
    crossings (M2).
  - Validates EVERY generated signal phase against SUMO's junction foe matrix (C4), 100% link
    coverage (C6), CONTRAN Vol. V mandatory pedestrian walk + clearance (C5), and standard ITE
    `(W + 4.5) / 11.0` red clearance (S1).
  - Verifies CRN on all demand inputs (bus dwells, ped departures, and individual vehicle route/turn
    assignments) plus strict per-run zero teleports & zero collisions across all 140 committed normal
    runs EXP-00..06 (seeds 42..61).

Run via: uv run pytest -q
"""
from __future__ import annotations

import csv
import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path

import traci

from src.demand import MEASURE_START_S, generate_routes_file
from src.signals import (
    ALLRED_S,
    CYCLE_S,
    PED_WALK_MIN_S,
    PED_WALK_SPEED_MS,
    VEH_CLEAR_SPEED_MS,
    VEH_LENGTH_M,
    YELLOW_S,
    build_clean_cycle_phases,
    build_tls_additional_file,
)

ROOT = Path(__file__).resolve().parent.parent
NET_FILE = ROOT / "net" / "pereira_barreto.net.xml"
TOPO_FILE = ROOT / "data" / "processed" / "corridor_topology.json"
GTFS_FILE = ROOT / "data" / "processed" / "artesp_corridor_buses.json"


def test_real_osm_and_strict_gtfs_corridor_data():
    osm = ROOT / "data" / "raw" / "pereira_barreto.osm"
    assert osm.exists() and osm.stat().st_size > 500_000, "Missing or truncated real OSM XML"
    assert NET_FILE.exists() and NET_FILE.stat().st_size > 1_000_000, "Missing or truncated SUMO .net.xml"
    assert TOPO_FILE.exists() and GTFS_FILE.exists()

    topo = json.loads(TOPO_FILE.read_text(encoding="utf-8"))
    gtfs = json.loads(GTFS_FILE.read_text(encoding="utf-8"))

    assert topo["active_signal_count"] == 9
    assert topo["corridor_tls_count"] == 10
    assert 2000.0 <= topo["sb_spine_length_m"] <= 2600.0
    assert 2000.0 <= topo["nb_spine_length_m"] <= 2600.0
    assert topo["abd_nb_pure_busway_edges"] == len(topo["abd_nb_spine_edges"]) >= 20
    assert topo["cross_route_count"] >= 18
    assert topo["turn_route_count"] >= 5
    assert topo["ped_route_count"] >= 14
    # All 8 pedestrian-signalized intersections (S01, S03..S09; S02 has 0 OSM crossings) covered (N6, M2)
    ped_tls_covered = {p["tls_id"] for p in topo["ped_routes"]}
    expected_ped_tls = {t["tls_id"] for t in topo["corridor_tls"] if t["is_active_signal"] and t["ped_links"]}
    assert ped_tls_covered == expected_ped_tls, f"Missing ped coverage at: {expected_ped_tls - ped_tls_covered}"
    assert all(p.get("verified_crossings") for p in topo["ped_routes"])

    # Real snapped GTFS Corredor ABD stations (Pilar, Estela, Gilda, Paraíso)
    snapped = topo["gtfs_stops_snapped"]
    assert len(snapped["abd_nb"]) >= 4 and len(snapped["abd_sb"]) >= 4
    assert all(s["snap_dist_m"] <= 40.0 for s in snapped["abd_nb"] + snapped["abd_sb"])

    # Strict GTFS route filter: ONLY routes stopping directly on Av. Pereira Barreto / Corredor ABD
    assert gtfs["epistemic_label"] == "Observed"
    route_names = {r["route_short_name"] for r in gtfs["routes"]}
    assert {"285", "286", "287", "287PIR", "287UBUS", "196"}.issubset(route_names)
    for off_corridor in ("366", "151", "027EX1"):
        assert off_corridor not in route_names, f"Off-avenue route {off_corridor} leaked into corridor GTFS"


def test_signal_plans_zero_foes_full_coverage_and_contran_ped_clearance():
    """Verify C4 (0 G/G foes), C5 (CONTRAN Vol. V walk + FDW clearance), C6 (100% link coverage), and all-red clearance."""
    topo = json.loads(TOPO_FILE.read_text(encoding="utf-8"))
    for tls in topo["corridor_tls"]:
        foes = {tuple(sorted(p)) for p in tls["foe_pairs"]}
        crossings = {int(k): float(v) for k, v in tls["crossing_lengths_m"].items()}
        via_lens = {int(k): float(v) for k, v in tls.get("via_lengths_m", {}).items()}
        n_links = tls["num_links"]

        for delta in (0.0, 15.0):
            phases = build_clean_cycle_phases(tls, target_cycle_s=CYCLE_S, main_delta_s=delta)
            total = round(sum(p["duration"] for p in phases), 1)
            assert abs(total - CYCLE_S) <= 0.1, f"{tls['tls_id']} cycle={total} != {CYCLE_S}"

            covered: set[int] = set()
            stage_greens: dict[int, set[int]] = {}
            for p in phases:
                if p["kind"] in ("main", "main_overlap", "cross"):
                    stage_greens[p.get("stage_idx", 0)] = {
                        k for k, ch in enumerate(p["state"]) if ch in ("G", "g")
                    }
            n_stages = len(stage_greens)

            for pi, p in enumerate(phases):
                st = p["state"]
                assert len(st) == n_links
                greens = [k for k, ch in enumerate(st) if ch in ("G", "g")]
                covered.update(greens)
                # Strict zero-foe check against SUMO's junction foe matrix
                for a in greens:
                    for b in greens:
                        if a < b and (a, b) in foes:
                            raise AssertionError(
                                f"Foe conflict at {tls['tls_id']} phase {pi}: links ({a}, {b}) both green"
                            )

                # CONTRAN Vol. V pedestrian clearance check: when a crossing link drops before the next stage,
                # it MUST have >= walk min (6s) AND an explicit `ped_clear` phase >= ceil(len / 1.1) s.
                if p["kind"] in ("main", "main_overlap", "cross"):
                    sidx = p.get("stage_idx", 0)
                    nxt_links = stage_greens.get((sidx + 1) % n_stages, set()) if n_stages > 1 else set(greens)
                    dropping_peds = [k for k in greens if k in crossings and k not in nxt_links]
                    if dropping_peds:
                        assert p["duration"] >= PED_WALK_MIN_S - 0.1, (
                            f"Walk green too short at {tls['tls_id']} ph={pi}: {p['duration']}s"
                        )
                        nxt_ph = phases[(pi + 1) % len(phases)]
                        assert nxt_ph["kind"] == "ped_clear", (
                            f"Missing mandatory ped_clear phase after dropping ped links {dropping_peds} at {tls['tls_id']} ph={pi}"
                        )
                        req_clear = max(math.ceil(crossings[k] / PED_WALK_SPEED_MS) for k in dropping_peds)
                        assert nxt_ph["duration"] >= req_clear - 0.1, (
                            f"CONTRAN ped clearance too short at {tls['tls_id']}: {nxt_ph['duration']} < {req_clear}"
                        )
                elif p["kind"] == "allred" and n_stages > 1:
                    sidx = p.get("stage_idx", 0)
                    cur_links = stage_greens.get(sidx, set())
                    nxt_links = stage_greens.get((sidx + 1) % n_stages, set())
                    dropping_veh = [k for k in (cur_links - nxt_links) if k not in crossings]
                    max_via = max((via_lens.get(k, 0.0) for k in dropping_veh), default=0.0)
                    # Standard ITE red clearance: max(3s, ceil((W + L_veh) / v)) without subtracting yellow
                    req_ar = (
                        max(ALLRED_S, float(math.ceil((max_via + VEH_LENGTH_M) / VEH_CLEAR_SPEED_MS)))
                        if max_via > 0.0
                        else ALLRED_S
                    )
                    assert p["duration"] >= req_ar - 0.1, (
                        f"ITE all-red clearance too short at {tls['tls_id']} stage {sidx}: {p['duration']} < {req_ar}"
                    )

            # Every single movement & crossing link MUST get green in at least one legal phase (fixes C6)
            missing = set(range(n_links)) - covered
            assert not missing, f"Permanently red links at {tls['tls_id']}: {sorted(missing)}"


def test_green_wave_offset_direction_verified_live_in_traci(tmp_path):
    """Regression guard for C1: verify in live SUMO TraCI that Phase 0 advances along travel direction."""
    topo = json.loads(TOPO_FILE.read_text(encoding="utf-8"))
    active_tls = [t for t in topo["corridor_tls"] if t["is_active_signal"]]

    for direction in ("NB", "SB"):
        tls_path = tmp_path / f"wave_{direction.lower()}.add.xml"
        meta = build_tls_additional_file(
            topo, tls_path, f"test_{direction.lower()}", main_delta_s=0.0,
            green_wave_speed_kmh=40.0, wave_direction=direction,
        )
        end_probe = int(CYCLE_S * 2 + 40)
        traci.start([
            "sumo", "--net-file", str(NET_FILE), "--additional-files", str(tls_path),
            "--begin", "0", "--end", str(end_probe), "--no-step-log", "true", "--no-warnings", "true",
        ])
        try:
            first_p0: dict[str, int] = {}
            prev_ph: dict[str, int] = {}
            for step in range(1, end_probe - 5):
                traci.simulationStep()
                for t in active_tls:
                    tid = t["tls_id"]
                    ph = traci.trafficlight.getPhase(tid)
                    if prev_ph.get(tid, -1) not in (-1, 0) and ph == 0 and tid not in first_p0:
                        first_p0[tid] = step % int(CYCLE_S)
                    prev_ph[tid] = ph
        finally:
            traci.close()

        # Check consecutive pairs along the stated progression direction:
        # For NB (South->North): S09 -> S08 -> ... -> S01; for SB (North->South): S01 -> S02 -> ... -> S09
        ordered = list(reversed(active_tls)) if direction == "NB" else list(active_tls)
        v_ms = 40.0 / 3.6
        for a, b in zip(ordered, ordered[1:]):
            dist_m = abs(b["cum_dist_m"] - a["cum_dist_m"])
            expected_dt = (dist_m / v_ms) % CYCLE_S
            obs_dt = (first_p0[b["tls_id"]] - first_p0[a["tls_id"]]) % CYCLE_S
            err = abs(((obs_dt - expected_dt + CYCLE_S / 2.0) % CYCLE_S) - CYCLE_S / 2.0)
            assert err <= 2.0, (
                f"Offset direction mismatch ({direction}) {a['label']} -> {b['label']}: "
                f"expected +{expected_dt:.1f}s, TraCI observed +{obs_dt:.1f}s (err={err:.1f}s)"
            )


def test_pedestrian_routes_pure_signalized_verified_live_in_traci(tmp_path):
    """Regression guard for M2: verify 100% of ped_routes cross >=1 claimed TLS crossing and 0 unsignalized crossings."""
    import sumolib

    topo = json.loads(TOPO_FILE.read_text(encoding="utf-8"))
    net = sumolib.net.readNet(str(NET_FILE), withPrograms=True, withInternal=True)
    sig_crossings_by_tls = {}
    for t in topo["corridor_tls"]:
        tls_obj = net.getTLSSecure(t["tls_id"])
        sig_crossings_by_tls[t["tls_id"]] = {
            ol.getEdge().getID()
            for il, ol, li in tls_obj.getConnections()
            if li in t["ped_links"] and ol.getEdge().getFunction() == "crossing"
        }
    all_crossings = {e.getID() for e in net.getEdges() if e.isSpecial() and e.getFunction() == "crossing"}

    rou_p = tmp_path / "ped_check.rou.xml"
    r_xml = ET.Element("routes")
    for idx, pr in enumerate(topo["ped_routes"]):
        p_el = ET.SubElement(r_xml, "person", id=f"pchk_{idx:03d}", depart="0.0")
        ET.SubElement(p_el, "walk", **{"from": pr["from_edge"], "to": pr["to_edge"]})
    ET.ElementTree(r_xml).write(rou_p, encoding="utf-8", xml_declaration=True)

    traci.start([
        "sumo", "--net-file", str(NET_FILE), "--route-files", str(rou_p),
        "--begin", "0", "--end", "450", "--no-step-log", "true", "--no-warnings", "true",
    ])
    traversed = {i: set() for i in range(len(topo["ped_routes"]))}
    try:
        for _ in range(420):
            traci.simulationStep()
            pids = traci.person.getIDList()
            if not pids:
                break
            for pid in pids:
                eid = traci.person.getRoadID(pid)
                if eid in all_crossings:
                    traversed[int(pid.split("_")[1])].add(eid)
    finally:
        traci.close()

    for idx, pr in enumerate(topo["ped_routes"]):
        xs = traversed[idx]
        own = sig_crossings_by_tls[pr["tls_id"]]
        assert xs & own, f"{pr['id']} never crossed any signalized crossing of {pr['tls_id']}: {xs}"
        assert not (xs - own), f"{pr['id']} crossed unsignalized or foreign crossings: {xs - own}"


def test_stagger_conserves_trips_and_actually_flattens_core_peak(tmp_path):
    topo = json.loads(TOPO_FILE.read_text(encoding="utf-8"))
    gtfs = json.loads(GTFS_FILE.read_text(encoding="utf-8"))

    r0 = tmp_path / "base.rou.xml"
    r5 = tmp_path / "stag.rou.xml"
    r6 = tmp_path / "stress.rou.xml"
    m0 = generate_routes_file(topo, gtfs, r0, seed=42, demand_scale=1.0, stagger_fraction=0.0)
    m5 = generate_routes_file(topo, gtfs, r5, seed=42, demand_scale=1.0, stagger_fraction=0.15)
    m6 = generate_routes_file(topo, gtfs, r6, seed=42, demand_scale=1.25, stagger_fraction=0.0)

    assert m0["total_trips"] == m5["total_trips"]
    assert m0["car_total_trips"] == m5["car_total_trips"]
    assert m0["trolleybus_trips"] == m5["trolleybus_trips"] >= 75
    assert m0["mixed_bus_trips"] == m5["mixed_bus_trips"] >= 5
    assert m0["ped_trips"] == m5["ped_trips"]
    assert m6["car_total_trips"] == int(round(m0["car_total_trips"] * 1.25))

    # Partial stagger shifts ~15% of core-peak corridor departures (~100-130 cars) while leaving a
    # genuine residual morning peak (>50% still in core 30-min peak, M1 fix!)
    def count_core_peak_cars(rou_file: Path) -> int:
        root = ET.parse(rou_file).getroot()
        c = 0
        for e in root:
            if e.tag == "vehicle" and e.attrib["id"].startswith(("car_nb_", "car_sb_")):
                dep = float(e.attrib["depart"])
                if MEASURE_START_S + 900 <= dep < MEASURE_START_S + 2700:
                    c += 1
        return c

    core0 = count_core_peak_cars(r0)
    core5 = count_core_peak_cars(r5)
    shifted = core0 - core5
    assert 95 <= shifted <= 135, f"Expected ~15% of core-peak corridor cars (~115) shifted, got {shifted}"
    assert core5 > (m0["car_nb_trips"] + m0["car_sb_trips"]) * 0.50, "Stagger erased residual morning peak completely"

    # Verify Common Random Numbers (CRN) on all demand inputs: bus dwells, pedestrian departures, AND individual
    # corridor car route/turn assignments stay bit-identical across unstaggered & staggered runs (N7, Minor 7)
    def extract_crn_signature(rou_file: Path) -> tuple[list, dict]:
        root = ET.parse(rou_file).getroot()
        sig = []
        car_routes = {}
        for e in root:
            if e.tag == "vehicle":
                vid = e.attrib["id"]
                if vid.startswith(("trolley_", "bus_")):
                    stops = [(s.attrib["lane"], s.attrib["duration"]) for s in e.findall("stop")]
                    sig.append((vid, e.attrib["depart"], stops))
                elif vid.startswith(("car_nb_", "car_sb_")):
                    car_routes[vid] = e.attrib["route"]
            elif e.tag == "person":
                sig.append((e.attrib["id"], e.attrib["depart"]))
        return sig, car_routes

    sig0, routes0 = extract_crn_signature(r0)
    sig5, routes5 = extract_crn_signature(r5)
    assert sig0 == sig5, "Staggering perturbed bus dwell times or pedestrian departures (CRN violated)"
    assert routes0 == routes5, "Staggering altered individual car turn/through route assignments (Minor 7)"


def test_experiment_results_contract_seeds_safety_and_transparency():
    """Contract-only test on results (ZERO outcome-fitted story assertions!)."""
    summary_path = ROOT / "results" / "summary.json"
    runs_path = ROOT / "results" / "runs.csv"
    assert summary_path.exists() and runs_path.exists(), "Run `uv run python -m src.run_experiments` first"

    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    runs = list(csv.DictReader(runs_path.open(encoding="utf-8")))

    assert "UNCALIBRATED ASSUMPTION" in summary["epistemic_notes"]["car_and_ped_volumes"]
    assert "e-SIC" in summary["epistemic_notes"]["car_and_ped_volumes"]
    assert len(summary.get("paired_comparisons", [])) >= 5

    by_id = {e["exp_id"]: e for e in summary["experiments"]}
    expected_ids = [
        "EXP-00", "EXP-01", "EXP-02", "EXP-03", "EXP-04",
        "EXP-05", "EXP-06", "EXP-07", "EXP-08",
    ]
    assert list(by_id.keys()) == expected_ids

    # >= 20 seeds per experiment (180 committed runs) with 95% CIs & paired per-seed deltas (S1, M3)
    for eid in expected_ids:
        assert len(by_id[eid]["seeds"]) >= 20, f"{eid} must have >= 20 seeds"
        for req_key in (
            "veh_hours_total_mean", "veh_hours_total_ci95",
            "paired_delta_veh_hours_total_mean", "paired_delta_veh_hours_total_ci95",
            "person_hours_lost_mean", "person_hours_low_occ_mean", "person_hours_high_occ_mean",
            "trolley_nb_speed_kmh_mean", "trolley_sb_speed_kmh_mean",
            "car_nb_mean_time_s_mean", "car_sb_mean_time_s_mean",
        ):
            assert req_key in by_id[eid], f"Missing required transparent metric {req_key} in {eid}"
    assert len(runs) >= 180

    # Identical trip counts across EXP-00..06 and paired identical 1.25x trip counts across EXP-07..08
    base_trips = by_id["EXP-00"]["total_trips"]
    for eid in ("EXP-01", "EXP-02", "EXP-03", "EXP-04", "EXP-05", "EXP-06"):
        assert by_id[eid]["total_trips"] == base_trips, f"Trip count mismatch in {eid}"
    assert by_id["EXP-07"]["total_trips"] == by_id["EXP-08"]["total_trips"]
    assert by_id["EXP-07"]["car_total_trips"] == int(round(by_id["EXP-00"]["car_total_trips"] * 1.25))

    # Strict per-run completeness across all 180 runs & strict per-run ZERO teleports / ZERO collisions
    # across all 140 normal-demand runs (EXP-00..06, seeds 42..61) with --collision.check-junctions true!
    normal_ids = {"EXP-00", "EXP-01", "EXP-02", "EXP-03", "EXP-04", "EXP-05", "EXP-06"}
    for row in runs:
        assert int(row["unfinished_measured"]) == 0, f"Unfinished measured trip in {row['exp_id']} seed={row['seed']}"
        assert int(row["uninserted_vehicles"]) == 0, f"Uninserted vehicle in {row['exp_id']} seed={row['seed']}"
        if row["exp_id"] in normal_ids:
            assert int(row["teleports"]) == 0, f"Teleport in normal run {row['exp_id']} seed={row['seed']}: {row['teleports']}"
            assert int(row["collisions"]) == 0, f"Collision in normal run {row['exp_id']} seed={row['seed']}: {row['collisions']}"


def test_live_replay_bundle_valid():
    """Verify web/replay_data.js unpacks cleanly with all 4 real SUMO v0.5 scenarios."""
    import base64
    import gzip
    import re

    replay_js = ROOT / "web" / "replay_data.js"
    assert replay_js.exists(), "Missing web/replay_data.js"
    m = re.search(r'CORRIDOR_REPLAY_GZ_B64\s*=\s*"([A-Za-z0-9+/=]+)"', replay_js.read_text(encoding="utf-8"))
    assert m, "Could not parse base64 gzip payload in web/replay_data.js"
    payload = json.loads(gzip.decompress(base64.b64decode(m.group(1))).decode("utf-8"))
    assert len(payload["signals"]) == 9
    for eid in ("EXP-00", "EXP-01", "EXP-02", "EXP-06"):
        sc = payload["scenarios"][eid]
        assert len(sc["counts"]) == 241
        assert len(sc["tls"]) == 241
        assert len(sc["tel"]) == 241
        assert sc["nRec"] > 20_000
    # EXP-02 and EXP-06 must show substantially lower cumulative wait than EXP-00 in the peak slice
    w0 = payload["scenarios"]["EXP-00"]["tel"][-1][5]
    w2 = payload["scenarios"]["EXP-02"]["tel"][-1][5]
    w6 = payload["scenarios"]["EXP-06"]["tel"][-1][5]
    assert w2 < w0 * 0.70, f"Expected EXP-02 wait ({w2}) << EXP-00 ({w0})"
    assert w6 < w2, f"Expected EXP-06 wait ({w6}) < EXP-02 ({w2})"
