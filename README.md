# Traveller Ship Design

Builds a spacecraft to Mongoose Traveller's *High Guard Update 2022* and gives
back the design sheet the book would print: every component with its tonnage,
cost and power draw, then hull points, crew, fuel, cargo, purchase price and
monthly maintenance.

**[Use it here.](https://doomy66.github.io/Traveller-Ship-Design/)** It runs in
the browser and sends nothing anywhere. Your ships are files on your own
machine, and the browser keeps the one in hand until you save it.

The book's own ships are the proof. Four of them come out to the ton and the
credit, from the 100-ton Scout/Courier to the 1,000-ton Chrysanthemum
Destroyer Escort, and each is in the application to open and pull apart.

## Claude

I have 50 years of hand coding, I even reproduced the Spinward Marches on my
ZX-Spectrum, so I have earned the right and have the skills to use AI. At time
of writing, this is 100% Claude generated to my exacting requirements.

## What it does

- **The book's sequence, in the book's order.** The thirteen steps of the
  checklist on page 10, down the left of the screen, and the sheet on the right
  redrawn on every keystroke.
- **The whole of the design chapters.** Hulls and armour, drives, power, fuel,
  bridges, computers and software, sensors, every weapon from a fixed mount to
  a meson spinal mount, screens, ordnance, roughly ninety optional systems, and
  the Customising Ships rules for building a component off its own Tech Level.
- **Space stations.** Control centres, docking, shipyards, refineries, factories
  and places to live and trade, with what the station docks, builds and makes
  in a day, and the class of starport it is fit for.
- **It tells you what is wrong.** A design over its tonnage, a jump drive on too
  small a hull, armour above the Tech Level's cap, more mounts than hardpoints,
  software a computer cannot run: each is reported where it happens, as an
  error, a warning or a note, with the clause of the spec it comes from.
- **Nothing is hidden in code.** Every table in the book is transcribed once
  under `src/rules/`, each entry carrying the page it came from, and the engine
  reads those tables rather than restating them.
- **A design is a small piece of JSON** holding what you chose, never what the
  rules make of it, so it cannot drift from the book. It saves as a `.ship`
  file. Print gives you the sheet on its own.

## Floor plans

The Floor plan button beside Design lays the ship out on Traveller's 1.5-metre
deck squares, deck by deck. Every component that takes up room has to go
somewhere: pick it, drag its room out, and the size shows as you go. Rooms move,
turn, copy and go to other decks with their doors and furniture, and Mirror
draws both sides of the ship at once. Walls run on a slant too, at 45 degrees or
two to one: Cut takes off corners, Slant draws whole rooms and corridors, and
Straighten turns a stepped edge into one line. The book's guidance sets the targets, two squares to the ton and six to
a stateroom, with the whole ship allowed ten per cent either way for corridors.
Engineering can be split across two nacelles and a jump drive across two decks;
it only has to add up.

A library on the right holds the pieces most ships need, from Robert Pearce's
Starship Symbols and Adventure Class geomorphs as rendered by Eric B. Smith:
turrets and barbettes, engineering sections, staterooms and suites, lounges and
galleys, furniture and consoles. Every piece turns and flips. For a larger ship,
point the screen at your own copy of the geomorph archive and lay whole tiles,
then paint them with the components they hold. Rooms can be labelled by name
while designing or by number for play, with a key on the printed plan.

Decks share one grid, and the deck above can be shown faintly under the one
being drawn, so lifts, hatches and stairwells line up. A shaft that stops short
is marked. Furniture and fitted staterooms are Robert Pearce's Starship
Symbols, as rendered by Eric B. Smith, under CC BY-NC 4.0. A deck exports as
SVG or PNG, and the plan saves inside the ship's own file.
[FloorPlanSpec.md](FloorPlanSpec.md) is the floor plan's contract.

The 3D button makes a ship of the plan: a hull in one of seven styles, with the
bridge's windows, the guns and the drives where the plan has them. Take the hull
off and every deck stands up with its walls and doors, to turn, pull apart and
look into. Either exports as a GLB file for Blender. It is drawn with [Three.js](https://threejs.org/), under the
MIT licence, and fetched only when the button is pressed.

## Where the numbers come from

[ShipSpec.md](ShipSpec.md) is the contract. Every rule is a numbered clause
citing its page, the code cites the clauses, and the tests cite them back.
Where the book is ambiguous, or wrong, the spec says so and argues it out. A
few of those are worth knowing about:

- The Free Trader on page 172 loses a ton. Its own components come to 119 of
  200, so cargo is 81 where the sheet prints 80.
- "1 per 35 tons of drives and power plant" does not round up, whatever it
  looks like. Six of the book's ships say it rounds to nearest.
- Ammunition takes room in a ship and costs it nothing. Put the Destroyer
  Escort's missiles into its price and the printed total stops working.

## Running it

```
npm install
npm run dev
```

`npm test` runs the suite, which is mostly the book's ships checked line by
line. `npm run build` typechecks and bundles. Every push to `main` runs the
tests and publishes the build to GitHub Pages; see
[.github/workflows/deploy.yml](.github/workflows/deploy.yml).

Found something wrong, or want something it does not do?
[Open an issue.](https://github.com/Doomy66/Traveller-Ship-Design/issues/new)
The Suggest something link in the application does the same, with the version
and the ship's name filled in.

## What it is not

An unofficial fan tool. *Traveller* is a trade mark of Mongoose Publishing and
the rules are their copyright; this repository contains none of their text and
reproduces none of it. You need your own copy of the book, and the application
is no use without one.

The code is under the [PolyForm Noncommercial License](LICENSE.md): use it and
change it freely for anything that is not commercial, and do not sell it.
