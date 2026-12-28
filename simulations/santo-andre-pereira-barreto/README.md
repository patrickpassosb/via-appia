# Traffic signal simulation for Pereira Barreto Avenue in Santo André (`v0.5`)

[![Santo André Traffic Lab interactive viewer](docs/figures/web-desktop.png)](https://patrickpassosb.github.io/santo-andre-traffic/web/?lang=en)

Can we cut rush-hour traffic on Av. Pereira Barreto without building a single new lane — and without pushing jams onto neighboring streets or slowing down Corredor ABD trolleybuses?

This repository is an open Eclipse SUMO simulation of the real **2.4 km corridor** from Av. Ramiro Colleoni / Rua Caminho do Pilar to Av. Lauro Gomes in **Santo André, SP, Brazil**, built for [Tokens4Humanity Discussion #2](https://github.com/orgs/Tokens4Humanity/discussions/2) and hardened through three independent read-only adversarial reviews.

- [Open interactive viewer (English)](https://patrickpassosb.github.io/santo-andre-traffic/web/?lang=en) · [Full-screen Live SUMO Replay](https://patrickpassosb.github.io/santo-andre-traffic/web/replay.html?lang=en)
- [Open interactive viewer (Portuguese)](https://patrickpassosb.github.io/santo-andre-traffic/web/?lang=pt) · [Full-screen Live Replay (Portuguese)](https://patrickpassosb.github.io/santo-andre-traffic/web/replay.html?lang=pt)

---

## Important scope note (methodology demo, not field timings yet)

Every percentage below compares against a **hypothetical unsynced baseline** (`150s` cycle, `0s` offset) using **assumed car and pedestrian volumes**. Official public-records request **LAI / e-SIC `#12001820269`** (filed `2026-12-26`, response due `2027-01-26`) requests Santo André's 51 PlanMob count stations, enforcement sensor data, and live signal plans so this model can be calibrated to field reality.

- **Real observed inputs:** OpenStreetMap road geometry (`2,625` edges, `9` active signals `S01..S09` + uncontrolled end node `S10`, `25` continuous northbound Corredor ABD busway edges) and strictly filtered **ARTESP GTFS** weekday `07:00–08:00` bus schedules (`6` routes stopping directly on the corridor: trunk `285, 286, 287, 287PIR, 287UBUS` + mixed `196`, `93` departures/hour, real stations Pilar, Estela, Gilda, and Paraíso).
- **Known mapping & baseline caveats:** OpenStreetMap maps the central Corredor ABD median one-way northbound north of `S08`, so southbound trunk buses run in mixed car lanes here (the real corridor has a segregated southbound lane). Also, `S05`'s 6-stage `150s` cycle spends ~63s on yellow and ITE red clearance, placing the unsynced reference close to capacity and amplifying percentage drops.
- **Unverified assumptions (awaiting DET):** Car volumes (`1,940/h`, including `760/h` cross-street cars and `16.7%` side-street turns), pedestrian volumes (`240/h` across all `8` pedestrian-signalized junctions, `0` unsignalized crossings), live timings, and occupancy weights (tested across 3 sensitivity tiers: `40/25`, `70/40`, and `110/60` passengers NB/SB, always alongside unweighted vehicle-hours).

---

## What the simulation shows (`v0.5` · 20 seeds · 180 runs)

Every experiment `EXP-00..06` keeps the exact same road network and the exact same **2,273 rush-hour trips** (`1,940` cars, `93` buses, `240` pedestrians). `EXP-08` is measured against its matched `1.25×` demand control (`EXP-07`).

1. **Syncing the 9 existing lights is a pure win (`EXP-02`).** A 40 km/h northbound green wave with fair green splits cuts total vehicle-hours lost by **24.6%** (`131.5 → 99.2 h`) and person-hours by **26.7%**, speeds up segregated Corredor ABD trolleybuses by **+7.4%** (`19.5 → 20.9 km/h`), trims side-street max queues (**−6.6%**), and leaves pedestrian wait unchanged (`64.6s → 65.3s`, statistically flat).
2. **Stealing green from cross-streets moves the jam (`EXP-01`).** Giving the main avenue `+15s` at the expense of side streets looks faster for cars (`−27.7%` vehicle-hours), but worsens side-street queues (**+7.0%**) and pedestrian waits (**+7.5%**, `+4.9s`) while still trailing `EXP-02` on person-hours (`424` vs `413 h` mid-occupancy).
3. **Syncing lights beats partial staggering alone — and combining both cuts delay in half (`EXP-02` vs `EXP-05` vs `EXP-06`).** Shifting ~1 in 10 corridor cars by ±15 minutes (`15%` of the 30-minute core peak, mean `115.5` cars; real-world adoption not modeled) alone cuts vehicle-hours **−21.8%** and person-hours **−11.3%**, trailing coordination alone. Combining Green Wave + Bus Priority + partial staggering (`EXP-06`) reaches **−51.6% vehicle-hours** and **−39.5% person-hours**, keeping northbound Corredor ABD at `20.9 km/h` (`+7.4%`) and side-street queues down `−5.7%` (at a `+3.4s` pedestrian cost).
4. **Honest negative result — active bus priority did not speed up segregated northbound trolleybuses (`EXP-04` vs `EXP-02`).** Across 20 paired seeds, CONTRAN-safe queue-guarded bus priority gave **no speed gain** to segregated northbound Corredor ABD buses (`−0.09 ± 0.13 km/h`, null). Its `−7.5%` vehicle-hour reduction came from extending main-street green for cars and mixed-lane southbound buses, adding `+2.5s` to pedestrian wait.
5. **Hard volume ceiling (`EXP-07` vs `EXP-08`).** Adding `+25%` car demand overwhelms every controller: Wave + TSP still cuts delay **−19.6%** vs. its unsynced `1.25×` control, yet total delay remains **+61% worse** than `EXP-00`.

### Summary table (`20` committed seeds `42..61`, paired 95% CIs)

| Experiment | Trips | Vehicle-Hours Lost (`mean ± 95% CI`) | Person-Hours Lost (`Low / Mid / High`) | ABD Speed (`NB Pure / SB Mixed*`) | Car Trip (`NB / SB`) | Cross Max Queue | Ped Wait (`8` sigs) | `Tele / Coll` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **EXP-00** Unsynced Reference (`150s`, `offset=0s`) | 2,273 | `131.5 ± 4.2` | `418 / 564 / 758` | `19.5 / 13.8 km/h` | `596s / 393s` | `37.0` | `64.6s` | `0.00 / 0.00` |
| **EXP-01** Steal Green (`+15s` main / `−15s` cross) | 2,273 | `95.1 ± 3.4` (`-27.7%`) | `311 / 424 / 575` (`-24.7%`) | `20.8 / 16.0 km/h` | `441s / 345s` | **`39.6` (`+7.0%`)** | **`69.5s` (`+7.5%`)** | `0.00 / 0.00` |
| **EXP-02** NB Green Wave (`40 km/h`, fair splits) | 2,273 | `99.2 ± 3.6` (`-24.6%`) | **`307 / 413 / 554` (`-26.7%`)** | **`20.9 / 17.0 km/h`** | `484s / 327s` | **`34.5` (`-6.6%`)** | `65.3s` (`+1.1%`) | `0.00 / 0.00` |
| **EXP-03** Bidirectional Wave (`38 km/h`) | 2,273 | `121.1 ± 2.8` (`-7.9%`) | `351 / 469 / 626` (`-16.7%`) | `18.4 / 19.9 km/h` | `647s / 282s` | `36.2` (`-2.0%`) | `65.2s` (`+0.9%`) | `0.00 / 0.00` |
| **EXP-04** NB Wave + Queue-Guarded Bus TSP | 2,273 | `91.7 ± 4.1` (`-30.2%`) | `289 / 391 / 527` (`-30.7%`) | `20.8 / 17.7 km/h` | `458s / 310s` | `35.0` (`-5.5%`) | `67.8s` (`+4.9%`) | `0.00 / 0.00` |
| **EXP-05** Partial Stagger Alone (`~9.8%` corridor) | 2,273 | `102.8 ± 1.5` (`-21.8%`) | `361 / 500 / 686` (`-11.3%`) | `19.5 / 14.4 km/h` | `457s / 371s` | `37.1` (`+0.3%`) | `64.2s` (`-0.7%`) | `0.00 / 0.00` |
| **EXP-06** Combined Wave + TSP + Partial Stagger | 2,273 | **`63.7 ± 2.4` (`-51.6%`)** | **`242 / 341 / 474` (`-39.5%`)** | **`20.9 / 18.1 km/h`** | **`314s / 296s`** | `34.9` (`-5.7%`) | `68.0s` (`+5.1%`) | `0.00 / 0.00` |
| **EXP-07** Stress Control (`1.25×` Unsynced) | 2,758 | `262.6 ± 4.3` | `655 / 833 / 1070` | `19.5 / 11.2 km/h` | `907s / 496s` | `48.5` | `66.1s` | `0.15 / 0.15` |
| **EXP-08** Stress Intervention (`1.25×` Wave + TSP) | 2,758 | `211.1 ± 4.7` (`-19.6%`) | `508 / 642 / 820` (`-22.9%`) | `21.0 / 13.5 km/h` | `766s / 401s` | `46.2` (`-4.5%`) | `68.5s` (`+3.7%`) | `0.15 / 0.05` |

---

## Safety & simulation audit disclosure

Every signal plan is statically verified against SUMO's junction foe matrix (`0` conflicting greens, `100%` link coverage) and enforces **CONTRAN Vol. V** pedestrian walk/clearance times, standard **ITE `(W + 4.5) / 11.0`** all-red clearance (without subtracting yellow), `10s` minimum vehicle greens, and `3s` internal-pocket clearance at `S08`, running with `--collision.check-junctions true`:

- **Committed runs (`seeds 42..61`):** `140/140` normal runs (`EXP-00..06`) finished with `0` teleports and `0` collisions (`0` unfinished trips across all `180/180`).
- **Fresh holdout runs (`seeds 62..81`, `140` normal runs):** `138/140` were clean (`EXP-02 s67`: 5 cm low-speed mid-block nudge; `EXP-00 s81`: 1 junction diverge overlap during green inside `S03`, not a signal conflict — residual simulation artifact rate ~1–1.5%).
- **Oversaturated stress (`EXP-07/08`, `40` runs):** `4` collisions (`1` car-pedestrian spillback hit at `S08`'s internal crosswalk in `EXP-07 s42`, `3` stopped side-swipes in `S06`). SUMO telemetry is not a real-world traffic safety certification.

---

## Reproduce from scratch

Requires Python 3.12+ and [`uv`](https://docs.astral.sh/uv/) (`eclipse-sumo` installs as a PyPI wheel, no `sudo`):

```bash
uv sync
uv run python scripts/fetch_real_data.py     # Download OSM XML & strict ARTESP GTFS
uv run python scripts/build_network.py       # Export network, foes, ped routes & GTFS stops
uv run python -m src.run_experiments         # Run EXP-00..08 across 20 seeds (180 runs)
uv run python scripts/export_web_data.py     # Refresh web/data.js
uv run python scripts/export_replay_data.py  # Refresh real SUMO trajectories (web/replay_data.js)
uv run pytest -q && uv run python scripts/verify_experiments.py
```

Code and documentation: [Apache-2.0](../../LICENSE). Upstream datasets remain under their respective licenses (see [NOTICE](NOTICE)).
