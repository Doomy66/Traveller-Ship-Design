# Ship catalogue sources

These designs come from Mainline's `ships/` folder. They were built there with a copy of this designer's engine, and are the same `.ship` files the application saves. The one exception is the Core Rulebook's Seeker, built here from page 192 of the book.

Every design is built under Mongoose *High Guard Update 2022*, and `catalogue.test.ts` checks that each one opens with no errors. The published figures set the tonnage, drives, armament and role. The rest (power plant, fuel, bridge, computer, sensors, staterooms, cargo) is filled in to make a legal HG2022 design. Cargo is whatever tonnage is left over, so it often differs from the source. The crew is what the HG2022 crew table gives, which can be well above the source's figure on heavily armed ships. Where a source carries marines or troops, barracks or double-occupancy staterooms are added for them.

The four High Guard ships that reproduce their printed sheets exactly (the Scout/Courier, the Free Trader, the Patrol Corvette and the Destroyer Escort) are not here. They are the tested fixtures in `src/fixtures/`.

The descriptions in each design's notes are summaries written for the catalogue, not text from the sources.

## Changed on the way in

Two things were changed when the files were copied from Mainline. Neither moves a ton.

- **Repeated craft became one line.** The Arakoine's hundred fighters were a hundred craft lines, and the Azhanti's sixty were sixty. Identical craft are now one line with a number (ShipSpec 4.11.3.1). Tonnage, price and crew are exactly what they were.
- **Craft priced from another design's sheet now use its full price.** Mainline priced a carried Kia, Rampart, modular cutter, pinnace or ship's boat at that design's standard design price. The carrying ship's own discount then took 10% off again (ShipSpec 4.11.3.2). Those craft now cost the design's total: Kia Heavy Fighter MCr36.185, Rampart Light Fighter MCr14.108, Modular Cutter MCr18.19, Pinnace MCr15.66, Ship's Boat MCr11.59, Snub MCr6.66. Craft at a printed or assumed price are unchanged.

## Firmpoints corrected

A firmpoint holds one weapon, and only one firmpoint on a ship may be upgraded to a single turret (High Guard page 18). The designer did not check either until 2026-10-15, and four small craft broke the rule:

- **Snub** and **Snub 2**, 20 tons and one firmpoint, carried two and three weapons in one fixed mount. Each keeps the missile rack, since a firmpoint cuts a beam weapon to Close range and leaves a missile its reach. Snub MCr6.66, Snub 2 MCr14.16.
- **Wasp Heavy Fighter**, 40 tons and two firmpoints, carried three pulse lasers and three missile racks. It keeps one of each, one to a firmpoint. MCr24.3, before the refit below.
- **Kia Heavy Fighter** had two single turrets. Its missile rack is now in a fixed mount. MCr36.185.

The carriers that buy them are repriced to match: the Hyperion's snubs, the Tern's Wasps and the Arakoine's heavy fighters.

## Sources

