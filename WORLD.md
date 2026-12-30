# The country (src/world)

One continuous, deterministic country that replaces the 144 generated cities. Stage 1 is data plus tests only; nothing renders it yet.

- Size 120 km x 80 km (compressed on purpose), 250 m cells, sea level 0, seed 20261228.
- Deterministic: only + - * / and integer maths, so server, browser and tests build the same world.
- Terrain: continent noise, ridged mountains (max about 2170 m), a gulf, an island, about 40 rivers carved into the height field.
- 12 states. Settlements: town (Harborview-size), suburb (about 10x), city (about 50x). Harborview is a coastal town near the gulf.
- Networks: highways and roads (A* with slope and river costs, bridges where rivers are crossed, decks 5 m or more above water, grade limited), rail, ferries (sea only, docks linked by road), airports on flat land with spur roads, flights that route around terrain above 650 m.
- Facilities that end up unconnected are removed, so every airport, station and dock is reachable.
- `tests/world.test.ts` checks all of the above. `scripts/worldmap.ts` writes /tmp/world.ppm to look at the map. `src/world/mapDraw.ts` draws the map for the game later.

## Stage 2: seeing and driving it
- `src/world/chunks.ts` turns each 1 km square into meshes: ground (20/40/80 m detail by distance, with skirts so detail levels never crack), sea and river water, roads and rails (lane lines, bridge decks with guard rails and piers), trees (climate by state), and the stand-in towns.
- `src/world/index.ts` is the road lookup shared by meshes and physics. `src/world/drive.ts` is the car on real ground: surface under the wheels (road, bridge, town, grass, sand, rock, snow, water), grip per surface, water and sheer rock and buildings block, car follows height and tilts on hills.
- `src/watch/countryMode.ts` streams chunks around the car within a frame budget (frees far ones), chase and hood camera, speed/place/fuel HUD, a corner map and a full map (M), other drivers' cars (place `country`, positions in metres, drivers only sent to you within 9 km), and the tow truck (Esc twice).
- Entry: drive to the edge of Harborview, press H. Back: drive into Harborview and press H, or take the tow ($4 per km).
- Towns and cities are a stand-in (street grid, plain block buildings, solid), not yet the real Harborview-style buildings. That is stage 3.
- Limits: you cannot get out and walk in the country yet; only Harborview can be driven into; the fuel burn is real-world per km.

## Stage 3: towns with working buildings
- `src/world/town.ts` lays out every settlement: a 64 m street grid, main streets from each highway to the centre, and on each block either houses (flats in city cores) or one named service. Every settlement gets its essentials near the centre (town: town hall, diner, market, hotel, job centre, realty office, plus tackle shop on the coast; suburb adds bakery, hardware, garage, sports, bikes, used cars, bistro; city adds dealer, tuning, boutique, fine dining, more of each). Busy blocks get extra shops. Stations, ferry docks and airports get a terminal building.
- Shop names come from per-kind name forms, so the same kind of shop has different names in different towns ("Joe & Sons Diner", "Summit Street Diner").
- Each service maps to a room that already exists (`INTERIOR`): plaza shops (diner, bakery, market, hardware, bistro, fine, boutique, hotel) or the business rooms (dealer, used lot, garage, mod shop, bikes, boats, tackle, sports, station, ferry, airport) plus new Job Centre, Realty office and Town Hall rooms. Houses and flats are scenery for now.
- `geo.ts` turns each settlement into a `City` (tier from size and capital status, activities from the state's climate), so shops, jobs, hotels and realty work in them. They are not in the old `CITIES` list (stage 4 retires that).
- On foot: E leaves the car (only when stopped), WASD/Shift walk, E at a door goes in, E at the car drives again. Inside you share the room with anyone else in the same shop (place `city:<town>:<room>`).
- Limits: houses cannot be entered; the Town Hall only says government is coming; station/ferry/airport desks say the real trains, ferries and planes are coming (stage 4); the hotel hub and realty office still show the old abstract "travel elsewhere" button until stage 4; your parked car is not shown to others while you walk; only Harborview's own town (not the stand-in blocks drawn for it in the country) is hand-made; closing the browser while inside a country shop returns you to that town's old plaza on reload.

## Stage 4: trains, ferries and planes you ride
- `src/world/transit.ts` (pure): every rail line, ferry lane and air route is a service with two vehicles half a cycle apart, shuttling end to end. Position comes from the clock alone (`nowSeconds()`), so every player sees the same vehicle in the same place. Trapezoid speed profile; dwell 60 s (train), 120 s (ferry), 150 s (plane). Speeds: train 70 m/s (252 km/h), ferry 40 m/s, plane 200 m/s. Fares per km: train 0.5, ferry 0.8, plane 1.8, minimum $4, charged on boarding.
- Trains stop exactly at the station and line up with its platform. Ferries wait just off the pier end (in the water; the pier now runs from the dock point out to the berth, `pierOf`). Planes start at the runway end, roll 700 m along the runway, climb at 0.2 to 800 m, fly the lane (which already goes round terrain above 650 m), and land and roll out along the destination runway.
- `src/world/vehicles.ts`: train (4 cars, 86 m), ferry, aircraft models. Drawn for everyone within 7 km.
- `countryMode.ts`: on foot, E near a vehicle that is stopped with 3+ seconds left boards it. Chase camera or inside view (C), HUD with distance, ETA, speed, passengers; E to get off while it is stopped at a terminal. Riders send `cv: ride:0:<vehicle key>`; others draw no car for them, only an "N aboard" tag over the vehicle.
- Desks: station, ferry and airport rooms (in country towns and Harborview's own streets) open a timetable (`departPanel.ts`): next departures with destination, km, minutes, fare. "Board" is live for the one that is boarding; boarding from a desk takes you out to the vehicle. The old abstract travel (144 cities, game-hour trips, passes) is no longer reachable: country towns have no "travel elsewhere" button, and Harborview's terminals use the timetable.
- Limits: the Harborview-Mormere ferry takes about 67 real minutes (it is 161 km); there is no fast-forward. Harborview itself has only the ferry (no station or airport), so its station and airport desks say so. Boarding from Harborview's own streets leaves your car where it is in town. Houses still cannot be entered, the Town Hall is still "coming later". The old 144-city code still exists in the source but is not reachable from the UI. Not tested on a real GPU. Platform walkways are the old plain slabs, there is no ticket gate, no seats, and you cannot walk around inside the vehicle.
