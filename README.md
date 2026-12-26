# Leg It

A free running game that works in a phone's browser. Pick a real place near you, get a deadline based on your 5K time, and run there while a hopeless spy agency talks in your headphones. The chases are real interval sessions. The geese are made up.

- `engine.js`: all the game rules, with no GPS, sound or page code
- `places.js`: finds targets and walking routes. Nottingham has hand-written missions, and everywhere else uses OpenStreetMap
- `audio.js`: speech, sound effects and choosing lines
- `app.js`: screens, GPS and saving runs in the browser
- `content/`: the script and the Nottingham targets

It's a static site with no build step and no server. Run the tests with `node --test tests/*.mjs`.

Places, maps and routes © OpenStreetMap contributors (ODbL), using the public Overpass, FOSSGIS routing and tile servers. Those are shared services meant for light use, so a busy site would need its own.
