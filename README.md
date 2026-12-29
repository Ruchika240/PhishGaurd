# PhishGuard: Reef Defense — Ocean Phishing Game

An underwater arcade game & offline phishing defense lab where you **catch fake phish**, spare real reef fish, decode suspicious bottle mail, and battle the **Leviathan Phisher Boss** — zero build step, zero CDN dependencies, 100% offline.

**Stack:** Python 3, Flask, HTML5 Canvas, Vanilla ES6+, CSS3, Web Audio API.

## Play & Explore
1. **Reef Arcade (HTML5 Canvas Ocean Game)**
   - **Wave 1 (Shallow Reef)** → **Wave 2 (Kelp Forest)** → **Wave 3 (Twilight Trench)** → **Boss: Leviathan Phisher!**
   - **Tap/click FAKE phish** carrying deceptive URLs to net them; **let genuine reef fish swim free**.
   - **Sonar Pulse (`S` key or button)**: slow-motion underwater X-ray wave that highlights suspicious fish!
   - Live **Reef Catch Log** explaining every red flag you caught or missed.
2. **Bottle Dispatch** — Interactive email/SMS/chat inbox detective game with hoverable link previews, timer, lives & streaks.
3. **Sonar Scan** — Deep single URL scan (Danger Depth gauge, hull anatomy, homograph inspector, JSON export), **Trawl Net Batch Scan** (CSV export), and **Twin Sub Comparator**.
4. **Bottle Mail** — Email/SMS social engineering decoder with inline phrase highlighting & auto-scanned embedded links.
5. **Trench Lab** — Real vs. Fake gallery, live **Bait Builder** (toggle phishing tricks to plunge deeper!), and **Hook Clipper** (safe URL defanger/refanger).
6. **Pearl Quiz** — 12 ocean-themed cybersecurity trivia dives (`Easy` / `Medium` / `Hard`).
7. **Dive Log** — Local scan history, **13 Unlockable Ocean Badges**, Diver Ranks (*Tidepool Rookie → Abyss Guardian*), interactive **"Bitten by a Phish?" Rescue Checklist**, and Reef Guide.

## Run
```bash
pip install -r requirements.txt
python app.py
```
Open http://127.0.0.1:5000

## Test
```bash
python -m unittest -v
```

## Limitations
Only text is inspected locally; URLs are **never visited, resolved, or fetched**. Rule weights are hand-tuned heuristics — calm waters never guarantee a link is safe.
