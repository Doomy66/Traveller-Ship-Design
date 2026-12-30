# Floor Plan Specification

A floor plan for one ship, laid out on the standard Traveller deck square, with every component that takes up room put somewhere.

Clauses are numbered so code and tests can cite them, as ShipSpec does. A clause here is cited as FP and its number, so FP 3.2. Page numbers are PDF pages of *High Guard Update 2022*. This document carries no Mongoose text. Where the book gives guidance, the clause says what it means in its own words.

Built through FP6 on 2026-10-11. Section 11 lists what was settled by default and can still be revisited.

## Contents

1. [Purpose and boundary](#1-purpose-and-boundary)
2. [Terms](#2-terms)
3. [The manifest](#3-the-manifest)
4. [The plan](#4-the-plan)
5. [Accounting](#5-accounting)
6. [Access](#6-access)
7. [Fixtures and symbols](#7-fixtures-and-symbols)
8. [Drawing](#8-drawing)
9. [When the ship changes](#9-when-the-ship-changes)
10. [The interface](#10-the-interface)
11. [Open questions](#11-open-questions)
12. [Geomorph tiles](#12-geomorph-tiles)
13. [The model](#13-the-model)

---

## 1. Purpose and boundary

1.1 A **floor plan** says where each part of a ship is. It starts from a saved design and lays the design's components out on decks of squares. It never changes the design.

1.2 The floor plan is a screen in the ship designer, but its code is kept apart so it could become an application of its own. Everything it needs lives under `src/floorplan/`. It reaches the ship designer through exactly one file, `src/floorplan/manifest.ts`, which turns a design into the list of things to place (section 3). Nothing else in `src/floorplan/` imports from `src/engine/` or `src/rules/`, and nothing in the engine knows the floor plan exists.

1.3 Rules about plans are pure functions, as the sheet is. `check(manifest, plan)` returns what is placed, what is missing and what is wrong, with no state and no interface. The screen draws what `check` says.

## 2. Terms

2.1 A **square** is the Traveller deck square, 1.5 metres on a side. Two squares make a ton, so a square is half a ton. The book does not give a deck height; two squares to the ton puts it at about three metres.

2.2 A **deck** is one level of the ship: a grid of squares, numbered from the top down as the book's sample plans are. A ship has one deck or more.

2.3 A **component** is one thing from the design that takes up room: the jump drive, the bridge, a turret, a stateroom, cargo. Each has a **key** that stays the same when the design changes, and a **target**: the number of squares it should cover.

2.4 A **region** is a set of squares on one deck that all belong to the same component and touch edge to edge. One component may have many regions on many decks: engineering split between two nacelles, a jump drive with its main bulk aft and the rest amidships.

2.5 A **corridor** is a square that belongs to no component. Corridors, lifts and access space are real but have no line on the design sheet, which is why the book allows the ship as a whole some slack (FP 5.3).

2.6 A **fixture** is something drawn on top of the squares: a door, an iris valve, a lift, a hatch, stairs, a bed, a chair, a console. Fixtures take no squares of their own. Section 7 covers them.

## 3. The manifest

3.1 The **manifest** is the list of components a plan has to place. `manifest.ts` builds it from the design's sheet, so it always matches what the ship designer shows.

3.2 Each manifest entry has a key, a label, a group for colouring, its tons, its target in squares, how many separate rooms it stands for, and whether placing it is required or optional.

3.3 Keys come from the structure of the design, not from labels, because labels change with the figures in them: "Thrust 6" becomes "Thrust 5" when the drive changes. The jump drive is `jump`. The third weapon line is `weapon:2`, the first craft's berth is `craft:0:berth`, and so on. The sheet gives every line its key and, where a line stands for several things, its count. Those are the only changes the floor plan asks of the engine, and ShipSpec 5.2.2 and 5.2.3 define them.

3.4 **Left off the plan.** The hull, armour, and hull options take no squares here, as the book says. Stealth is a hull option, so a stealth coating that takes tonnage is left off with the rest of the hull. Software has nothing to place. Neither do most lines with no tonnage, such as carried craft, whose room is their docking space or hangar.

3.4.1 **0t items.** Fixed mounts, the computer and fuel scoops take no tonnage, but a plan may want to show where they are, so they are listed in their groups as 0t items. They need no squares, are never short or over, and are left out of the suggested layout (FP 7.9). Squares painted for one only mark where it is, and do not count towards the whole ship (FP 5.3).

3.5 **Optional.** Fuel is listed with everything else but may be placed or left off, because the book allows a deck of nothing but fuel to be left off. Unplaced fuel is not a shortfall. Fuel that is placed is counted like anything else.

3.6 **Quantity.** A sheet line with a count stands for that many things: "Standard x10" is ten staterooms and "Full Hangar (40 tons) x24" is twenty-four hangars. The target is the whole line's. Only staterooms must be drawn as that many separate rooms (FP 5.4). Twenty-four hangars may be one great hangar deck, and twenty low berths one freezer room.

3.7 **Staterooms** take six squares each rather than eight. The book takes the other two tons' worth to be corridor and access space, so those squares go to corridors and still count towards the ship's total.

3.8 **Targets.** Everything else is two squares per ton, rounded up to the whole square. A turret of one ton is two squares. A 0.5-ton re-entry capsule is one.

## 4. The plan

4.1 A plan holds the ship's decks, which component owns each square, the fixtures, and the key and tonnage of each component at the time the plan was last saved, so a later change to the design can be detected (section 9).

4.2 Each part of a deck is empty, a corridor, or owned by exactly one component. Nothing belongs to two.

4.2.1 **The half square.** Everything can sit on a grid of half squares: rooms, doors, fittings and tiles alike. A room is made of cells half a square on a side, four to the square, each named by its top left corner in squares, so "2.5,3". Counting is still in squares: a cell is a quarter of one. A plan saved in the first version, whose cells were whole squares, is read with each square split into four.

4.2.2 **Editing is in whole squares; moving is in half squares.** The brush paints the square under the pointer, a door goes in the square of wall under it, and a fitting or tile is placed on whole squares. Only Select goes in half squares, to slide something that is already drawn half a square to line it up.

4.2.3 **Slanted walls.** A cell can be cut in two, each part of it belonging to a different room or to nothing, so a wall can run on a slant: at 45 degrees, corner to corner of each cell, or at two to one, 27 degrees or 63, which takes two cells to come back to a corner. A part is named by its cell and the corner it fills. "2.5,3,nw" is a half. At two to one a cell is cut from a corner to the middle of a side, into a small part, a quarter of it, and a large one: "nwf" is the small part of a flat slope and "nwt" of a tall one, and "nwF" and "nwT" the large ones. Both parts of one owner are a whole cell again. A cell is cut one way only, so slanted lines meet at the corners of cells. Rooms are joined only across the sides a part has, never through its point. Every one of these slopes measures exactly on this grid. Geomorph tiles and fitted pieces stay square to it. A plan with no slanted walls is saved exactly as before.

4.2.4 **Counting slivers.** The parts of cells along a slanted wall are added up with the rest of the component's squares, and the sum is then counted in whole quarters of a square, a cell being the least that is any use. What is left over is dropped. Adding first is what makes a room count the same wherever it stands and however it is turned.

4.3 A deck grows to fit whatever is painted on it. There is no fixed hull outline in the first version: the outline of the ship is the outline of its squares.

4.3.1 **Every deck shares one grid.** Square (12, 4) on deck 1 is directly above square (12, 4) on deck 2. That is what lets a lift shaft, a hatch or a stairwell join two decks (FP 6.1), and what lets one deck be drawn over another to line them up (FP 10.7).

4.3.2 A whole deck can be shifted by whole squares, to line it up with the others after it was drawn. Its fixtures move with it.

4.3.3 Whatever is selected (FP 10.9), other than a door by itself, can be sent to another deck, or to a new one, from **To deck** over the deck, or with Page Up and Page Down for the deck above or below. It keeps its place on the shared grid if that is clear there; otherwise it goes to the nearest place, by whole squares, where it lands on no painted square and no tile. It never goes on top of another room. A selection goes together, rooms, fittings, doors and tiles keeping their places to one another. The screen follows it to its new deck, still selected.

4.4 The plan is saved inside the `.ship` file, as an optional `floorPlan` field the engine does not read. One file is one ship, plan and all. The engine treats the field as opaque, and `src/floorplan/` owns its shape and checks it on loading. ShipSpec 8 gains a clause for the field when FP2 adds it.

4.5 **A big plan is packed.** A plan of more than 200,000 cells is written as runs along each deck's rows, so many cells of one thing or so many the same as in the row above, with its doors and fittings as one line of text. It reads back cell for cell the same. The Tigress has 3.7 million cells: written a cell to a line she would be over a hundred megabytes, and packed she is one. A smaller plan is saved as it always was, so a ship saved before opens and saves unchanged.

## 5. Accounting

5.1 For each component, `check` compares the squares placed against the target.

5.2 A component short of its target, or over it, is a **warning**, not an error. Plans are drawn by hand and the book's own plans are not exact. The amount by which it is out is shown beside the component. Less than a quarter of a square over is not counted (FP 4.2.4).

5.2.1 Required components not yet started are one warning that names them all, not a warning each. A new plan then opens on a single line of what is left to place.

5.3 **The whole ship.** Every non-empty square on every deck, corridors included, is counted against two squares per hull ton. The book allows ten per cent either way. Tonnage the plan never shows, armour and hull options that take tons (FP 3.4), comes off the target, and so does fuel the plan leaves off, since fuel is optional (FP 3.5): the squares of fuel not drawn, all of them or what is left after some is drawn. Outside that band is a warning, once every required component has been started; before then the plan is short because it is unfinished, which FP 5.2.1 already says. The panel shows the total against the band throughout.

5.4 **Rooms.** Staterooms should be drawn as that many separate regions. Ten staterooms painted as one block of sixty squares is a warning that says so. A region counts as a room once walls enclose it, which FP 8.2 draws. No other component is counted room by room.

5.4.1 Each stateroom is painted as itself: the owner of its squares is `staterooms#3` for the third. Two staterooms side by side are then two owners with a wall between them, which is what makes them two rooms. Too many rooms is a warning at once; too few only once all the stateroom squares are down.

5.4.2 **Other rooms of their own.** The same holds wherever one line stands for several things that are each a room: a weapon mounted several times, each turret, barbette, bay or battery its own; each carried craft's berth; and a fitted room bought more than once, the medical bays, briefing rooms, workshops, armouries and sensor stations. Each is painted as itself, numbered as staterooms are, with a chip for each in the components list, and is checked room by room. Low berths, seats and drones share a room and are not.

5.5 Squares owned by a key the design no longer has are **orphaned** (FP 9.2). They count towards the whole ship but belong to nothing.

## 6. Access

6.1 A ship with more than one deck needs a way between them. A lift, a hatch or stairs on two decks joins them where the two overlap on the shared grid, by the squares each covers as turned. That counts the Lift, Iris, Hatch and Stairs tools, the library's access pieces (its elevators, stairwells, hatches and iris valves, but not its airlock), and a geomorph tile whose name says it has a lift, stairs, an elevator, a hatch or vertical access, over the whole of its footprint.

6.2 Every deck must be joined to the others. A deck with no way in is a warning.

6.3 Later, not in the first version: every room reachable from a corridor through a door or iris valve, airlocks on the outside edge, and ammunition near the weapon it feeds, all as the book advises.

## 7. Fixtures and symbols

7.1 A **fixture** has a kind, a position on a deck, and a rotation of 0, 90, 180 or 270 degrees. Doors and iris valves in walls sit on the edge between two squares. Everything else sits on squares.

7.1.1 A door may be wider than one square: dragging along a wall makes one door the length of the drag, drawn with two leaves meeting in the middle. Clicking makes a door one square wide in the square of wall under the pointer, and doors clicked side by side stay separate doors, each with its own jambs. A dragged door is as many squares long as the drag. Move can then slide a door half a square along its wall. A new door or valve replaces any it overlaps. An iris valve in a wall is always one square.

7.1.4 **An opening** is a stretch of wall left out, so two rooms run into one another: a lounge open to a galley, a bridge open to its sensor stations. It is placed like a door, a square for a click or as many as a drag, and moved like one. Nothing is drawn for it in use, on paper or in an export; on screen a faint dotted line shows where it is, so it can be found and moved.

7.1.5 **A wall** can be put in where there is none, to split a room up: a store partitioned off a cargo hold, a cabin partitioned in two. It is clicked or dragged like a door, a square at a time along a grid line, and drawn as the walls round rooms are. It only draws; the squares either side still belong to the same component and count as before. A door, iris valve or opening can share its edge with a wall put in, and cuts through it whichever was placed first; placing one never takes the wall away, nor does putting a wall in take a door away. A drag runs the way the pointer goes, across or down, along the grid line nearest where it began, which holds for doors and openings too.

7.1.6 **In a slanted wall** doors, iris valves and openings go in as they do in any other: a click for one a square long, measured across the page or, for a steep wall, down it, and a drag along the wall for a wider one, by half squares at 45 degrees and whole ones at two to one. That makes the least one 1.41 squares wide at 45 degrees, or less where the wall is shorter, and 1.12 at two to one. Near both a slanted wall and a level one, the nearer has it. A wall put in takes whichever slope is nearest the drag.

7.1.2 Every piece on squares, from the library or a geomorph tile, can be **turned** a quarter at a time and **flipped**, mirrored left to right, which is how a port-side layout becomes a starboard one. A flipped piece is mirrored about its own middle before it is turned, so it keeps its footprint. R turns and F flips the selected piece, or the next one to be placed. A selected room, or several things together, turns and flips as one, its doors, furniture and tiles with it, about the middle of the box around its rooms, kept to the half square so that four turns or two flips put it back exactly; like a moved room, it replaces what it lands on.

7.2 The kinds: door, iris valve and opening in walls; lift, iris valve in the floor, iris valve in the ceiling, and stairs between decks; and furniture and fitted rooms from the library. An iris valve can be a door in a wall or a way up or down, which is why it appears in both places.

7.3 Fixtures are drawn with Robert Pearce's Traveller Starship Symbols, and a few pieces of his Adventure Class Geomorphs, as rendered to PNG by Eric B. Smith. They are under Creative Commons Attribution Non-Commercial 4.0. A small chosen set is copied into the repository under `public/floorplan/symbols/`, and both men are credited in the colophon and in a licence file beside the symbols.

7.4 The symbols are 60 pixels to the square. A symbol's footprint comes from its filename, where `[10x10]` means ten feet by ten, two squares by two. Most images carry a square of empty margin all round, so the image size is not the footprint.

7.5 A fixture with no symbol is drawn as a dashed outline, so a missing image never breaks a plan.

7.6 Doors and iris valves in walls are drawn as lines, because they sit on edges and the library's door images are whole assemblies. A door is a gap in the wall with its leaf across it. An iris valve in a wall is the bowtie the geomorph tiles draw for one: two triangles pointing at the middle of the gap. An iris valve between decks is the library's own: Starship Symbols iris valve 005, solid, for one in the floor, and 013, dashed, for one in the ceiling, dashed being the symbols' way of showing something overhead. Lifts and stairs use the library's lift and stairs.

7.7 **The library** is one list, in sections, with a search across them all and a choice of one kind. The last six pieces placed are kept at the top, and the kinds that suit the room last selected or painted come next: consoles for a bridge, beds and freshers for a stateroom. The sections are access; turrets, launchers and barbettes; engineering; standard rooms; empty rooms; staterooms and beds; freshers; common areas; medical; furniture; consoles; cargo; craft and vehicles; and an arboretum. It draws on three sources. Robert Pearce's Starship Symbols give the fitted rooms, engineering sections of 4 to 63 tons, lounges and galleys, and furniture. His Adventure Class Geomorphs give the turrets and barbettes DV-001 to DV-009, a luxury stateroom and a luxury lounge. His Symbols & Abbreviations sheet gives 69 pieces cut out one by one: beds and bunks, freshers and sinks, medical beds and an autodoc, lockers, tables and gaming tables, machinery, batteries and computers, elevators, stairwells and hatches, launch tubes and a manned turret, cargo, and trees, boulders and a fountain. The standard rooms are his complete rooms for the book's fittings at its sizes where it gives one, a 6-ton workshop and a 4-ton medical bay, laboratory, briefing room and brig, with an armoury, classroom, computer room, office and storage; the empty rooms are his plain walls and door in ten sizes from 5 by 5 feet to 20 by 40. An air/raft, cut out of one of his air/raft bays, is the craft alone at its 4 tons. 155 pieces in all, about 760 KB. A piece the size of its drawing would misstate is given its footprint, drawn to fit it, and set against an edge where it stands against a wall: the lockers are a square each, the small one against the top of its square, and pieces that stand against a wall are drawn against that edge of their footprint, turning with it: toilets, sinks and the galley counter with their backs to the top, beds, desks and consoles with their heads or backs to the left, and the corner booth and bunks into the top left corner. The fixed mount weapons stand on their mounting edge: the small guns on the left, the dome and heavy guns on the bottom, the mining laser on the right. The drive pods stand with their hull side on the right, and the thruster nozzles join by their narrow end, at the top. Pieces from the sheet drawn a little larger than their squares, the cargo crates, freshers, showers, consoles, elevators, stairs and the like, are shrunk to sit just inside them, so their heavy outlines stay off the walls. The corner booth and the curved couch have the square frame they were drawn in taken off, leaving the curves, with the couch's seats given ends of their own where they met it. `src/floorplan/symbols.json` lists each with where it came from; `scripts/floorplan/symbols.py` copies them in and `scripts/floorplan/sheet.py` cuts the sheet. Every piece has its white made clear, so the floor's colour shows through it and nothing draws as a solid block. They are drawn as they are on paper and inverted on screen, with the hue turned back so the arboretum stays green and the fountain blue.

7.8 **Placing always places.** A piece put down over another stands on it, as a chair stands on a fitted room's floor; only a lift, hatch or stairs replaces another on the same square. Taking a piece away is Select and Delete.

7.9 **A suggested layout.** Suggest a layout, offered on an empty plan and in the Deck menu, lays the whole ship out, every component at exactly its target. The bridge goes across the bow with its corners cut on a slant. The crew's rooms, everything of 36 squares or less, stand three squares deep either side of a passage, or of two to four passages side by side on a broad ship, with command nearest the bow, then lounges, fittings and staterooms, and turrets in pairs, one each side, spaced from bow to stern. Shallower rooms stand against the hull with the passage widened to meet them, so the ship's side stays straight. Bigger rooms, bays, berths and stores, go on the main part of the ship either side of a passage, or right across it where one would leave the ship lopsided. The hold goes right across, and the engines aft of it either side of a passage. The manoeuvre drive is two blocks of thrusters standing out from the stern, or a strip across it where its size makes no such pair. A ship of one deck has the crew's part ahead of the main part; one of more has the crew's decks above the main ones. A hold, tanks, engines and stores big enough are shared between the main decks so that those come out alike.

7.9.1 The lift is amidships, in the same place on every deck, beside a passage; where that falls in the hold, the hold is two, with a passage from side to side between them and one aft through the second. Walls are kept straight: what a room has over from whole columns goes to the passage it is beside, as an alcove, a lobby or a working space by the engines, and a passage is widened by it rather than a room stepped. Several breadths, numbers of passages, cuts of the bow and splits of the decks are tried, and the one kept has the squarest rooms, the fewest jogs in walls and in the ship's side, a hull near its shape's length for breadth, the least passage, and squares within the band of FP 5.3, which only craft too small for a passage are likely to miss. The number of decks is the designer's, in a box beside the button, which starts at one for a small ship and grows with it; a deck asked for that there is nothing to put on is left empty to draw on.

7.9.1.1 **Decks much of a size.** On a ship of more than one deck, some or all of the engines go aft of the crew's rooms on the command deck, with tanks round them and part of the drive at its stern, so that no deck is much bigger than another. The hold, the berths and the bays stay on the lower decks. It is not done on a winged ship, whose lower deck is her body, or where the passages it takes would put the plan over FP 5.3.

7.9.2 **Fuel tanks**, ticked to begin with, draws the fuel, which a plan may leave off (FP 3.5). The tanks go round the engines, which stand beside the passage and against the stern, out to the hull and ahead. Lounges and low berths of more than 24 squares are made into pairs of rooms, and each of several rooms of one line (FP 5.4.2) is a room of its own. Where a component is plainly one of the library's standard or fitted rooms at its size, the room takes that room's shape so the piece can be laid on it: every stateroom two squares by three, a workshop, medical bay, laboratory, briefing room or brig, and an air/raft's docking space a bay two squares by five.

7.9.3 **Shape.** The ship is laid out to one of these, or to the one that suits her hull: a tapered bow if she is streamlined, and otherwise a box.

- **Box**: corners cut at 45 degrees, about two and a half times as long as broad.
- **Tapered bow**: the same, with the bow drawn in two squares along for one across.
- **Wedge**: narrow at the bow and broad at the stern, about half as long again as broad.
- **Winged**: a slim body with the fuel in swept wings either side, against the stern, on the middle one of the main decks, or on as many of them as it takes on a very big ship. The fuel is always drawn. The hull bends them as wings (FP 14.4).
- **Tube**: one passage, and more than five times as long as broad.

A ship that cannot be laid out to the shape asked for, such as a fighter with too little fuel for wings, is laid out as a box.

7.9.4 **Doors** and **furniture**, two boxes, neither ticked to begin with.

- **A way to every room.** Each has a door or an iris valve from the passage, or from the next room where no passage meets it, wide ones for holds and berths, and slanted ones in slanted walls. Then doors are added until every room on every deck can be walked to from the rest, through as few cabins and tanks as can be.
- **A big door for freight** out through the hull from the hold: up to six squares wide, both sides where the hold reaches both, and slanted where the hull is. Tanks that lie between the hold and the ship's side change places with part of the hold, square for square, so both keep their size. A winged ship's wings stop short of the hold if they can; where they cannot, freight goes by the passage.
- **An airlock for the crew**: a chamber with an iris valve out and another in. There is one wherever a passage two squares deep and no more than two wide runs out to the hull, unless that shuts a room off, and if there is none but at the stern, one is walled off in a corner of a passage, a hold, a berth or a lounge. A craft too small for one has an iris valve in the hull.
- **Berths and drones** have doors out through the hull as well.
- **Furniture** is a few library pieces to say what each room is, clear of the doors.

Without them the layout is floors and the lifts between decks, and the doors and pieces are the designer's to place.

7.9.5 It replaces what is drawn, after asking, and Undo brings that back. It is a start to move about from, not a design.

7.9.6 **A space station laid out as a ship** has its decks filled about as evenly as one another, however few of them are its crew's, and common areas of 240 squares or more are made into concourses of about that size. Any shape of more than 250,000 squares, about 125,000 tons, is not laid out, bar the sphere of FP 7.9.8.

7.9.7 **A station's own shapes.** A space station (ShipSpec 4.16) has no bow and no stern, so it has shapes of its own as well as a ship's. Unless one is chosen, a dispersed structure of 5,000 tons or more is a wheel, a sphere is a mushroom, and anything else is a cube. The number of decks offered is the one that gives the shape its proportions, up to 40.

- **Cube**: square decks, and as high as it is wide.
- **Mushroom**: a stepped dome of eight-sided decks over a stalk, with a bulb at its foot.
- **Wheel**: an eight-sided ring joined by four spokes to a spindle, which stands above and below it. Every deck of the ring has four lifts, and the spokes are on its middle one. Under about 5,000 tons a wheel takes more passage than FP 5.3 allows, and the plan says so.

Decks are laid from the top: command, then small rooms in rows three squares deep, common areas, homes and trade, craft, docks and yards, cargo, and the plant at the bottom. A wheel has command at the head of its spindle with the plant below it, and everything else in the ring. Rows are straight or at 45 degrees and rooms are cut across them, so each comes out at its size. Something too big for one place, such as a docking facility, goes on in the next row or on the next deck. If the shape cannot be made the station is a box, and one asked for on more decks than it has anything to put on has fewer.

7.9.8 **A sphere.** A ship, not a station, of 40,000 squares or more can be laid out as a ball, up to 2,000,000 squares, and is unless another shape is chosen if her hull is a sphere. The number of decks offered makes her as high as she is wide: the Tigress has 76. The fuel is always drawn, as she would not be a ball without it, and the hull is set to Sphere (FP 14.9).

- Decks are eight-sided, widest amidships. Rows of rooms run fore and aft with passages between them, three squares deep for cabins and ten for tanks, bays and drives.
- **A spinal mount** runs through the middle from the bow to the manoeuvre drive, with a casing of armoured bulkhead either side if she has any. The engines lie right across the stern with a bulkhead between each two.
- The bridge and crew are on the decks over the gun, the flight decks under it, and the hold below those. Launch tubes run out through the stern to starboard and recovery decks to port. Bays and turrets stand at the ends of the rows, against the hull.
- One lift runs down the middle, and one either side of the gun where that is in its way.
- With doors asked for, a tube opens the whole of its end through the hull, and nothing opens into an armoured bulkhead.

## 8. Drawing

8.1 Each component group has its own floor colour: drives and power, fuel, command, accommodation, weapons, craft, cargo, systems. Corridors are neutral.

8.2 A wall is drawn wherever a square meets a square of another owner or empty space. A door or iris valve on that edge opens it.

8.3 Each region carries its component's label, as the book recommends labelling each part. The label is centred on the middle of the room, on the half square, or in a cell of the room where its middle falls outside it, as in an L. A component with several regions labels each one. Labels are drawn over everything in the room, geomorph pieces and fitted rooms included, with a halo of the background colour so they read over the pieces' lines. On screen a name is the same size to read at any zoom, as long as its room can hold it; in a room too narrow for it, it goes on two lines, or up the page, where that lets it be larger.

8.4 **Numbers or names.** Every component has a number, and the panel shows it beside the name. Components are numbered by group, in the panel's order, then by the sheet's order within the group, so the numbers read straight down the list. Rooms are labelled by name while a plan is being designed, or by number, as a finished plan is used. A switch in the View menu chooses which. A numbered plan exports and prints with a key beside it, listing the number and name of every component it shows. Every stateroom carries the stateroom number. A third setting, Off, leaves the rooms unlabelled on screen, in exports and in print, with no key, for a plan that is to be read as a picture.

8.5 Plans are drawn in SVG, so they stay sharp at any zoom and print cleanly.

## 9. When the ship changes

9.1 A plan belongs to a design that may change after the plan was drawn. On loading, `check` compares the plan's saved keys and tonnages with the manifest.

9.2 A component the design no longer has leaves its squares orphaned, shown hatched with the old label, until the designer reassigns or clears them. A room is reassigned by selecting it and choosing another component over the deck (FP 10.9.2).

9.3 A component whose tonnage changed keeps its squares, and its target moves. FP 5.2 then reports it short or over.

9.4 A new component starts unplaced.

## 10. The interface

10.1 The floor plan is a second screen beside the design form, reached from the bar. The ship's sheet is not shown on it, since the components list does that job here.

10.2 **The left** lists the ship's components by group, numbered (FP 8.4). Each line shows placed against target and goes green when it is met. Choosing a line makes it the brush. Pointing at one lights its rooms up on the deck, and the tabs of the decks it is on, and the mark at its end goes to it and selects it, on whichever deck, or to the next of several when used again. **To do** leaves only the components short of their squares or over them.

10.3 **The middle** is the deck, with the deck tabs above it. A drag paints a box, from where it began to where it is, with the brush, corridor or eraser in hand; Shift and a drag, or the Brush setting, paints wherever the pointer goes instead. Either is in whole squares (FP 4.2.2). Alt and a click takes up the brush of the room under the pointer.

10.3.1 While a box, a stroke, a door or a move is being drawn, its size is shown by the pointer, and for a room how many of its squares that will make, green when it comes to exactly its target and red when over.

10.4 **The tools** are across the top, each with its key: Select, Room, Corridor and Erase; Door, Iris, Opening and Wall; Lift, iris valves in floor and ceiling, Hatch and Stairs; Box, Brush and Slant, of which one is always chosen and lit (FP 10.12.2); Mirror (FP 10.10); Undo, Redo, and Keys, which lists every key. **The right** is the library (FP 7.7) and, on a tab of its own, the geomorph folder (FP 12). A piece is placed with a click, and turned with R or flipped with F before or after.

10.4.1 **Pieces shown or hidden.** In the View menu, beside the room labels, Show and Hide put the library pieces and geomorph tiles on the plan or leave them off, on screen, in exports and in print. Doors, walls put in, openings, and the lifts, hatches and stairs between decks stay, since they are the layout rather than its furniture. Hidden pieces cannot be picked up, by a click, a box or the room they stand in, so nothing unseen is moved or deleted.

10.4.2 What is seldom wanted is in menus at the end of the deck tabs: Deck, to rename, reorder, shift or delete it; View, for labels, pieces and the overlay; and Export. A tab is also renamed by a double click.

10.5 Problems from `check` are behind one button beside the deck tabs that says how many there are, so the deck does not move as they come and go. Choosing one goes to the room or the deck it is about, or takes up the brush of a component not yet drawn.

10.6 **Getting it out.** Each deck exports as SVG, with the symbols it uses embedded so the file stands alone, or as PNG at the symbols' own 60 pixels to the square, smaller for a ship that would pass 8,000 pixels a side. Exports use paper colours. Every deck of a ship is framed by the bounds of all of them, so exported decks line up laid over each other. Print, from either screen, gives the design's sheet and then every deck that has anything on it, each deck on the page in hand when it fits there whole and on the next page when it does not, labelled by name or number as the switch is set.

10.6.1 Undo and Redo keep the last two hundred changes. Each goes back to the deck it was made on. Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z work as expected, R turns the fitting about to be placed, Space held with a drag moves the view, as does dragging with the right button, and the wheel zooms about the pointer. The right button without a drag puts down the tool in hand and selects what is under it. Every tool has a letter, 0 fits the ship in, and [ and ] go to the deck above and below. Opening another ship starts with nothing to undo.

10.7 **The overlay.** Another deck can be shown faintly beneath the one being edited, on the shared grid of FP 4.3.1, so lifts, shafts, stairwells and the edges of the hull can be lined up by eye. It is the deck above by default; any deck can be chosen, and the overlay turned off. The overlay is drawn only, never edited: painting always goes to the current deck.

10.8 A lift, hatch or stairwell on the overlay deck that has no partner on the current deck is marked, so a shaft that stops short is easy to see.

10.9 **Select.** Select picks up whatever is under the pointer, in this order: a fitting, a door or valve in a wall, a painted room, a tile; it is outlined before the click. Another click in the same place goes on to the next of them, so a room can be had from under its furniture. Dragging moves what is selected by half squares, and it stays selected; a drag on it moves it whatever lies over it there. A room goes with everything in it: the pieces standing in it, the doors, valves, openings and walls on its edges, and any tile wholly within it. Corridor goes by itself, since the doors along it belong to the rooms. R turns and F flips the selection in place (FP 7.1.2), Page Up and Page Down send it to the deck above or below (FP 4.3.3), Delete removes it, and the arrow keys nudge it half a square, or a whole one with Shift. A room moved onto other squares replaces what was there. Select is the tool the screen opens with.

10.9.1 **Many at once.** With Select, Shift and a drag draws a box, and everything on the deck whose middle is in it is picked up together: rooms whole, corridor square by square, and fittings, doors, walls and tiles. Whatever can be done to one thing can be done to them all. Ctrl and a click adds what is under the pointer to the selection, or takes it out if it is in already; Ctrl+A takes the whole deck. With Erase, a box clears its floor square by square, and every fitting, door, wall and tile whose middle is in it with the floor; the brush clears floor alone.

10.9.2 **What is selected** is named over the top of the deck, with its size and what can be done to it: turn, flip, copy, send to a deck, delete, and for a room, take up its brush or make it another component's. A piece about to be placed is named there too, to turn or flip first.

10.9.3 **Copies.** Ctrl+D lays another of what is selected in the nearest empty space, right, down, left or up of it. Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste, on another deck in the same place where that is empty. A copied stateroom, or any room of a component that has several, becomes the next of them not yet drawn; anything else, or when all are drawn, is more of the same.

10.10 **Mirror.** With Mirror on, painting, erasing, and placing doors, lifts, pieces and tiles happen on both sides of a middle line at once. The line runs the way the ship points (FP 13.4), where the plan is most nearly the same either side of it. It is dragged by the grip at its end, to the half square, and a double click there turns it. A stateroom's other half is another stateroom, the one already across from it or the next not drawn; one that reaches the line is a single room. Moving and deleting are not mirrored.

10.11 A ship with nothing laid out opens with what to do first: a suggested layout (FP 7.9), or how to draw one.

10.12 **On the slant.** Slanted walls (FP 4.2.3) are drawn three ways, all with Mirror, Undo and the size by the pointer as usual.

10.12.1 **Cut** draws a line and takes off what is outside it, as far as the square corner of the line's own box: the corner of a room, or a whole side of the ship, through however many rooms the line runs past. The line takes whichever slope is nearest the drag, 45 degrees or two to one, flat or steep. The outside is the side with less of the rooms the line goes through; Shift takes the other. The piece is shown before it goes. It goes to the room next to it, or to nobody where there is only space, unless something else is chosen over the deck: taken away, made corridor, or made any component's. Doors and fittings left standing on nothing go with it.

10.12.2 **Slant**, beside Box and Brush, makes a drag with Room, Corridor or Erase draw on a slope, which is chosen over the deck: 45 degrees, shallow or steep. Corner to corner it is a box turned to that slope. Along the slope, or square to it, it is a corridor about a square wide, 1.06 at 45 degrees and 1.12 at two to one, whose ends lie along the grid, each whichever way it meets more of what is there. Shift draws a level box.

10.12.3 **Straighten** turns the steps up a slope into one line: half of each step that stands out comes off and half of each that goes in is filled, so the floor comes to the same but for half a step at an end. In the Deck menu it does the deck's own outline, and over a selected room that room's, whose neighbours give and take. Steps are in and out by turns, all alike: three corners or more, one, two or three squares each way, for 45 degrees, and four or more, one by two or two by four, for two to one. A corner with a door on it is left as it is.

10.13 **By touch.** On a phone or tablet the deck comes first, with the components and the pieces under it, and choosing from either goes back up to the deck. One finger does what the mouse does, and with Select on empty deck it moves the view; two move the view and zoom, dropping whatever the first had begun. A piece is put down where the finger lifts. Undo and Redo stay in reach however far the tools are scrolled.

## 11. Open questions

These were settled by default when the first version was built, and any of them can be revisited.

11.1 **Size.** Ships up to about 5,000 tons, 10,000 squares, are what the first version is built for. Larger plans work but are drawn square by square, and the Azhanti's 120,000 squares will be slow. The book's coarser scale for very large ships is not yet offered.

11.2 **Hull outline.** The outline of the ship is the outline of its squares. Nobody draws the ship's outside: the model makes one up from the plan (FP 14).

11.3 **Stamping.** A component is placed by painting its squares. A fitted room from the library is furniture placed on top, not a way to place the component.

## 12. Geomorph tiles

12.1 The **geomorph tiles** are Robert Pearce's Adventure Class Geomorphs, rendered to PNG by Eric B. Smith, under Creative Commons Attribution Non-Commercial 4.0: pre-drawn sections of ship, cores, ends, sides, add-ons and transitions. The few pieces most ships want are in the library (FP 7.7). For larger ships the whole archive can be laid tile by tile.

12.2 None of the archive ships with the site. A designer points the screen at their own copy with **Load geomorph folder**, through the browser's folder picker. The folder is remembered, though the browser asks again each visit before letting the page read it, which is what the Reconnect button is for. Reading a folder needs the File System Access API, which Edge and Chrome have and Firefox and Safari do not; without it the library is all there is, and the screen says so.

12.2.1 Every tile is listed from its filename: a code (SC-001), a side where it has one ([Fore], [Aft], [Port], [Starboard]), its size in feet as [width x height], its tonnage as [N-dTons] or [Overlay], and a description. A file without a size in brackets, such as the archive's animals, is not a tile. A tile's id is its filename made lower case with every run of other characters as a hyphen, so it is the same whichever folder it came from. The list is by the folder each tile was found in, with a search across all of them.

12.3 A tile's footprint is its size in feet over five: SC-001 at 30 by 100 feet is 6 squares by 20. The image is read before the tile is placed, and drawn centred on its footprint, which puts the drawing in place whatever margin the image carries; the Adventure Class images carry two squares of it all round. A placed tile records its id, footprint, image size and code, so a plan opened on a machine without the folder draws each tile's outline and code in the right place.

12.4 Tiles are artwork, not ownership. A tile's squares still have to be painted with the component they hold, which tints the floor under the tile's lines and counts towards the component's target. Squares under a tile get no drawn walls, since the tile draws its own. An overlay tile, a transparent layer of cargo or vehicles meant to sit on another tile, covers no squares.

12.5 Tiles are drawn above the floors and below the walls, fittings and labels, inverted on screen like the library and drawn as they are on paper. Later tiles draw over earlier ones. A tile can be moved, turned, flipped and removed with Select, and goes with its deck when the deck is shifted, reordered or deleted.

## 13. The model

13.1 The plan can be looked round in three dimensions, from the 3D button beside Floor plan. The model is only a view of the plan: nothing on it is edited, and it is built again whenever the plan or the design changes. It is drawn with Three.js, fetched the first time the screen is opened, and needs a browser with WebGL.

13.2 **What stands up.** Each deck's floor is its own drawing, rooms, furniture, tiles and names, laid flat. Its walls stand on it, a gap left for every opening, and a door or iris valve is a leaf in its own frame. The hull's outer walls are thicker and darker than the walls between rooms. A geomorph tile is only a picture, so the walls of the rooms under one stand up as well. Room names and furniture can each be left off, and a name may grow larger than on the plan where its room has space.

13.3 **How the decks stack.** Decks sit one above another on their shared grid (FP 4.3.1), three metres floor to floor, and can be pulled apart. A plan's first deck is the top one, each later deck below it, unless the plan says its first deck is the bottom one, which the model's screen sets and the plan saves. A lift, hatch or stairs that lines up with one on the next deck (FP 6.1) shows as a shaft between them. A hold two decks high is drawn as two decks, so it has a floor between them.

13.4 **Turrets.** Each weapon room of up to ten squares, a turret or a barbette, carries a mount and a pair of guns, whatever the weapon is. They point the way the ship does: from its manoeuvre drive to its bridge, along whichever axis the two are further apart on, or up the page when it has not got both.

13.5 **Looking.** The view turns, moves and zooms, and Aft, Fore, Side and Top bring the whole ship into view from there. The walls' height is a slider, low to see in or full height to see the ship closed up. Each deck can be hidden, or shown on its own. Pointing at a room gives its name, deck and size.

13.6 **Getting it out.** Export GLB saves what is on show, the hull or the decks as they stand, in metres, for Blender and other 3D software.

13.7 **Many decks.** On a ship of more than 24, only the decks on show are built. It opens on the one with the bridge, and the rest are built as they are ticked. The more there are, the coarser each floor's drawing.

## 14. The hull

14.1 The model opens on the ship from outside. Its hull is made up from the floor plan, so every plan has one the moment it has a room, and Decks takes the hull off to show FP 13. The hull is a likeness and not a rule: nothing about it changes the design.

14.2 **From rooms to a hull.** Each deck's rooms and corridors, fuel included, make an outline. Gaps between rooms are skinned over, steps are straightened into slopes, and the skin stands off a little from the rooms. The decks' outlines are then joined up one above another. Fuel need not be drawn (FP 3.5) and is only a hint of the ship's shape: a hole in the plan is taken for something left off, except on a dispersed structure, and a rounded hull is fuller the more of the ship's tonnage is missing from the plan. The two sides come out the same, each side having whatever the other has, unless the owner says to follow the plan as drawn. The middle line is wherever the plan is most nearly the same on both sides.

14.3 **Styles.** Boxy, Industrial, Angular, Dart, Smooth, Organic, Sphere and Asteroid. Left to itself, a sphere is Organic, a planetoid Asteroid, a dispersed structure Industrial and a close structure Angular. A streamlined ship is Angular when it carries a barbette, bay or anything bigger, and Smooth otherwise. Any other ship is Boxy. A streamlined or standard ship that mines is Industrial.

14.4 **Wings.** Fuel standing at least two squares out past a deck's rooms, five squares of it a side, is a wing. Corridors through it, and small rooms out in it such as a gun at the tip, are part of the wing and go with it. A wing bends from 60° down to 60° up, from the furthest out of the rooms it has to clear: those on its own deck, and on the decks on the side it bends towards. Decks that lie one over the other on the plan stay joined: a wing leaves the ship past any squares it shares with the body of the next deck, so one lying wholly over or under another deck's rooms is part of the hull, and wings that lie one over the other bend as one. Split wings, off unless the owner asks, leaves that out: each deck's wings bend by themselves, so a ship can have several sets. Straight-sided hulls bend at the root and rounded ones curve all the way out. Seen from above it still covers the plan. Left to itself, a top deck's wings go up, a bottom deck's down and one in between slightly up, as do wings joined through every deck of the ship. An asteroid, and a ship standing on its drives, has no wings.

14.5 **What goes on it.** The bridge's windows, lit windows where living quarters reach the side, every door and iris valve the plan has in its outside walls, drive bells behind the manoeuvre drive, vents over the engines, a dome over the sensors, and a gun for every turret and barbette, on top, underneath or in a wing's leading edge according to where its room is. All but Boxy and Industrial hulls get a nose ahead of a bow that ends square, as long as the bow is wide at most and never more than a quarter of the ship's length. Decks one over the other that all reach the bow share one nose, brought down to a single deck's height at its tip, and the stripe follows it. The owner can set its length in any style, from none to 60% of the ship's. A door into a hold or hangar, or two squares wide or more, is a cargo door as wide as it is drawn; any other is an airlock, and an iris valve a round one. Where the hull slopes away over it, a door lies on the slope like a ramp. A ship with no outside door drawn into a hold or hangar gets one wherever one of those reaches the side. A ship of four decks or more, taller than it is long or wide, with its drives in the lowest quarter, stands on its drives.

14.6 **Colours.** A hull colour, with a darker belly, and a line round the ship: blue, or red for one with a barbette or anything bigger. Industrial hulls are ochre and asteroids are bare rock. Both colours can be changed.

14.7 The style, the bend, the nose's length, whether the wings are split, the colours and whether the sides match are saved with the plan as `exterior`, holding only what the owner has chosen.

14.8 **For a game.** `shipMesh(plan, manifest)` in `shipmesh.ts` gives the same ship as bare numbers for an engine of its own: hull plates, fittings and lights, each one list of triangles with its colours. It is in metres, with x to starboard, y up and z ahead, and is measured more coarsely than the designer's so several can be shown at once. It needs no page, so it can run in a worker. `drawPanels` in `panels.ts` paints the seams laid over the plates. TravellerOne reads both, and gives a ship this hull in place of its own model when the owner has picked one of the styles (FP 14.3), or when it has no model of its own.

14.9 **Sphere** is a true ball round every deck, not a shape found from their outlines. Any ship can have it, and one of more than a million cells has nothing else, as the others would take minutes to work out. A spinal mount opens at the bow, drives stand in a ring astern round a bigger one, and launch tubes and recovery decks are lit slots where they come out. Bays, turrets, doors, and windows where people live, are put on the skin at the nearest place to where the plan has them, but for any that would be in the way of the gun, the drives or a flight deck.