| Ship | File | Source | Original edition | Liberties taken |
|---|---|---|---|---|
| Rampart Light Fighter | Rampart-Light-Fighter.ship | https://wiki.travellerrpg.com/Rampart_class_Light_Fighter | Classic (High Guard) | The source lists no weapons; one fixed pulse laser added. |
| Kia Heavy Fighter | Kia-Heavy-Fighter.ship | https://wiki.travellerrpg.com/Kia_class_Heavy_Fighter | Classic (FASA ACS vol. 1) | The source mentions a fusion gun and missiles; set as the fusion gun in a single turret and the missile rack in a fixed mount on its two firmpoints, since only one firmpoint may be upgraded to a turret. Armour 12 stands in for "heavily armoured". |
| Ship's Boat | Ships-Boat.ship | https://wiki.travellerrpg.com/Ship%27s_Boat | Classic | TL raised from 9 to 12 because Thrust 6 needs TL12 under HG2022. Acceleration seats added for passengers. |
| Pinnace | Pinnace.ship | https://wiki.travellerrpg.com/Pinnace | Classic | TL raised from 9 to 11 because Thrust 5 needs TL11. One pulse laser turret, as the source typically fits. |
| Modular Cutter | Modular-Cutter.ship | https://wiki.travellerrpg.com/Modular_Cutter | Classic | The 30-ton module is modelled as a 60% modular hull, with the module bay counted in cargo. |
| Dragon System Defence Boat | Dragon-System-Defence-Boat.ship | Mongoose Traveller High Guard Update 2022, p.193 | Mongoose 2e | Close: TL13, 400 t, Thrust 7, crystaliron 13, 2 particle barbettes, small missile bay, point defence laser Type II, 480 missiles. The book shrinks the missile bay by customisation; built here at full size, and Intellect left out for want of bandwidth. |
| Flare Gunboat | Flare-Gunboat.ship | https://wiki.travellerrpg.com/Flare_class_Gunboat | Fan design (Classic High Guard) | TL raised from 10 to 12 because Thrust 6 and plasma guns need it. Armour raised from 1 to 8. |
| Express Boat | Express-Boat.ship | https://wiki.travellerrpg.com/Type_X_class_Express_Boat | Classic (Traders and Gunboats) | Given a small fusion plant (HG2022 needs one to jump). 3 staterooms because HG2022 crews it with 3. |
| Far Trader | Far-Trader.ship | https://wiki.travellerrpg.com/Type_A2_class_Far_Trader | Classic / Mongoose | Built at TL12. One double turret (pulse laser and sandcaster) on a hardpoint the source leaves empty. |
| Subsidised Merchant | Subsidised-Merchant.ship | https://wiki.travellerrpg.com/Type_R_class_Subsidized_Merchant | Classic / T5 | Built at TL12. Two double turrets on hardpoints the source leaves empty. |
| Subsidised Liner | Subsidised-Liner.ship | https://wiki.travellerrpg.com/Type_M_class_Subsidized_Liner | Classic / T5 | Built at TL12. Close translation otherwise; unarmed as in the source. |
| Yacht | Yacht.ship | https://wiki.travellerrpg.com/Type_Y_class_Yacht | Classic (FASA ACS vol. 2) | Kept at the source's TL9. The owner's suite is one luxury stateroom. Extra fuel for a second jump. |
| Safari Ship | Safari-Ship.ship | https://wiki.travellerrpg.com/Type_K_class_Safari_Ship | Classic | Built at TL11. The double turret the source leaves empty gets a pulse laser and a sandcaster. Capture tanks are a custom 14-ton system. |
| Seeker Mining Ship (Core) | Seeker-Mining-Ship-Core.ship | Traveller Core Rulebook 2022, page 192 | Mongoose 2e | Built as printed: five mining drones, an empty double turret, military sensors. Prices to the printed MCr33.8355. High Guard 2022 makes crystaliron armour 4 six tons where the Core printed five, so the cargo is 25 tons, not 26. |
| Seeker Mining Ship | Seeker-Mining-Ship.ship | https://wiki.travellerrpg.com/Type_J_class_Seeker | Classic / T5 | Built at TL11 (lowest TL with jump-2). The mining laser is a laser drill, sharing a double turret with a sandcaster. |
| Laboratory Ship | Laboratory-Ship.ship | https://wiki.travellerrpg.com/Type_L_class_Laboratory_Ship | Classic | Dispersed structure hull, as in HG2022. Close translation otherwise. |
| Mercenary Cruiser | Mercenary-Cruiser.ship | https://wiki.travellerrpg.com/Type_C_class_Mercenary_Cruiser | Classic | The source has 8 bare hardpoints; 4 get a double turret (beam laser and sandcaster). The ATVs ride inside the cutter modules and are not listed. |
| Corsair | Corsair.ship | https://wiki.travellerrpg.com/Type_P_class_Corsair | Classic (T5 wiki figures) | Uses the original 400-ton hull rather than T5's 440, at TL12. The four beam lasers go in 4 double turrets, each also carrying a sandcaster. Boarding pinnace, breaching tube and brig added. |
| Type CT Cargo Carrier | Type-CT-Cargo-Carrier.ship | https://wiki.travellerrpg.com/Type_CT_class_Cargo_Carrier | Classic (The Traveller Adventure, p. 140) | Built at TL12 as the source. The source's close-structure hull with fins is taken as streamlined. The page disagrees with itself on staterooms (20 or 17), low berths (11 or 10), crew (11 or 10) and cargo (409 or 417 t): built with 11 low berths and 23 staterooms, one for each of the 11 crew HG2022 asks for and the 12 passengers. Hold 428 t. Fuel 301.5 t against the source's 330, HG2022's plant burning less. Made for TravellerOne, whose traffic's 1,000-ton cargo haulers fight as her. |
| Leviathan Merchant Cruiser | Leviathan-Merchant-Cruiser.ship | https://wiki.travellerrpg.com/Leviathan_class_Merchant_Cruiser | Classic | Close translation. HG2022's smaller drives leave about 370 tons of cargo against the source's 70. |
| Hydrogen Fleet Tanker | Hydrogen-Fleet-Tanker.ship | https://wiki.travellerrpg.com/Hydrogen_class_Fleet_Fuel_Tanker | Fan design (Classic High Guard) | Kept at TL9. Cargo fuel is extra fuel tankage (about 3,300 tons in all). UNREP system added. HG2022 wants a gunner per turret, so it has more crew than the source. |
| Donosev Survey Scout | Donosev-Survey-Scout.ship | https://wiki.travellerrpg.com/Donosev_class_Survey_Scout | Classic (Fighting Ships) | The spare cutter module is a custom 30-ton system. Survey sensors (shallow penetration, mineral, life scanner, probe drones) stand in for the source's unspecified survey fit. |
| Gazelle Close Escort | Gazelle-Close-Escort.ship | https://wiki.travellerrpg.com/Gazelle_class_Close_Escort | Classic / Mongoose HG2022 | Follows the HG2022 400-ton layout (Thrust 5 sized for 420 tons, jump-5 drive fuelled for jump-3, budget plant and drive), with CT's 2 particle barbettes and 2 triple beam laser turrets. The drop tank itself is a custom zero-ton line because it hangs outside the hull. |
| Kinunir Battle Cruiser | Kinunir-Battle-Cruiser.ship | https://wiki.travellerrpg.com/Kinunir_class_Battle_Cruiser | Classic | The CT 35-ton pinnace becomes the standard 40-ton one. "Dual lasers" become double beam laser turrets. Nuclear damper and black globe kept. |
| Broadsword Mercenary Cruiser | Broadsword-Mercenary-Cruiser.ship | https://wiki.travellerrpg.com/Broadsword_class_Mercenary_Cruiser | Classic | Close translation. A sphere hull (the source's spheroid, unstreamlined). Berths for a 20-strong mercenary platoon. |
| Musuna Frigate | Musuna-Frigate.ship | https://wiki.travellerrpg.com/Musuna_class_Frigate | Fan design (Classic High Guard) | Kept at TL11. The missile bay is a medium bay. Drop tanks replaced by internal fuel for a second jump-2. 162 marines in barracks. |
| Hyperion Escort Carrier | Hyperion-Escort-Carrier.ship | https://wiki.travellerrpg.com/Hyperion_class_Escort_Carrier | Fan design (Classic High Guard) | Kept at TL9, so the beam laser turrets become pulse lasers (HG2022 puts beam lasers at TL10). The ten 20-ton snub fighters are this catalogue's Snub. |
| Shibash Light Cruiser | Shibash-Light-Cruiser.ship | https://wiki.travellerrpg.com/Shibash_class_Light_Cruiser | GURPS Traveller: Interstellar Wars | Kept at TL11, so the weapons are swapped for ones HG2022 allows there: 2 small particle bays for the 100-ton particle bay, 2 plasma barbettes for the plasma bay, a Type I point defence laser for the repulsor. Extra fuel for a second jump. |
| Gionetti Light Cruiser | Gionetti-Light-Cruiser.ship | https://wiki.travellerrpg.com/Gionetti_class_Light_Cruiser | Classic (Fighting Ships) | The meson spinal mount takes 60 of the 300 hardpoints, so the 200 triple missile turrets become 150 turrets plus 5 small missile bays. The 100-ton repulsor is a medium repulsor bay. No armour, as in the source. |
| Arakoine Strike Cruiser | Arakoine-Strike-Cruiser.ship | https://wiki.travellerrpg.com/Arakoine_class_Strike_Cruiser | Classic (Fighting Ships) | Military hull and bonded superdense armour 6 (the source gives none). The 100 heavy fighters are priced as this catalogue's Kia heavy fighter. Two launch tubes. |
| Azhanti High Lightning Frigate | Azhanti-High-Lightning-Frigate.ship | https://wiki.travellerrpg.com/Lightning_class_Frontier_Cruiser | Classic (AHL / Supplement 5) | Built at TL14, so no black globe (HG2022 TL15). Meson spinal mount at one multiple (the CT factor-N mount would not fit alongside full jump-5 fuel). The four 400-ton fuel shuttles are carried at an assumed MCr90 each. 150 marines in barracks. |
| Farstrider Scout | Farstrider-Scout.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: a 400-ton TL15 exploration vessel, jump 4 with a parsec of fuel in hand and thrust 3, with advanced sensors, a life scanner, a mineral detection suite, twenty advanced probe drones, laboratories, a medical bay and a workshop. Its two-deck floor plan comes with it. |
| FOO3 | FOO3.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: a 300-ton TL16 special-operations ship. Its three-deck floor plan comes with it. |
| Maul-class Bombardment Ship | Maul-class-Bombardment-Ship.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: 2,000 tons, orbital strike mass driver and meson bays for bombardment. Its four-deck floor plan comes with it. |
| Mithgiladan Trader | Mithgiladan-Trader.ship | Steve Burrows, made in the Traveller Ship Designer; name suggested by Mithgiladan Herald | Mongoose 2e | Own design: this catalogue's Far Trader, fitting for fitting, on a new one-deck floor plan with slanted walls, at 45 degrees and two to one. |
| Roam Pod | Roam-Pod.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: a 50-ton private runabout. Its floor plan comes with it. |
| Rockhound Prospector | Rockhound-Prospector.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: a 200-ton TL12 jump-2 belt prospector for TravellerOne's mining, with improved sensors, a mineral detection suite, ten mining drones, a triple turret of two laser drills and a sandcaster, and 69 tons of hold. Its floor plan is the designer's suggested layout. |
| Lodestar Mining Ship | Lodestar-Mining-Ship.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: a 1,000-ton TL12 jump-2 mining ship for TravellerOne's mining, with fifty mining drones, two triple turrets of laser drills and a mineral detection suite, defended by crystaliron armour 5 and an ion cannon barbette and turrets of beam lasers and sandcasters, with 382 tons of hold and a sensor operator in the crew. Its floor plan is the designer's suggested layout. |
| Tern-class Fighter Carrier | Tern-class-Fighter-Carrier.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: 5,000 tons, two squadrons of twelve Wasp heavy fighters. |
| Wasp Heavy Fighter | Wasp-Heavy-Fighter.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: the Tern's 40-ton strike fighter, refitted with a dual cockpit for a gunner, enhanced stealth and more missiles in place of cargo, MCr43.305. Its floor plan comes with it. |
| Snub | Snub.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: a 20-ton TL9 fighter. Thrust 1 is all a TL9 manoeuvre drive gives, so a reaction booster adds thrust 5 for two hours of combat. |
| Snub 2 | Snub-2.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: the Snub rebuilt at TL12, with a thrust 6 manoeuvre drive and crystaliron. |
| Gremlin Strike Boat | Gremlin-Strike-Boat.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: an 800-ton TL12 military raider for interdiction and anti-piracy, jump 3 and thrust 6, crystaliron 10, with an ion cannon to disable prizes and a fusion barbette, a breaching tube and barracks for a boarding party of 12 marines, and 99 tons of hold for plunder. Its two-deck floor plan comes with it. |
| Swan | Swan.ship | Steve Burrows, made in the Traveller Ship Designer | Mongoose 2e | Own design: an 800-ton TL12 jump-3 merchant with over 230 tons of hold, staterooms to spare for passengers and ten low berths, crystaliron 2 and four double turrets of a beam laser and a sandcaster. The Gremlin Strike Boat was converted from it. Its two-deck floor plan comes with it. |

