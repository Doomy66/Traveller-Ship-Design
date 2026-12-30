# Ship Design Specification

One ship, designed to the sequence in Mongoose Traveller 2nd Edition, *High Guard Update 2022*, and the sheet that falls out of it.

Clauses are numbered so they can be cited from code and tests. Page numbers are PDF pages of the High Guard file named in [Info/Rules-Source.md](Info/Rules-Source.md); the printed page is one less. *Core* means the *Traveller Core Rulebook Update 2022*, cited only where High Guard itself points there.

## Contents

1. [Purpose](#1-purpose)
2. [Terms](#2-terms)
3. [The design](#3-the-design)
4. [The sequence](#4-the-sequence)
5. [The sheet](#5-the-sheet)
6. [Problems](#6-problems)
7. [Fixtures](#7-fixtures)
8. [Saving](#8-saving)
9. [Open questions](#9-open-questions)
10. [The interface](#10-the-interface)

---

## 1. Purpose

1.1 A **design** is what the designer chose: a hull, drives, a power plant, and everything installed in it. A **sheet** is what the rules say that design is: tons, cost and power per component, hull points, crew, fuel, cargo, purchase price, monthly maintenance, and any way in which the design breaks a rule.

1.2 `sheet(design)` is a pure function. Same design, same sheet, no state, no user interface. Everything the application shows is read off a sheet.

1.3 The rules are data first. Every table in the book is transcribed once, under `src/rules/`, and each entry says which PDF page it came from. The engine reads the tables; it does not restate them.

1.3.1 A table entry is the book's figure, not a convenient one. Where the book is ambiguous the choice is written down here, in the clause that uses it, and nowhere else.

1.4 The book's own ships are the acceptance tests (section 7). A rule that makes a fixture come out wrong is wrong, or the fixture is a known erratum and says so.

## 2. Terms

2.1 **Tons** are displacement tons throughout. **MCr** is millions of credits; costs are held in MCr and shown in whatever unit reads best. **TL** is Tech Level.

2.2 **Small craft** are under 100 tons and have no jump drive. **Starships** have a jump drive. **Capital ships** are over 5,000 tons. The crew, weapon and bridge rules each draw these lines slightly differently, and each clause below says where.

2.3 **Streamlined** has three values: yes, partial, no. It is a property of the hull configuration (4.1.3) and several later rules read it.

2.4 The **design TL** is the TL of the shipyard. It caps every component and is the TL of the ship (page 9).

## 3. The design

3.1 A design is one JSON-serialisable object. Its fields are the choices the sequence in section 4 asks for, in the same order. Anything the rules can work out is not stored.

3.2 Fields:

| Field | Holds | Clause |
|---|---|---|
| `name`, `tl`, `standardDesign`, `military` | Identity, shipyard TL, whether the 10% standard-design discount applies, and which crew column to read | 2.4, 4.13, 4.10 |
| `station` | A space station, worked out by the rules for one; absent is a ship | 4.16 |
| `automation` | How automated the ship is, an optional rule from the Companion; absent is standard | 4.10.4 |
| `hull` | Tons, configuration, specialised hull flags, hull options, structure options | 4.1 |
| `armour` | Type and protection, or absent | 4.2 |
| `manoeuvre`, `reaction`, `jump`, `highBurnThruster` | A rating each, optionally with the tonnage the drive is built to move and a customisation on it | 4.3, 4.15 |
| `powerPlant` | Type, tons before customisation, weeks of fuel, customisation | 4.4, 4.5, 4.15 |
| `fuelForJump`, `extraFuelTons` | A shorter jump to tank for, and fuel beyond what the drives need | 4.5 |
| `bridge` | Standard, smaller, cockpit or dual cockpit; command, holographic and detachable flags | 4.6 |
| `computer` | Model, `/bis`, `/fib` | 4.7 |
| `sensors` | Grade | 4.8 |
| `weapons[]` | Turrets, barbettes, bays, spinal mounts, point defence, screens, a black globe | 4.9 |
| `ordnance[]`, `extraCapacitorTons` | Missiles, torpedoes and canisters; capacitors for a black globe | 4.9.5, 4.9.7 |
| `craft[]` | Carried small craft and vehicles, each with how many and how they are berthed | 4.11 |
| `systems[]` | Optional systems | 4.11 |
| `staterooms`, `doubleOccupancy`, `lowBerths`, `emergencyLowBerths`, `commonAreaTons` | Accommodation | 4.12 |
| `passengers` | High, middle and low passengers the ship is meant to carry, for the steward and medic rules | 4.10 |
| `marines` | Marines or ship's troops carried, who are not crew | 4.10.5 |
| `crew[]` | The crew as flown, set by hand: each line some jobs, merged in one person, and how many | 4.10.6 |
| `software[]` | Packages and their levels | 4.7 |

3.4 A design also carries **notes**: what the ship is for, in the designer's own words. No rule reads them, but the book gives every ship a paragraph of it and a sheet without one is only a list of parts. They save with the design and print with the sheet.

3.5 A design may carry a **floor plan**, which says where each of its components is. No rule reads it and the engine does not know its shape, which [FloorPlanSpec.md](FloorPlanSpec.md) defines. It saves with the design so that one file is one ship.

3.3 A field that is absent means "none", never a default the rules did not give. The one exception is the power plant, which every ship has.

## 4. The sequence

The thirteen steps of the checklist on page 10, each with the rule it applies and the page it is on.

### 4.1 Create a hull (pages 11-15)

4.1.1 A hull is at least 5 tons; a hull with a jump drive is at least 100 tons. The book asks for round numbers and the application does not enforce it.

4.1.2 A basic hull costs Cr50000 per ton. Hull points are the tons divided by 2.5, or by 2 from 25,000 tons, or by 1.5 from 100,000 tons, then rounded down after the modifiers of 4.1.3 and 4.1.4 are applied.

4.1.3 The **configuration** (page 12) sets streamlining and three modifiers, all applied as percentages of the base figure:

| Configuration | Streamlined | Armour volume | Hull points | Hull cost |
|---|---|---|---|---|
| Standard | partial | 0 | 0 | 0 |
| Streamlined | yes | +20% | 0 | +20% |
| Sphere | partial | −10% | 0 | +10% |
| Close structure | partial | +50% | 0 | −20% |
| Dispersed structure | no | +100% | −10% | −50% |
| Planetoid | no | 0 | +25% | special |
| Buffered planetoid | no | 0 | +50% | special |

4.1.3.1 Planetoid hulls cost Cr4000 per ton of rock. Only 80% of a planetoid, or 65% of a buffered planetoid, is usable; the tonnage budget of 4.14 is the usable part, while hull points come from the whole rock. They come with armour Protection 2 and 4 respectively (page 13), and cannot take the specialised or additional hull types of 4.1.4.

4.1.4 **Specialised hulls** (page 13) each change the hull cost after the configuration modifier, and their changes add together before being applied, as the worked example on page 14 does:

- Reinforced: +50% cost, +10% hull points.
- Light: −25% cost, −10% hull points.
- Military: +25% cost, armour may go to double the maximum of 4.2.2. Only over 5,000 tons.
- Non-gravity: −50% cost, basic power of 4.4.2 is halved. At most 500,000 tons.

4.1.5 Additional hull types (double hull, hamster cage, breakaway, page 13) are **not in this version**. Open question 9.1.

4.1.6 **Hull options** (pages 14-15), each at most once, priced per ton of hull:

| Option | TL | Cost per ton of hull | Tons |
|---|---|---|---|
| Heat shielding | 6 | MCr0.1 | 0 |
| Radiation shielding | 7 | Cr25000 | 0 |
| Reflec | 10 | MCr0.1 | 0 |
| Stealth, basic | 8 | MCr0.04 | 2% of hull |
| Stealth, improved | 10 | MCr0.1 | 0 |
| Stealth, enhanced | 12 | MCr0.5 | 0 |
| Stealth, advanced | 14 | MCr1 | 0 |

Reflec and stealth exclude each other. Solar coating is under 4.11.4, with the rest of the solar systems.

4.1.7 **Structure options** (pages 44-45) change the hull rather than adding a component, so they are settled with it. An **adjustable hull** takes 5% of the ship and adds a tenth to the hull price at TL12, or 1% and doubles it at TL15, and gives every weapon a pop-up mounting for nothing. A **pressure hull** takes a quarter of the ship, costs ten times the hull price and brings Protection 4 with it. A **modular hull** designates up to three quarters of the ship as swappable and adds that share to the hull price; a module of its own is Cr25000 a ton.

### 4.2 Install armour (pages 13-14)

4.2.1 Armour costs a fraction of hull tonnage per point of Protection, at a price per ton of armour:

| Armour | TL | Tons per point | Cost per ton | Maximum protection |
|---|---|---|---|---|
| Titanium steel | 7 | 2.5% | Cr50000 | TL or 9, whichever is less |
| Crystaliron | 10 | 1.25% | Cr200000 | TL or 13, whichever is less |
| Bonded superdense | 14 | 0.8% | Cr500000 | TL |
| Molecular bonded | 16 | 0.5% | MCr1.5 | TL + 4 |

4.2.2 The maximum is read at the design TL, doubled by a military hull. Planetoid base protection counts towards it.

4.2.3 Armour tonnage is hull tons × tons per point × protection, then × (1 + armour volume modifier of 4.1.3), then × the small-hull multiplier: ×4 at 5-15 tons, ×3 at 16-25, ×2 at 26-99, ×1 from 100. The result is not rounded.

### 4.3 Install drives (pages 16-17)

4.3.1 A **manoeuvre drive** takes a percentage of the hull by thrust and costs MCr2 per ton:

| Thrust | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| % of hull | 0.5 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
| TL | 9 | 9 | 10 | 10 | 11 | 11 | 12 | 13 | 14 | 15 | 16 | 17 |

4.3.2 A **reaction drive** costs MCr0.2 per ton and needs no power but burns fuel (4.5.3):

| Thrust | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| % of hull | 1 | 2 | 4 | 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20 | 22 | 24 | 26 | 28 | 30 | 32 |
| TL | 7 | 7 | 7 | 7 | 8 | 8 | 8 | 9 | 9 | 9 | 10 | 10 | 10 | 11 | 11 | 11 | 12 |

4.3.3 A **jump drive** takes a percentage of the hull plus 5 tons, is at least 10 tons, and costs MCr1.5 per ton:

| Jump | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| % of hull | 2.5 | 5 | 7.5 | 10 | 12.5 | 15 | 17.5 | 20 | 22.5 |
| TL | 9 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 |

4.3.4 A ship may have a manoeuvre drive, a reaction drive, both or neither.

4.3.6 A **concealed manoeuvre drive** (page 46) hides its thruster plates behind bulkheads: a quarter more tonnage and price, and half the Thrust, rounding down. A **high-burn thruster** (page 46) is a reaction drive fitted as a booster, priced and sized as one, whose Thrust adds to the manoeuvre drive's and whose g-forces the crew feel in full, a manoeuvre drive compensating only for its own.

4.3.5 A drive is sized against the hull unless the design says otherwise. A ship that carries drop tanks or external cargo has to recalculate its Thrust against the combined tonnage (page 49), so its drives are built to move the larger figure, and the design says which. Two of the book's ships do this: the Close Escort on page 182 carries "Thrust 5 (420 tons)" in a 400-ton hull, and the Laboratory Ship on page 186 carries "Thrust 2 (400t)" in a 360-ton one.

### 4.4 Install power plant (page 18)

4.4.1 The plant's size in tons is the designer's choice. Power is tons × power per ton:

| Plant | TL | Power per ton | Cost per ton | Can jump |
|---|---|---|---|---|
| Fission | 6 | 8 | MCr0.4 | no |
| Chemical | 7 | 5 | MCr0.25 | no |
| Fusion | 8 | 10 | MCr0.5 | yes |
| Fusion | 12 | 15 | MCr1 | yes |
| Fusion | 15 | 20 | MCr2 | yes |
| Antimatter | 20 | 100 | MCr10 | yes |

4.4.2 **Requirements.** Basic ship systems need 20% of hull tons, or 10% for a non-gravity hull. The manoeuvre drive needs 10% of hull tons × thrust, or 2.5% at thrust 0. The jump drive needs 10% of hull tons × jump rating, and only when jumping. Sensors, weapons, low berths and some systems add their own, each named in its clause.

4.4.3 The sheet lists every requirement and the power available (5.4). Whether they fit is a problem, not a hard stop (6.3).

### 4.5 Install fuel tanks (page 19)

4.5.1 Fuel costs nothing and takes tons.

4.5.2 Jump fuel is 10% of hull tons × jump rating.

4.5.2.1 The tankage may be sized for a shorter jump than the drive can make, and the design says which. That is how a drop-tank ship is built: the Close Escort has a jump-5 drive and prints "Jump-3, plus 8 weeks of operation", because its longer jumps are made on tanks it throws away. Tanking for more than the drive can use is an error.

4.5.3 Reaction drive fuel is 2.5% of hull tons per thrust per hour of operation; a thrust 0 reaction drive burns 0.25 tons per hour.

4.5.4 Power plant fuel is 10% of the plant's tons per month, rounded up to a whole ton, minimum 1, times the months the design asks for; a month is four weeks. A chemical plant instead needs 10 tons per ton of plant per two weeks.

4.5.4.1 The fixtures fix the rounding: the Scout's 4-ton plant for 12 weeks is 3 tons, not 1.2, so the round-up is per month, not on the total.

4.5.5 Extra tankage may be added on top.

### 4.6 Install bridge (page 20)

4.6.1 Bridge size by hull tons: 3 tons to 50, 6 to 99, 10 to 200, 20 to 1,000, 40 to 2,000, 60 to 100,000, then +20 tons for every further 100,000 or part. Cost MCr0.5 per 100 tons of hull or part.

4.6.2 A **smaller bridge** is one size down the table at half the cost, and is noted on the sheet as DM−1 to ship operations.

4.6.3 A **command bridge** adds 40 tons and MCr30, only over 5,000 tons.

4.6.4 A **cockpit** replaces the bridge on a ship of 50 tons or less: 1.5 tons and Cr10000, or 2.5 tons and Cr15000 for a dual cockpit. A cockpit gives no free airlock (4.14.2).

4.6.5 **Holographic controls** (page 52-53) add 25% to the bridge's cost at TL9.

4.6.6 A **detachable bridge** (page 52) ejects as a lifeboat. It costs half again, takes a fifth more room, and has a floor of its own: 15 tons to 200, 30 to 1,000, 50 to 2,000, then 80.

### 4.7 Install computer (page 21) and software (pages 74-76, Core page 161)

4.7.1 Computers take no tons.

| Computer | TL | Cost | | Core | TL | Cost |
|---|---|---|---|---|---|---|
| /5 | 7 | Cr30000 | | Core/40 | 9 | MCr45 |
| /10 | 9 | Cr160000 | | Core/50 | 10 | MCr60 |
| /15 | 11 | MCr2 | | Core/60 | 11 | MCr75 |
| /20 | 12 | MCr5 | | Core/70 | 12 | MCr80 |
| /25 | 13 | MCr10 | | Core/80 | 13 | MCr95 |
| /30 | 14 | MCr20 | | Core/90 | 14 | MCr120 |
| /35 | 15 | MCr30 | | Core/100 | 15 | MCr130 |

4.7.2 `/bis` adds +5 processing for Jump Control only and +50% cost. `/fib` hardens against ion weapons for +50%. Both together, +100%.

4.7.3 A core's processing is in addition to what Jump Control needs, and Jump Control is included in its price.

4.7.4 **Software.** High Guard defers the basic packages to Core page 161, and the fixtures need them, so they are transcribed here: Manoeuvre (TL8) and Intellect (TL11) are included at no cost and no bandwidth; Library likewise, as every fixture sheet shows it at no cost; Jump Control/n is TL 9, 11, 12, 13, 14, 15 for n = 1 to 6, bandwidth 5n, cost MCr0.1n. Evade, Fire Control and Auto-Repair are transcribed from the same table for later use. The High Guard packages (Advanced Fire Control, Anti-Hijack, Battle Network, Battle System, Broad Spectrum EW, Conscious Intelligence, Electronic Warfare, Launch Solution, Point Defence, Screen Optimiser, Virtual Crew, Virtual Gunner) are transcribed from pages 74-76.

4.7.5 Jump Control is weighed on its own, against the processing the computer offers it: base processing plus `/bis`, or included outright in a core. Over that is an error. This is the whole point of `/bis`, and the Scout is the case: a Computer/5bis runs Jump Control/2, which wants 10 bandwidth against a base of 5.

4.7.5.1 Every other package is weighed together against base processing, and going over is only a warning, because a ship does not jump and fight at once and the book says to size the computer on what runs concurrently (page 74).

### 4.8 Install sensors (page 22)

| Grade | TL | DM | Power | Tons | Cost |
|---|---|---|---|---|---|
| Basic | 8 | −4 | 0 | 0 | 0 |
| Civilian | 9 | −2 | 1 | 1 | MCr3 |
| Military | 10 | 0 | 2 | 2 | MCr4.1 |
| Improved | 12 | +1 | 4 | 3 | MCr4.3 |
| Advanced | 15 | +2 | 6 | 5 | MCr5.3 |

### 4.9 Install weapons (pages 27-29)

4.9.1 One **hardpoint** per full 100 tons of hull. Under 100 tons a ship has **firmpoints** instead: one under 35 tons, two to 69, three to 99. A firmpoint holds one weapon, and only one firmpoint may be upgraded to a single turret.

4.9.2 Mounts, each using one hardpoint:

| Mount | TL | Power | Tons | Cost | Weapons |
|---|---|---|---|---|---|
| Fixed mount | — | 0 | 0 | MCr0.1 | up to 3 |
| Single turret | 7 | 1 | 1 | MCr0.2 | 1 |
| Double turret | 8 | 1 | 1 | MCr0.5 | 2 |
| Triple turret | 9 | 1 | 1 | MCr1 | 3 |
| Pop-up mounting | 10 | +0 | +1 | +MCr1 | applied to any of the above |

4.9.3 Turret weapons (page 29) each add power and cost to the mount and no tons:

| Weapon | TL | Range | Power | Damage | Cost | Traits |
|---|---|---|---|---|---|---|
| Beam laser | 10 | Medium | 4 | 1D | MCr0.5 | |
| Fusion gun | 14 | Medium | 12 | 4D | MCr2 | Radiation |
| Laser drill | 8 | Adjacent | 4 | 2D | Cr150000 | AP 4 |
| Missile rack | 7 | Special | 0 | 4D | MCr0.75 | Smart |
| Particle beam | 12 | Very long | 8 | 3D | MCr4 | Radiation |
| Plasma gun | 11 | Medium | 6 | 3D | MCr2.5 | |
| Pulse laser | 9 | Long | 4 | 2D | MCr1 | |
| Railgun | 10 | Short | 2 | 2D | MCr1 | AP 4 |
| Sandcaster | 9 | Special | 0 | Special | MCr0.25 | |

4.9.4 **Barbettes** (page 31) are heavy turrets. Each takes one hardpoint and 5 tons, or three firmpoints on a ship under 100 tons, where a missile or torpedo barbette takes 2 tons more. Their damage is multiplied by 3.

4.9.4.1 **Bays** (pages 32-34) come small, medium and large. The size fixes the tonnage, hardpoints, crew and damage multiple: 50 tons and one hardpoint, 100 and one, 500 and five. The weapon fixes the cost, power and damage, and each of the eleven bay weapons is priced separately at each size. A ship under 100 tons has no hardpoint to put one on.

4.9.5 **Ordnance** is bought by the load. Twelve missiles to a ton, three torpedoes, twenty canisters, and the book's prices are per bundle. Every launcher comes with a magazine that costs nothing, so what a design buys here is the stock on top of that.

4.9.5.1 **Ammunition takes room in the ship and is not part of its price.** The book's sheets print the tonnage and leave the cost column empty, and the Destroyer Escort settles it: its 384 missiles and 640 canisters come to MCr8.8, and adding that to the ship stops both the printed total and the printed purchase cost from working. The sheet reports the figure on its own.

4.9.6 **Spinal mounts** (pages 35-37) are sized in multiples of a base size, and the multiple scales tonnage, power, damage and cost together. They take a hardpoint per 100 tons, rounded up, and cannot exceed half the ship. Building one above its own Tech Level shrinks it and raises its price, by 10, 15 or 20 per cent against 10, 20 or 30, and the table stops at three levels. The most each kind can be is read against the size it is built at, after any shrinking: the Tigress on page 285 mounts eleven multiples of a meson gun, 82,500 tons at its own Tech Level and 66,000 as built, under a limit of 75,000.

4.9.7 **Screens** (page 42) are the meson screen and the nuclear damper, 10 tons each. They are not on the Hardpoints table, so they take none, but they do want a gunner. A **black globe generator** takes 50 tons and is not for sale at any price the rules set; its capacitors come free from a jump drive at a fifth of the drive's tonnage, and more can be bought.

4.9.8 **Point defence batteries** (page 41), laser or gauss, take 20 tons and one hardpoint each.

### 4.10 Determine crew (pages 23-24)

4.10.1 A small craft (2.2) has one pilot and nothing else.

4.10.2 Otherwise the Crew Requirements table applies, commercial or military by the design's flag:

| Role | Salary | Commercial | Military |
|---|---|---|---|
| Captain | Cr10000 | the leading officer, not extra | 1 |
| Pilot | Cr6000 | 1, +1 per small craft carried | 3, +1 per small craft carried |
| Astrogator | Cr5000 | 1 if jump drive | 1 if jump drive |
| Engineer | Cr4000 | 1 per 35 tons of drives and plant | same |
| Maintenance | Cr1000 | 1 per 1,000 tons | 1 per 500 tons |
| Gunner | Cr2000 | 1 per armed turret | 2 per armed turret |
| Steward | Cr2000 | 1 per 10 high or 100 middle passengers | same |
| Administrator | Cr1500 | 1 per 2,000 tons | 1 per 1,000 tons |
| Sensor operator | Cr4000 | 1 per 7,500 tons | 3 per 7,500 tons |
| Medic | Cr4000 | 1 per 120 crew and passengers | 1 per 120 crew |
| Officer | Cr5000 | 1 per full 20 crew | 1 per full 10 crew |

4.10.2.1 "1 per 1,000 tons", "per 120" and "per full 20" round down. **Engineers do not.** Read literally, "1 per 35 tons of drives and power plant" rounds up, and the book's own ships say otherwise. The figure is rounded to the nearest whole engineer, with one as the floor for any ship with an engine room:

| Ship | Page | Drives and plant | Engineers |
|---|---|---|---|
| Scout/Courier | 161 | 16 | 1 |
| Free Trader | 172 | 17 | 1 |
| Far Trader | 170 | 22 | 1 |
| Patrol Corvette | 188 | 71 | 2 |
| Close Escort | 182 | 128.75 | 4 |
| Destroyer Escort | 208 | 229 | 7 |

Rounding up gives the Corvette three where the book gives two. Rounding down gives the Destroyer Escort six where the book gives seven, and leaves the Scout with none. Only rounding to nearest, with a floor of one, fits all six.

4.10.2.1.1 A carried craft contributes its own drives and power plant, not its displacement. The Corvette carries a 30-ton ship's boat and is crewed as though only its own 71 tons of machinery existed. A design that does not say what a carried craft's engine room weighs contributes nothing for it.

4.10.2.3 Gunners: one per turret, barbette and screen for a commercial ship, two for a military one. Bays and spinal mounts are crewed at military rates whoever owns the ship, because the book says they require military crewing, and the sheet notes it on a civilian design. A small bay wants one gunner, a medium two, a large four, and a spinal mount one per 100 tons.

4.10.2.2 An empty turret has no gunner. The Scout carries an empty double turret and lists none.

4.10.3 Over 5,000 tons the engineer, maintenance, gunner, administrator and sensor operator counts are multiplied by 0.75 (to 19,999), 0.67 (to 49,999), 0.5 (to 99,999) or 0.33 (from 100,000), rounded up, before officers and medics are worked out.

4.10.4 **Automation** is an optional rule from the *Traveller Companion Update 2024* (page 178), not from High Guard, and a design that does not choose it is unaffected. It is priced as a share of the cost of the hull, drives and power plant (the sheet's Hull, M-Drive, R-Drive, J-Drive and Power Plant lines, so hull options and armour are left out), and multiplies the crew the ship needs:

| Level | Cost | Crew | Shipboard tasks |
|---|---|---|---|
| Crew-intensive | -40% | x2 | DM-4 |
| Low | -20% | x1.4 | DM-1 after a week in space |
| Standard | none | x1 | |
| Enhanced | +25% | x0.9 | |
| Advanced | +50% | x0.75 | DM+1 |
| High | +100% | x0.6 | DM+2 |

4.10.4.1 The Companion says automation bears on engineering and operations rather than flight crew, that every craft flown at once wants its own pilot, and that a ship needing one astrogator still needs one. So it reaches the same shareable jobs as the large-ship cut of 4.10.3: engineers, maintenance, gunners, administrators and sensor operators. It is applied after that cut, to those roles as one body: their total is multiplied and rounded up once, because a fraction of a job still wants a person. The result is shared out in proportion: each role gets the whole part of its own share, any role the ship needed keeps at least one, and whoever is left over goes to the roles with the largest fractions, the earlier role in the table first on a tie. Three engineers and two gunners at advanced automation are 2.25 and 1.5, 3.75 in all, so four: two engineers and two gunners. Scaled role by role, each rounded up, they would stay three and two until high automation, and automation would mean nothing to any ship that size. Officers and medics are worked out from the result. A small craft's single pilot is untouched.

4.10.4.2 The cost is a line of its own under **Automation**, with no tonnage, and is part of the total the standard design discount and the architect's fee are taken from. Where the level carries a DM, the sheet says so as a note.

4.10.5 **Marines and ship's troops** are carried, not crew. The book's barracks (page 51) are for exactly them: soldiers with no function aboard the ship. A design says how many it carries, and the sheet lists them under the crew, beside the passengers, with no wage, since the Crew Requirements table gives them none. The Kinunir on page 214 counts its 35 marines as basic passengers, needing neither officer nor steward, and so does the engine: they add nothing to the officers or stewards, but a commercial ship's medics, one per 120 crew and passengers, count them. Every marine needs a berth of their own, a stateroom place or a ton of barracks, and the check of 6.2 counts them among those awake.

4.10.5.1 **An armoury** (page 59) wants a ton for every 25 crew or five marines. A ship need not have one, but one it has is checked against that, and a warning given when it is short: `crew / 25 + marines / 5`, rounded up. A ship carrying marines with no armoury at all is noted, with the size that would serve.

4.10.6 **A crew set by hand.** The Crew Requirements table gives the crew a ship should have, and the book says Travellers may run theirs differently; its own sheets do, with "the pilot also operates the launch" (7.4.1). A design may set its crew by hand: lines of one or more jobs and how many people do them, more than one job meaning one person doing all of them. That crew replaces the table's on the sheet, for wages, berths, the armoury and anything else that counts the crew, and the table's crew is kept beside it to compare with. A person doing several jobs is paid the best salary of them, which the book does not settle. Every job the table asks for that the crew set by hand covers fewer times is noted, with both figures; a job added that the table does not ask for, such as a sensor operator on a small ship, is not. Officers and medics are not worked out for a crew set by hand: they are part of it if the designer puts them there.

### 4.11 Install optional systems (pages 44-64)

4.11.1 Each system is a data entry with tons, cost, power and TL, or a small rule where the book gives one. Three shapes cover nearly the whole chapter: **flat**, a fixed tonnage and price, like a six-ton workshop; **per ton**, where the designer says how big and both follow, like a fuel processor; and **per hull ton**, priced against the whole ship and taking no room of its own, like a holographic hull. Some of the notable entries:

| System | Page | Tons | Cost | Power |
|---|---|---|---|---|
| Fuel processor | 50 | as chosen; 20 tons of fuel per day per ton | Cr50000 per ton | 1 per ton |
| Fuel scoops | 50 | 0 | free if streamlined, else MCr1 | |
| Docking space | 62 | 110% of the craft, rounded up | MCr0.25 per ton | |
| Full hangar | 62 | 200% of the craft, rounded up | MCr0.2 per ton | |
| Cargo crane | 53 | 2.5 + 0.5 per 150 tons of cargo or part | MCr1 per ton | |
| Cargo scoop | 53 | 2 | MCr0.5 | |
| Cargo net | 53 | 5 | MCr1 | |
| Sensor station | 53 | 1 | MCr0.5 | | 
| Probe drones, 5 | 55 | 1 | MCr0.5 | |
| Advanced probe drones, 5 | 55 | 1 | MCr0.8 | |
| Mining drones, 5 | 55 | 10 | MCr1 | |
| Repair drones | 55 | 1% of hull, minimum 1 | MCr0.2 per ton | |
| Additional airlock | 59 | as chosen, minimum 2 | MCr0.1 per ton | |
| Armoury | 59 | 1 | MCr0.25 | |
| Briefing room | 60 | 4 | MCr0.5 | |
| Workshop | 64 | 6 | MCr0.9 | |

4.11.1.1 A **custom** system with a name, tons, cost and power stands in for anything the table does not carry, so a design is never blocked by it being short.

4.11.4 **Solar energy systems** (pages 45-46) are counted in Units. A coating's units are percentage points of the hull, at most 40, and take no room; panels' units are tons. A coating cannot go on a streamlined hull, which re-entry would strip, and yields half as much on a close or dispersed one, whose own structure shades it. Both produce Power rather than consuming it, so the sheet shows them among the requirements as negative draws.

4.11.2 Several systems are sized by a rule rather than by choice, and a design that leaves the tonnage out gets the rule: repair drones at 1% of the hull, ramscoops at 1% plus five with a floor of ten, a solar sail and aerofins at 5%, a tow cable at 1%, a grav screen at a ton per 200, an emergency power system at a tenth of the power plant in both tonnage and price.

4.11.2.1 The cargo crane is sized from the cargo the ship ends up with (4.14.1), which the crane itself reduces. The engine sizes the crane against cargo without it and checks once; the fixture Free Trader comes out at 3 tons either way.

4.11.3 A **carried craft or vehicle** is a line with its own name, tons and cost, and is berthed in a docking space, a full hangar, or nowhere. Its cost is what the designer says: the book prices an air/raft at MCr0.25 on its ship sheets. Small craft add to the pilot count (4.10.2); vehicles do not.

4.11.3.1 A line may stand for **any number of identical craft**. Each has a berth of its own, rounded up on its own, and a pilot of its own, and each engine room counts (4.10.2.1.1), so twelve fighters on one line come to exactly what twelve lines of one would. The sheet prints one berth line and one craft line with the number beside them, as it does a battery of turrets.

4.11.3.2 **A craft's cost is its full price.** The standard design discount of 4.13.2 is taken off the whole ship, carried craft included: the Patrol Corvette's standard design price is 90% of a total that includes its ship's boat and G/carrier. A craft whose own sheet shows a standard design price, entered at that price, is discounted twice. A craft taken from another saved design takes that design's total, before any discount, along with its tonnage and the weight of its drives and plant.

4.11.3.3 **Ready-made vehicles** come from Mongoose's *Vehicle Handbook*: its 78 example vehicles, each with its Tech Level, its Shipping size in tons and its price, transcribed in `src/rules/vehicles.ts` with the page each is on. Shipping size is what a vehicle takes aboard and what its berth is sized from. Choosing one fills in a vehicle line, berthed in a docking space, which the designer can then change like any other. Only vehicles at or below the shipyard's Tech Level are offered. The book's Air/Raft, 4 tons and MCr0.25, is the figure High Guard's sheets use.

### 4.12 Install staterooms (page 25)

4.12.1 A stateroom is 4 tons and MCr0.5 and holds one person, or two under double occupancy at no cost.

4.12.2 A low berth is 0.5 tons and Cr50000, 1 power per 10 berths or part. An emergency low berth is 1 ton, MCr1, 1 power, and holds four.

4.12.4 **A berth is anywhere a person lives for the voyage, however it was bought.** The standard staterooms of 4.12.1 are only some of them: a high or luxury stateroom, an acceleration bench or seat, barracks by the ton and cabin space at a ton and a half each accommodate somebody too, and all are bought among the optional systems of 4.11. The check of 6.2 counts them all. A brig holds six and a medical bay three, but neither is where anyone sleeps, so neither counts.

4.12.3 Common areas cost MCr0.1 per ton. The book suggests a quarter of stateroom tonnage and the sheet notes when there is less (6.4).

### 4.13 Allocate cargo and finalise (page 26)

4.13.1 Cargo is whatever tonnage is left. Negative cargo is an error (6.1).

4.13.2 The **total** is the sum of every cost line. A standard design pays 90% of it; a new design pays 101%, the extra being the architect (page 9). Fuel costs nothing and ammunition is not yet priced, so the exclusion the book makes for them has nothing to bite on.

4.13.3 Maintenance is the purchase cost divided by 12,000, per month, rounded up to the credit. The Scout's MCr36.9405 gives Cr3079.

4.13.4 Construction takes one day per MCr of total cost, times 0.9 at TL12, 0.8 at 13, 0.7 at 14, 0.6 at 15, 0.5 at 16 and above.

### 4.14 Things the sequence does not ask for but the sheet reports

4.14.1 Tons used is the sum of every tons line; cargo is hull tons (or usable tons, 4.1.3.1) less that.

4.14.2 Airlocks: one per full 100 tons at no cost, none for a ship with a cockpit or under 100 tons.

4.14.3 Hardpoints used against available (4.9.1).

### 4.15 Customising ships (pages 71-73)

4.15.1 A component may be built above or below its own Tech Level. The **grade** chosen shifts the Tech Level it needs, alters its tonnage and cost, and grants a number of Advantage or Disadvantage slots:

| Grade | TL | Tonnage | Cost | Slots |
|---|---|---|---|---|
| Early Prototype | −2 | +100% | +1000% | 2 disadvantages |
| Prototype | −1 | 0 | +500% | 1 disadvantage |
| Budget | 0 | 0 | −25% | 1 disadvantage |
| Advanced | +1 | 0 | +10% | 1 advantage |
| Very Advanced | +2 | 0 | +25% | 2 advantages |
| High Technology | +3 | 0 | +50% | 3 advantages |

4.15.2 A component takes Advantages or Disadvantages, never both, and must fill its grade's slots exactly. Most traits take one slot; Increased Power, Stealth Jump, Orbital Range, Accurate, Very High Yield, Intense Focus and Long Range take two. A trait belongs to one category of component and cannot be moved to another. Size Reduction and the weapon Energy Inefficient cannot go on a turret weapon. Traits whose effect is not a number the sheet carries, such as Early Jump or Accurate, are reported as notes so the designer can see what was bought.

4.15.3 Three points of arithmetic, each easy to get wrong, and all three confirmed by the Close Escort on page 182:

- Alterations are **additive**. Two of +10% make +20%, not +21%.
- A price is reckoned on the **original size**, not the modified one (page 72). The Close Escort's manoeuvre drive is 21 tons grown to 26.25 by Increased Size, and priced as 21: `21 × MCr2 × 0.75 = MCr31.5`, exactly as printed.
- A power plant's **output** follows the original size and its **fuel** follows the size installed. The same ship has 38 tons of plant making Power 570 while occupying 47.5, and tanks fuel as 47.5 tons of plant, which is what makes its printed 130 tons of fuel come out right.

4.15.4 **Refits** (page 73) are priced against the system going in, at 1.5 times its cost for a major refit or 1.1 for a minor one, or against the system coming out when nothing replaces it, at 0.5 or 0.1. Major covers the power plant, the drives, spinal mounts and launch facilities; minor covers everything else. A refit takes a quarter or a tenth of the time the whole ship would take to build. Armour and anything integral to the hull cannot be changed at all. This is an operation on a finished ship rather than a step of the sequence, so the engine offers it as a function and the sheet does not carry it.

### 4.16 Space stations (pages 65-70)

4.16.1 A design marked as a **station** is worked out as a ship is, clause for clause, except where this section says otherwise. A design without the mark is a ship, and nothing here touches it. A station may have any configuration but streamlined, and a non-gravity hull (4.1.3) of any size.

4.16.2 Its only manoeuvre drive is **Thrust 0**, to hold its orbit: 0.25% of the hull at MCr1 per ton, where a ship's is 0.5% at MCr2. One without it needs a tug, and the sheet notes so. More thrust than that is a warning.

4.16.2.1 Its power is a tenth of the hull tonnage, as the chapter prints. The rule for ships it points back to makes Thrust 0 a quarter of that (4.4.2). The chapter on stations is taken to be the authority on stations. See 9.2.4.

4.16.3 A **control centre** stands where a bridge would, at MCr0.1 per 100 tons of station or part, and is sized by the station:

| Station tons, up to | 500 | 5,000 | 20,000 | 100,000 | 2,500,000 | over |
|---|---|---|---|---|---|---|
| Control centre tons | 10 | 20 | 40 | 60 | 80 | 100 |

4.16.3.1 A **command and control centre** is the military kind: the same room at twice the price. The choices of 4.6 otherwise apply, but there is no cockpit.

4.16.4 There is a free airlock to every full 500 tons, not 100. Common areas are suggested at half the tonnage of everything lived in, residential zones included.

4.16.5 The crew table is the station's own. It has no pilot, astrogator or steward, so pilots are those of the small craft aboard. Maintenance counts the small craft's tons with the station's. The rest is as 4.10.

4.16.5.1 **General crew**, at Cr1000 a month, work whatever the station is fitted with, by the tons one person looks after (4.16.6). Each system is rounded up on its own.

4.16.5.2 A commercial station keeps one crew to each weapon and screen, a military one three, with a person for every 100 tons of spinal mount in either case. A crew is taken as the military column of the ship's table has it for bays, and as one person for a turret, barbette or screen.

4.16.6 What a station may be fitted with stands among the optional systems, in a group of its own. A ship may be fitted with the same, and the sheet then notes that the Referee has to agree.

| System | TL | MCr per ton | Power | Tons per crew | Gives |
|---|---|---|---|---|---|
| Residential zone, low | | 0.05 | 1 per 100 tons | | a home to every 2 tons |
| Residential zone, medium | | 0.1 | 2 per 100 tons | | a home to every 4 tons |
| Residential zone, high | | 0.25 | 3 per 100 tons | | a home to every 6 tons |
| Residential zone, luxury | | 0.75 | 5 per 100 tons | | a home to every 10 tons |
| Commercial zone | | 0.2 | 1 per 200 tons | | |
| Docking facility | | 0.25 | | 100 | a ton of ship to every 3 tons |
| Fuel refinery | 7 | 0.1 | 2 per ton | 50 | 10 tons a day per ton |
| Fuel refinery | 10 | 1 | 1 per ton | 100 | 12 tons a day per ton |
| Fuel refinery | 13 | 0.5 | 1 per ton | 500 | 15 tons a day per ton |
| Refined fuel tank | | 0.05 | | | a ton per ton |
| Manufacturing, basic | 7 | 0.2 | 1 per ton | 5 | a ton a day per 10 tons |
| Manufacturing, advanced | 10 | 0.4 | 2 per ton | 2 | a ton a day per 25 tons |
| Manufacturing, specialist | 9 | 1 | 2 per ton | 3 | a ton a day per 50 tons |
| Manufacturing, agricultural | 8 | 0.5 | 1 per ton | 10 | a ton a day per 20 tons |
| Mineral refinery | 7 | 0.5 | 5 per ton | 10 | 0.5 tons a day per ton |
| Mineral refinery | 10 | 1 | 2 per ton | 20 | 1 ton a day per ton |
| Mineral refinery | 13 | 2 | 1 per ton | 50 | 2 tons a day per ton |
| Smelter | | 0.5 | 1 per ton | | 0.1 tons a day per ton, from twice that of ore |
| Shipyard | | 0.5 | 1 per ton | 10 | a ton of ship to every 2 tons |
| Shipyard for jump ships | | 0.75 | 1 per ton | 10 | the same |

A **deep-space communications relay** is 500 tons and MCr50 at TL10, 250 and MCr100 at TL12, 150 and MCr150 at TL13.

4.16.7 The sheet of a station adds a panel: the ships it docks outside, which is twice its own tonnage and comes with the hull; those it docks and builds inside, and to what jump at the design's Tech Level; its residents; what it makes in a day; and the best class of **starport** its facilities are fit for, with what the next one wants. The classes are the least figures of the Starports table:

| Class | Sensors | Docking | Refined fuel a day | Commercial | Residential | Shipyard | Berthing |
|---|---|---|---|---|---|---|---|
| A | improved | 100,000 | 2,500 | 25,000 | 10,000 | 25,000 | 1D x Cr1000 |
| B | civilian | 50,000 | 1,000 | 5,000 | 2,500 | 10,000 | 1D x Cr500 |
| C | civilian | 20,000 | | 100 | 100 | 200 | 1D x Cr100 |
| D | basic | 400 | | 100 | | | 1D x Cr10 |

4.16.7.1 Left off the sheet, because they turn on where the station is rather than what it is: the quarter more that a plant turns out in a system with the right trade code, the split of a mineral refinery's ore by kind, and life support at less than full occupancy.

## 5. The sheet

5.1 The sheet lists lines in the book's order and with the book's section labels, so it can be laid beside a page of *Spacecraft of the Third Imperium* and read across: Hull, Armour, M-Drive, J-Drive, Power Plant, Fuel Tanks, Bridge, Computer, Sensors, Weapons, Craft, Systems, Staterooms, Software, Common Areas, Cargo.

5.2 Each line has a label, tons or none, cost or none, and power where the component draws any.

5.2.1 **Every draw is shown against the component that causes it.** Basic ship systems are what the hull itself costs to run, so they stand on the hull's line; the manoeuvre and jump drives carry their own. The power column then adds up to the whole of what the ship asks for, and a reader can see where it went without holding two lists in their head. The power panel remains, because it is the one that separates what runs all the time from what only runs during a jump.

5.2.2 **Every line has a key** saying which part of the design it is. Keys come from the design's structure, never from the label, because labels carry figures: "Thrust 6" and "Thrust 5" are both `manoeuvre`. A line from a list in the design carries its place in that list, so the third weapon line is `weapon:2` and the first craft is `craft:0`, with its berth at `craft:0:berth`. The other keys are `hull`, `hullOption:` and the option, `stealth`, `armour`, `reaction`, `jump`, `highBurn`, `powerPlant`, `fuel`, `bridge`, `computer`, `sensors`, `capacitors`, `ordnance:`, `system:` (with `:coating` and `:panels` for solar), `staterooms`, `lowBerths`, `emergencyLowBerths`, `software:`, `commonAreas` and `cargo`. No two lines of a sheet share a key. Nothing in the sheet reads them; they exist so that something laid out against the design, a floor plan, can remember which part is which after the figures change. Removing a line from the middle of a list renumbers the lines after it, and a floor plan has to live with that.

5.2.3 A line that stands for several identical things says how many, as its **count**: ten staterooms, five triple turrets, twenty-four hangars. A line for one thing has no count.

5.3 Totals: tons used, cargo, total cost, purchase cost, maintenance, construction days, hull points, airlocks, hardpoints.

5.4 Power: the available figure and the list of requirements of 4.4.2.

5.5 Fuel: jump, plant, reaction, extra, total.

5.6 Crew: each role with its count and monthly salary, the total crew, and the monthly wage bill. The passengers the ship is meant to carry are named under it. They are not crew, but they are the reason some of the crew is there, and a figure typed into the design should be echoed back somewhere rather than only felt through a steward appearing.

5.7 Problems, section 6, in the order the sequence would have met them.

## 6. Problems

6.1 An **error** is a design the rules do not allow: tonnage over the hull, a jump drive on a hull under 100 tons, a component above the design TL, armour over its maximum, a military hull or command bridge on a ship too small for it, a cockpit on a ship too large, more mounts than hardpoints, a plant that cannot jump feeding a jump drive, reflec with stealth, Jump Control the computer cannot run.

6.2 A **warning** is a design that will work badly: fewer stateroom berths than crew, software over total processing, power short of basic systems plus manoeuvre drive plus everything else that runs in combat.

6.3 Power short of the jump drive on top of all that is a **note**, since the book calls running everything at once good practice rather than a requirement (page 18).

6.2.1 Low passengers travel frozen, so the low berths have to be there for them. An emergency low berth counts, holding four. The stateroom check is for those awake: the crew, the high passengers and the middle ones.

6.2.2 **A small craft is not checked for staterooms.** Nobody lives aboard a fighter, a launch or a shuttle: its crew and anyone it carries sleep aboard the ship that carries it, or wherever it is going. None of the book's small craft has a stateroom. The line is the one 2.2 draws, under 100 tons with no jump drive, and not the crew table's, which takes in a 100-ton hull: a 100-ton yacht is somewhere people live, and is checked. Low passengers are checked on anything.

6.4 Other notes: a smaller bridge's DM−1, common areas under a quarter of stateroom tonnage, a jump drive raised to its 10-ton minimum.

6.5 The sheet is always produced, problems and all. A design is never refused.

## 7. Fixtures

7.1 Each fixture is a design in `src/fixtures/` and a test that its sheet matches the book line by line: every tons and cost figure, the totals, hull points, crew and power requirements.

7.2 **Scout/Courier, Type S** (page 161). TL12, 100 tons streamlined, crystaliron 4, thrust 2, jump 2, 4 tons of TL12 fusion for power 60 and 12 weeks of fuel, 10-ton bridge, Computer/5bis, military sensors, empty double turret, a 4-ton air/raft in its 5-ton docking space (110% of the craft, rounded up), 2-ton fuel processor, scoops, ten probe drones, workshop, four staterooms, Jump Control/2; 11 tons of cargo. Total MCr41.045, standard design MCr36.9405, Cr3079 a month, hull 40. Crew pilot, astrogator, engineer.

7.3 **Free Trader, Type A** (page 172). TL12, 200 tons streamlined, crystaliron 2, thrust 1, jump 1, 5 tons of TL12 fusion for power 75 and 4 weeks, 10-ton bridge, Computer/5, civilian sensors, 1-ton fuel processor, scoops, cargo crane, ten staterooms, twenty low berths, 10 tons of common area, Jump Control/1; 80 tons of cargo. Total MCr51.38, standard MCr46.242, Cr3854 a month, hull 80. Crew pilot, astrogator, engineer, steward, with six high and twenty low passengers declared.

7.3.1 Core prints the same ship with 11 tons of common area and a medic. High Guard is the authority here and the fixture follows it.

7.3.2 **The Free Trader's tonnage does not balance and the fixture does not pretend it does.** Its components come to 119 tons against a 200-ton hull, so cargo is 81; the sheet prints 80. Every cost on the sheet is right, and they total to the printed MCr51.38, so the slip is in the tonnage column alone. Core prints the same ship with 11 tons of common area and 81 tons of cargo, which comes to 201. Neither printing adds up, and they miss in opposite directions. The engine computes 81 and the test asserts 81, with the printed 80 named as the erratum it is. The Scout, by contrast, reconciles exactly: 89 tons of components, 11 of cargo, and MCr41.045 to the credit.

7.4 **Patrol Corvette, Type T** (page 188). The warship, and the proof of the weapons chapter. TL12, 400 tons streamlined, crystaliron 4, thrust 4, jump 3, 20 tons of TL12 fusion for power 300 and 4 weeks, 20-ton bridge, Computer/15, military sensors, four triple turrets, three pulse lasers each in two of them and three missile racks each in the other two, a ship's boat and a G/carrier each in its own docking space, 4-ton fuel processor, scoops, twelve staterooms, four low berths, 10 tons of common area, Jump Control/3 with Evade and Fire Control; 43 tons of cargo. Total MCr198.26, standard design MCr178.434, Cr14870 a month, hull 160. Its weapons draw the 28 power the book prints, which is the figure that proves the turret rules.

7.4.1 The book's crew list is not the Crew Requirements table's output and does not claim to be. It adds a medic and eight marines that no rule in the design sequence generates, and lists one pilot where the table asks for two, a carried small craft adding the second. The Subsidised Merchant on page 190 says outright what is going on: "the pilot also operates the launch". The sheets print a practical minimum crew. The fixture tests the table.

7.5 **Destroyer Escort, Chrysanthemum class** (page 208). The capital ship. TL15, 1,000 tons close structure and reinforced, bonded superdense 2, thrust 6, jump 4, 64 tons of TL15 fusion for power 1,280 and 8 weeks, a holographic bridge, Computer/35fib, advanced sensors, a fusion barbette and two particle barbettes, two triple turrets of missile racks and five of sandcasters, 384 missiles and 640 canisters, a pinnace in a docking space, fuel processor, scoops, two armouries, a medical bay, repair drones, twenty-four staterooms at double occupancy, 24 tons of common area, and software up to Fire Control/2; 32 tons of cargo. Total MCr621.78, standard design MCr559.602, Cr46634 a month, hull 440.

7.5.1 Three rules earn their keep on this one ship. Its seven engineers come out of 229 tons of machinery only under the rounding of 4.10.2.1. Its twenty gunners are two apiece for three barbettes and seven turrets. Its 414 tons of fuel need the power plant's monthly round-up applied twice, for eight weeks.

7.5.2 As with the Corvette, the printed crew list is not the table's output. It gives three pilots where the table gives four, the pinnace adding one; a medic the table does not call for; and seven administrators where the table gives one. Its own officer count contradicts the seven, since three officers at one per full ten crew only works if the administrators number one.

7.5.3 The book prints twenty-four standard staterooms for a crew of thirty-nine, which only works two to a room. Page 25 calls double occupancy common on military ships and charges nothing for it. The fixture records the choice the sheet leaves unsaid.

7.6 Next in line: Launch and Ship's Boat (cockpits, small craft crew), Far Trader (page 170), Subsidised Merchant (190). The Close Escort of page 182 stays out until 9.2.3 is understood.

## 8. Saving

8.1 A design saves as its JSON, under the extension `.ship`, with a `version` field naming the spec version it was written under. Nothing from the sheet is saved, because a sheet is one pure call away from the design and storing one would only create something that could disagree with the book.

8.2 Loading a design written under an older version applies whatever migration that version needs and says so. There are none yet.

8.3 The File System Access API is used where the browser has it, so a second Save rewrites the file the first one wrote. Where it is missing the same JSON goes out as an ordinary download and comes back through an ordinary file input, and every save is a new file.

8.4 Anything that is not an object carrying a hull and a power plant is refused. Those two are the only fields every design has.

8.5 The Open picker accepts `.json` as well as `.ship`, because designs saved before the extension changed are still designs.

8.6 A save that succeeds says so. The place the design was written to is named where the state is shown, and a plain confirmation appears beside it for a few seconds: a save that goes out as a download has no filename to show afterwards, so without one there is nothing to tell a save from a dismissed picker.

8.7 A design's floor plan (3.5) goes out and comes back with it untouched. Loading does not check it; the floor plan does that for itself when it is opened.

8.8 **The ship in hand is kept by the browser**, on the machine and nowhere else, because a phone drops a page it has not shown for a while. The same tab, loaded again, comes back to the ship as it was, on the screen it was on. A ship with changes not saved is also there for a new tab, under Carry on, until it is saved or given up for another; of two such ships in two tabs, the one changed last is offered. The file it came from is not remembered, so the next Save asks for one. A browser that keeps nothing loses only this.

## 9. Open questions

9.1 Additional hull types (double hull, hamster cage, breakaway) need per-section designs or spun-fraction inputs. Deferred until a standard ship needs one.

9.2 Exotic technology (pages 80-85) is the chapter still untouched.

9.2.4 A station's drive draws a tenth of its hull in Power as printed (4.16.2.1), four times what the rule it refers to would give. If that is a slip, `STATION_DRIVE` in `src/rules/station.ts` is the one figure to change.

9.2.5 The TL10 fuel refinery is printed at ten times the price of the TL7 one and twice that of the TL13. Transcribed as printed and worth a second look.

9.2.3 **The Close Escort's jump drive does not reconcile and the others do.** Its manoeuvre drive and power plant both fall out of the customising rules to the ton and the credit. Its jump drive is 55 tons, which is right, at MCr60, where 55 tons at MCr1.5 less a quarter for Budget is MCr61.875. No combination of the printed modifiers reaches 60. Left as the book has it, and not made a fixture.

9.2.1 The Ion torpedo is printed with the Smart trait where its damage is Special and the Ion missile beside it carries the Ion trait. Transcribed as printed and worth a second look.

9.2.2 The Repulsor Bay's Tech Level falls as the bay grows, 15 then 14 then 13, where every other bay weapon holds steady or rises. Transcribed as printed.

9.3 Whether to round armour tonnage. The book does not and the fixtures come out whole anyway.

9.4 Whether the architect's 1% belongs on the sheet of a new design by default. The book charges it; the sheets in the book are all standard designs and never show it.

## 10. The interface

10.1 The design is edited on the left and the sheet is drawn on the right, and the sheet is redrawn on every change. There is no state beyond the design itself, the file it was last written to, and the copy kept against losing the page (8.8).

10.2 The editing sections follow the checklist on page 10 in the order the book gives it, so a designer working from the book and a designer working from this screen are doing the same thing in the same order.

10.3 Every list of choices is built from the rules data rather than written out again, so a figure corrected in `src/rules` reaches the screen without anyone remembering to change it twice.

10.3.1 **A station** is begun from its own button, or by ticking Space station under The ship. Ticking it changes what a station cannot have: a streamlined hull becomes a dispersed structure, a cockpit a control centre, and the drive Thrust 0. The station's systems then head the list of systems.

10.4 The book's four reproduced ships are offered to open, because the fastest way to understand the sequence is to take a ship apart that is known to be right.

10.5 Printing gives the sheet the page and drops everything else. The notes box prints as its text, with its frame gone and an empty one left out entirely.

10.5.1 The notes are typed on the sheet, under the ship's name where the book puts its own prose. The box grows to hold what is in it, so printing gets all of it rather than the first few lines, and it commits on leaving rather than on every keystroke, so the sheet beneath is never redrawn under the cursor.

10.6 Changing a value redraws the sheet and leaves the form standing, so the scroll position and whatever has focus survive. Only a change that adds or removes a control, such as choosing an armour type where there was none, draws the form again, and even then the scroll position is put back.

10.6.1 Because the form outlives most changes, no handler may close over the design it was drawn from. One that did would write back a snapshot taken before the last few edits and silently undo them. Every handler reads the live design at the moment it fires.

10.6.2 A number is taken as its box is left, which is when something else is pressed. A redraw of the form then waits until that press, or Tab, is over, so the press is not lost with the control it was on, and the cursor goes back to the same control in the new form. The page stays where it was scrolled to.

10.6.3 **On a phone**, or a tablet, the form is the width of the screen with the sheet under it, and the page scrolls as one. Controls are of a size for a finger.

10.7 A component's tons, cost and power stand on one row of the sheet, with bandwidth in a column of its own that appears only when something aboard uses it.

10.8 The sheet is as wide as its widest row and no wider, and the form gets the rest. Space the sheet has no use for is space the form wanted.

10.9 **Every step folds, and says what is in it when folded.** A ship has fifteen sections and most sessions touch three of them; left open they were eleven screens of scrolling. Shut, each heading carries a précis of its own contents, so the whole design reads as fifteen lines and the shape of a ship can be taken in without opening anything. One control in the bar opens or shuts them all.

10.9.1 The open steps are read from the page itself whenever the form is rebuilt. A `details` element fires its toggle asynchronously, so a rebuild in the same tick as a click would rebuild from a record that had not heard about the click, and shut the step the designer had just opened.

10.9.2 Within a step the fields sit in a grid whose columns size themselves to their widest member, each field rendering as `display: contents` so its name lands in one column and its control in the next. The names line up and the controls line up, and nothing is stretched to a width it has no use for: a Tech Level is not made as wide as a ship's name. A hint is the control's tooltip, because a screen with forty fields cannot afford a sentence under each.

10.9.3 A mounting offers exactly as many weapon choices as it has room for: one for a single turret, three for a triple. Asking for three pulse lasers by typing 3 into one of nine numbered boxes, one per weapon in the book, was the wrong shape for the question. Shrinking a mount discards what the larger one held and cannot fit.

10.9.4 A list row puts its controls on one line, each no wider than what it holds, wrapping only where the panel is too narrow. The grid a step is laid out on therefore ends in a flexible column: without it the grid is only as wide as its own fields, and a list editor spanning it has no room to lay a row out on.

10.9.6 **The optional systems are one list under the book's own headings**, not two questions. Asking first how the rules happened to price a thing and only then which thing is bookkeeping rather than a question a designer has, and it buried fuel scoops behind a dropdown called "Sold by". Every entry therefore carries the heading it sits under in the chapter, beside the page it came from, and the list is built from the tables themselves.

10.9.7 A figure on a summary panel is spaced from its unit, separated at the thousand, and carries no more than two decimals. Where two decimals is not the whole of it, as with a purchase price of MCr559.602, the exact figure is the tooltip and the line is marked as standing for more than it shows. The component table is not treated this way: it is the sheet proper and has to match what the book prints, down to a computer at MCr0.045.

10.9.5 The steps run in the book's order with two placed where their numbers say they belong: software beside the computer that runs it, and carried craft after the optional systems that berth them. A hull is a round number of tons, so its spinner moves in hundreds while any figure may still be typed.

10.10 The computer's Processing stands in the bandwidth column, where the software spends it, and the software's own demand is totalled under the last of it. That total is a sum of the column and nothing more: Jump Control is weighed against the computer on its own under 4.7.5, so it is the totals panel that says whether the computer can run any of it.
