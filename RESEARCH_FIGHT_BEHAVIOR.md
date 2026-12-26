# Saint John River (Wolastoq) Fish Fighting Behavior Research

Compiled on 2026-12-26 from peer-reviewed fisheries physiology (including UNB Saint John studies on the Wolastoq) and established angling literature to ground **Angus Angling**'s **Realistic** fight mode while keeping the original high-flying fight loop available as **Arcade** mode.

---

## Master Comparison Table

| Species | Real-World Jumping | Arcade Mode Jump Roll | Realistic Mode Jump / Surface Style | Signature Fight Tactics | Depth & Stamina Profile | Authentic Counter-Technique |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| **Smallmouth Bass** (*Micropterus dolomieu*) | **High** (peak acrobat; drops off in giant/cold fish) | ~88% | High (`0.68`, tapering on 18–22" trophies) + **tail-walk** (`42%`) | Early explosive leaps, mid-air headshakes, current broadside bulldogging, **boat-side under-hull dive** | Bottom/boulder-anchored with vertical spikes; high aerobic stamina (lactate threshold >4.0–4.3 ft/s) | Drop/plunge rod tip low on jumps; low lateral side pressure |
| **Muskellunge** (*Esox masquinongy*) | **Size-dependent:** frequent & violent on 28–42"; **rare to never on 45"+ giants** | ~82% | Scaled by length (`0.48` → `0.07` on 52" giants); giants **barrel-roll** | **1–2 s dead-weight jaw clamp**, savage wide-arc headshakes, barrel-rolling, deep bulldogging, **"green at the boat"** surge | Sprint predator (short-to-medium violent bursts, rapid lactic acid fatigue); giants sulk deep | Heavy low-angle set; rod tip low/underwater to prevent jumps; steady heavy cranking |
| **Striped Bass** (*Morone saxatilis*) | **Near 0%** (famous non-jumper) | 57% | **0%** aerial leaps; spent **surface roll** (`< 16%` stamina) | **Screaming drag-peeling 1st run** down-current, broadside digging, slow heavy rhythmic head-thumps, **2–3 boat-side surges** | Strongly mid-to-deep open channel & current seams; huge sustained current-leveraged endurance | Smooth drag on 1st run; steady pump-and-wind; brace for boat-side surges |
| **Shortnose Sturgeon** (*Acipenser brevirostrum*) | **Very low** (rare clumsy half-breach / heavy roll; *unlike Atlantic/White Sturgeon*) | 39% | **0%** aerial leaps; rare **heavy surface roll** (`6%` if lifted shallow) | **"Sunken log" station-hold** on bottom, slow-building freight-train runs, bottom rolling/twisting across sharp **scutes**, stubborn dives | Strictly **benthic / bottom-hugging**; low sprint speed (`U_crit ≈ 2 BL/s`), marathon recovery & torque | Steady heavy upward lift to break bottom grip; patient firm drag; avoid slack on scutes |
| **Chain Pickerel** (*Esox niger*) | **Low–moderate** (erratic low twisting splashes / skittering in shallows) | 78% | **22%** low erratic surface skitter/breach (`breachVy 3.7–4.6`) | Lightning **S-coil ambush** & blistering horizontal dart **back into weeds**, erratic headshakes, **"green" boat-side flurry** | Shallow/mid-water cover (1–10 ft); extreme burst acceleration, **short stamina** (tires fast) | Immediate side pressure away from weeds; steady tension & patience at boatside |
| **Yellow Perch** (*Perca flavescens*) | **0%** (virtually **never** jumps) | 32% | **0%** (never leaps) | Crisp tap-tap bite, rapid **fluttering headshakes**, choppy **downward tugs**, flaring **12–14 dorsal spines** & gills sideways | Strictly **bottom-boring**; very slow max speed (`~1.2 mph`), **light stamina** (tires quickly) | Gentle steady tension (avoid ripping papery mouth or allowing slack) |

> **Why Arcade previously jumped too often:** Every fight-phase transition in `FishSystem.ts` rolled `Math.random() < Math.min(0.88, spec.jumpPropensity * 1.15 + 0.18)` and launched vertically at `breachVy = 5.9–7.6`. That `+ 0.18` floor forced Yellow Perch to breach **32%** of transitions, Shortnose Sturgeon **39%**, and Striped Bass **57%**.

---

## 1. Smallmouth Bass (*Micropterus dolomieu*)

### Jump / Breach Frequency & Style
- **High frequency & acrobatic style**: Smallmouth bass are renowned for explosive, repeated aerial leaps — often breaching shortly after hookset and multiple times mid-fight (*Field & Stream*; *Ohio DNR*; *MidCurrent*). *Anglers Journal* describes a typical 20-inch rocky-river smallmouth diving deep, then "rocketing to the surface in a head-shaking spray of defiance."
- **Hook-throwing mechanics**: Mid-air jumps feature violent side-to-side headshakes and tail-walking thrashing that use lure mass as leverage to sling hooks free — especially heavier hardbaits and crankbaits (*Bass Angler Magazine*; *Outdoor Life*).
- **Size / temperature caveat**: Average-to-large summer river fish (1–4+ lb) are peak jumpers, whereas oversized trophy or cold-water fish more often stay deep with heavy rolling surges (*Outdoor Life*).

### Primary Fight Tactics & Phases
1. **Hookset / Initial phase**: Immediate explosive burst toward rocky cover or current, frequently followed by an early vertical breach.
2. **Mid-fight phase**: Classic **"bulldogging"** and current leverage — swinging laterally across swift water and turning muscular flanks broadside to the flow.
3. **Boat-side / End-game phase**: Late "second wind" upon seeing the boat or net — executing sharp final surges and aggressively **diving straight under the boat** or back to boulders.

### Run Speed, Stamina & Physiology
- Raceway studies of free-swimming *M. dolomieu* (24–38 cm FL) ascending river-like flows (**Peake & Farrell, 2004, *J. Exp. Biol.*; 2005, *Physiol. Biochem. Zool.***):
  - Steady aerobic swimming speeds: **53.6–97.3 cm/s** (~1.8–3.2 ft/s), aerobically fueled up to **~70–80 cm/s**.
  - Burst-and-coast white-muscle gaits engage above **81.4–122.9 cm/s**, yet **white-muscle lactate did not accumulate until exceeding 120–130 cm/s (~4.0–4.3 ft/s)** — powering relentless repeat-burst stamina in Saint John River current.

### Depth Preference & Counter-Technique
- **Depth**: Bottom-anchored around rocks, gravel drop-offs, ledges, and current seams (5–15 ft), punctuated by vertical jump spikes.
- **Counter**: Drop or plunge the rod tip low toward the water on jumps to remove leverage; apply smooth moderate drag and low lateral side pressure to turn the fish's head out of current.

**Sources**: Peake & Farrell (2004, *J. Exp. Biol.*; 2005, *Physiol. Biochem. Zool.*); *Bass Angler Magazine*; *Field & Stream*; *Outdoor Life*; *Anglers Journal*; *MidCurrent*; Ohio DNR; Maine IFW; Virginia DWR; Missouri MDC; Tourism New Brunswick; NBSFA.

---

## 2. Muskellunge (*Esox masquinongy*)

### Jump / Breach Frequency & Style
- **Strong inverse correlation with size**:
  - **28–42" (8–20 lb)**: Jump frequently and explosively — clearing up to ~5 ft with **violent gill-rattling mid-air headshakes**.
  - **45–55"+ giants**: Jump **rarely to never**. Instead they deliver heavy **surface wallowing, broadside headshakes, tail-slapping, and barrel-rolling** that wraps leader around their head and gills.
- **Saint John River morphology**: Gaspereau-fed Wolastoq muskies average girth-to-length ratios over **0.50** (up to **0.57–0.58**, e.g., 52" × 27" / 48 lb; *Muskies Canada* / *UNB Canadian Rivers Institute*), making trophy SJR muskies even heavier, lower-jumping bulldogs than shield-lake fish.

### Primary Fight Tactics & Phases
1. **Dead-weight clamp-down (1–2 s)**: Long toothy bony jaws clamp shut on the lure, briefly feeling like a heavy immobile snag before the fish opens its mouth or realizes it is hooked.
2. **Initial eruption**: Savage wide-arc headshakes and a Mack-truck burst run.
3. **Mid-fight**: Turning broadside to bulldog in current seams; **barrel-rolling** under pressure near the surface.
4. **"Green at the boat" explosion**: Because heavy tackle brings them in quickly, muskies frequently arrive unexhausted and violently surge/dive under the hull on sight of the boat or net.

### Run Speed, Stamina & Physiology
- Anaerobic ambush sprinter with rear-positioned dorsal/anal/caudal fins: explosive short-to-medium runs (10–40 yd) followed by rapid **lactic acid buildup** and blood potassium spikes linked to post-release delayed cardiac stress (**Cooke Lab / Dr. Sean Landsman, Carleton Univ.**; Wisconsin DNR notes ~5–10% C&R risk and recommends avoiding targeting above **75°F**).

### Depth Preference & Counter-Technique
- **Depth**: Mid/shallow thrashing for younger fish (<42"); deep sulking and bottom bulldogging (15–25 ft) for 45"+ trophy river fish.
- **Counter**: Low-angle power hookset; back drag slightly off after boat-side figure-8 strikes; **keep rod tip low or plunged underwater** to suppress jumps; relentless straight heavy cranking rather than pumping to minimize lactic exhaustion.

**Sources**: *Muskies Canada Release Journal* (Landsman, Cooke, Levick, Rayner); Zelman et al. (2023, *Journal of Fish Biology* — lower Wolastoq/SJR muskies); *Outdoor Life*; *The Next Bite* (Pete Maina); *Musky Shop* / *Musky 360*; *Musky Fool* / *Keep Fish Wet* (Jordan Weeks, WI DNR); Animal Diversity Web; Maine IFW; Virginia DWR.

---

## 3. Striped Bass (*Morone saxatilis*)

### Jump / Breach Frequency & Style
- **Effectively non-jumpers**: Across typical fights — even 15-minute trophy battles — hooked stripers stay subsurface. Surface action is limited to **explosive boils/wakes** on shallow hits and **rolling onto their silver/white sides** when anaerobically spent. (Robert Rocchetta's 76-lb Montauk record made **four** 130-ft runs over 15 minutes with **zero jumps**.)

### Primary Fight Tactics & Phases
1. **Screaming drag-peeling first run**: Immediate bolt straight down-current or toward deeper channel water.
2. **Broadside digging / bulldogging in current**: Turning deep muscular flanks broadside to tidal/river flow.
3. **Heavy rhythmic head-thumps**: Slow, unmistakable thumping headshakes rather than frantic rapid rattling.
4. **Boat-side 2nd & 3rd runs ("second wind")**: Repeatedly exploding back to the bottom upon seeing the boat, net, or shallow bank.
5. **Spent side-roll**: Rising and rolling flat on their silver side at the surface with an occasional final tail-slap.

### Run Speed, Stamina & Physiology
- High anaerobic white-muscle (type II) sprint acceleration (*PBZ 2018*), ripping 100–200+ ft on opening runs. Mature river/estuary cows (25–50+ lb) sustain 10–15+ minute multi-run tug-of-wars in cool northern rivers (Saint John, Miramichi, Shubenacadie).

### Depth Preference & Counter-Technique
- **Depth**: Strongly mid-to-deep open channels, ledges, bridge pilings, and current seams (rarely burrowing into weeds).
- **Counter**: Smooth, properly set drag (never locked down on strike); steady pump-and-wind with side pressure to turn the head out of the current seam; stay ready for sudden boat-side dives.

**Sources**: *Salt Water Sportsman*; *Outdoor Life*; *Sport Fishing Magazine*; *Coastal Angler*; *My Fishing Cape Cod* / *Salty Cape*; *Chesapeake Bay Magazine*; NOAA Fisheries; Atlantic Salmon Federation / DFO / COSEWIC; *Physiological and Biochemical Zoology* (2018, PMID 29120695); *Evolutionary Applications* (2020, PMID 32684970).

---

## 4. Shortnose Sturgeon (*Acipenser brevirostrum*)

### Jump / Breach Frequency & Style
- **Very low / rare aerial frequency**: Unlike **Atlantic Sturgeon** (sympatric in the Saint John River, famous for 6–9 ft vertical leaps) or **White Sturgeon** (repeated tarpon-like breaches), **Shortnose Sturgeon rarely clear the water completely when hooked**. Over 90% of the fight stays on the riverbed, with surface activity mostly restricted to heavy boiling rolls or an occasional clumsy half-breach when forced shallow.

### Primary Fight Tactics & Phases
1. **Delicate suction bite**: Non-visual barbel/tube-mouth feeder nibbling lightly on bottom rigs.
2. **"Sunken log / cement block" station-hold**: Plants pectoral fins on the riverbed to grip the boundary layer (*May & Kieffer 2017*).
3. **Heavy current-assisted "freight-train" runs**: Slow-building unstoppable bottom cruises using river current leverage.
4. **Bottom rolling & twisting**: Threatens to wrap line across **five rows of razor-sharp bony scutes** (dorsal, lateral, ventral).
5. **Dogged boat-side dives**: Heavy last-ditch dives straight back to the riverbed.

### Run Speed, Stamina & Physiology
- Saint John River flume studies (**UNB Saint John — May & Kieffer 2017; Kieffer & May 2020, *J. Fish Biol.*; Downie & Kieffer 2017, *Conservation Physiology***):
  - Modest critical swimming speed (`U_crit ≈ 2 body lengths/s`) — not a blistering sprinter.
  - **Exceptional repeat-swimming recovery** and muted cortisol stress response relative to teleosts, delivering marathon low-end torque fights.
- Saint John River length–weight ecology: `log10(W_kg) = 3.21 × log10(FL_cm) − 5.45` (*Dadswell 1979*).

### Depth Preference & Counter-Technique
- **Depth**: Strictly benthic / bottom-hugging (substratum-skimming and station-holding against flow).
- **Counter**: Steady heavy upward lift with a strong backbone rod to break benthic grip; firm patient drag; abrasion-resistant leader and constant tension to keep line clear of sharp scutes; keep submerged during catch-and-release handling.

**Sources**: NOAA Fisheries; Dadswell (1979, *Canadian Journal of Zoology*); May & Kieffer (2017, *J. Fish Biol.*); Kieffer & May (2020, *J. Fish Biol.*); Downie & Kieffer (2017, *Conservation Physiology*); Penny & Kieffer (2019); Sulak et al. (2002); McLean, Litvak & Cooke (2019/2020); Florida FWC; NY DEC; *St. Croix 360*; *FishingBooker*; *Field & Stream*.

---

## 5. Chain Pickerel (*Esox niger*)

### Jump / Breach Frequency & Style
- **Occasional to moderate, low & erratic**: *"Some pickerel may jump when hooked; most will lunge for cover."* (*Field & Stream*). Breaches tend to be low, twisting, chaotic splashes or brief surface skittering rather than tall clean leaps — mainly in 1–4 ft shallows.

### Primary Fight Tactics & Phases
1. **S-coil ambush & horizontal dart to cover**: Lightning-fast short burst straight back into weeds, lily pads, or timber.
2. **Frantic mid-fight thrashing**: Erratic lateral darts, sharp reversals, headshakes, and rolling.
3. **Saved "green" boat-side explosion**: Because short runs tire them unevenly, pickerel notoriously unleash their wildest thrashing right at the boat or net (an *Outdoor Life* 27.95" record fish bolted five separate times beside the kayak).

### Run Speed, Stamina & Physiology
- Specialized **BCF transient fast-start predator** (**Webb 1984; Harper & Blake 1990/1991; Frith & Blake 1995; Watts 2006 MIT thesis**): posterior dorsal/anal/caudal fin triad acts as a single paddle for extreme acceleration (mean ~120 m/s², burst 4–8 BL/s), trading away sustained aerobic endurance.

### Depth Preference & Counter-Technique
- **Depth**: Shallow/mid-water vegetated cover (1–10 ft); rarely sounds deep.
- **Counter**: Steer immediately away from weeds with steady side pressure, keep line taut through erratic turns, hold rod low during surface thrashing, and be patient with a net at boat-side.

**Sources**: *Field & Stream*; *Bass Pro Shops 1Source*; *Outdoor Life*; *On The Water*; *Coastal Angler*; Maine IFW; Maryland DNR; Connecticut DEEP; Virginia DWR; Florida FWC; Animal Diversity Web; Watts (2006 MIT/USNA Thesis, DTIC ADA471867); Webb (1984); Rand & Lauder (1981); Harper & Blake (1990, 1991); Frith & Blake (1995).

---

## 6. Yellow Perch (*Perca flavescens*)

### Jump / Breach Frequency & Style
- **0% — virtually NEVER jumps**: Demersal, low-acceleration swimmer lacking upward burst thrust. Surface disturbance happens only if hauled onto the surface quickly on heavy gear.

### Primary Fight Tactics & Phases
1. **Crisp "tap-tap" pecks**: Delicate bottom bite.
2. **Rapid fluttering headshakes & downward tugs**: Quick high-frequency vibrating pulses aimed straight toward the bottom or weeds.
3. **Spiny dorsal & gill flare**: Erects its **12–14 stiff dorsal spines** and flares opercula sideways to create hydrodynamic drag, briefly feeling heavier than its weight.
4. **Quick surrender** (jumbo 12–14"+ perch add lively downward pulses and tight circling on light gear).

### Run Speed, Stamina & Physiology
- Fisheries sonar measurements record peak school swimming speed at just **54 cm/s (~1.2 mph)** (**Hergenrader & Hasler 1967; Brown et al. 2009, DFO Canada**), with short choppy bursts and minimal drag-peeling power.

### Depth Preference & Counter-Technique
- **Depth**: Strongly bottom-oriented / deep along gravel shelves, drop-offs, and weed edges.
- **Counter**: Light/moderate continuous tension — avoiding violent yanks that tear their thin, papery mouths while avoiding slack during rapid headshakes.

**Sources**: Brown et al. (2009, DFO Canada Manuscript Report 2883); Hergenrader & Hasler (1967, *Trans. AFS*); University of Michigan Animal Diversity Web (citing Craig 1987); NCWRC; Michigan DNR; Maryland DNR; Vermont Fish & Wildlife; Connecticut DEEP; Ontario MNR; *MidWest Outdoors*.

---

## Game Implementation: Arcade vs. Realistic Toggle

Users can toggle freely between **Arcade** and **Realistic** mode on the Title Screen, in the top-right utility bar (`#btn-fight-mode`), or via hotkey **`F`** (persisted in `localStorage`).

| Aspect | Arcade Mode (Original) | Realistic Mode (Research-Backed) |
| :--- | :--- | :--- |
| **Jump Chance Formula** | `min(0.88, jumpPropensity * 1.15 + 0.18)` (all species jump frequently) | Species- & size-specific (no floor): **Perch `0%`**, **Striper `0%`**, **Sturgeon `0%` leap / `6%` roll**, **Pickerel `22%` low skitter**, **Muskie `48% → 7%` by length**, **Smallmouth `68% → 26%` by length** |
| **Opening Phase** | Always `power-run` | `sturgeon` → bottom **`station-hold`**, `muskie` → jaw-clamp **`station-hold`**, `perch` → fluttering **`headshake`**, `striped-bass` → long down-current **`power-run`**, `pickerel` → short blistering **`power-run`**, `smallmouth` → agile **`power-run`** |
| **New Phases** | Not used | **`station-hold`** (lift rod to break bottom grip), **`surface-roll`** (barrel-roll / spent silver-flank roll), **`boatside-surge`** (second-wind dives & green flurries) |
| **Stamina Tuning** | Standard drain | Pickerel & perch tire faster; sturgeon & striped bass deliver marathon endurance |
| **Breach Height (`breachVy`)** | Uniform `5.9–7.6` | Scaled: Smallmouth `5.7–7.1` (tail-walk), Muskie `4.9–5.9`, Pickerel `3.7–4.6` low skitter |