## Stations

In `stations/`, apart from the ships, so that whatever reads the catalogue for things that fly does not find them.

| Station | File | Source | Edition | Notes |
|---|---|---|---|---|
| Lantern-class Waystation | Lantern-class-Waystation.ship | Made for this catalogue | Mongoose 2e | Own design: 2,000 tons, fit for a class D starport. |
| Meridian-class Highport | Meridian-class-Highport.ship | Made for this catalogue | Mongoose 2e | Own design: 12,000 tons, fit for a class C starport. |
| Tigress-class Dreadnought | Tigress-class-Dreadnought.ship | Mongoose Traveller High Guard Update 2022, pp.285-286 | Mongoose 2e | Close: TL15, 500,000 t, Thrust 6, Jump 4, bonded superdense 17, 11-multiple meson spinal mount, 430 missile bays, 22 repulsor bays, 400 turrets, 300 heavy fighters. MCr355,294 against the book's 356,831, and 7,642 t of cargo against 7,577. The book customises her weapons, which the designer cannot do yet, so they are standard and her small bays are 50 t each. The backup computer, the extra sensor sets and the distributed arrays are custom systems. The crew table gives 2,650 where the book has about 2,890. The floor plan is the designer's own suggested layout, as the book prints none. |

## Assumed craft prices

The 20-ton launch (MCr3.6), 20-ton gig (MCr5.5), 95-ton shuttle (MCr25) and 400-ton fuel shuttle (MCr90) have no design here, and their prices are assumed. The Hyperion's snub fighters were assumed at MCr8 until the Snub was designed; they now cost its MCr6.66.
