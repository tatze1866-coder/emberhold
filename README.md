# Emberhold — Koop-Helden-RPG (Server-Version)

Ein kleines Koop-RPG für den Browser im Stil von Warcraft-3-Heldenkarten,
stark vereinfacht: Jeder Spieler steuert **einen Helden**, kämpft sich durch
Monster-Lager (Goblins, Orks, Trolle), sammelt Gold und XP, levelt auf,
schaltet Fähigkeiten frei — und am Ende besiegt ihr gemeinsam den
**Oger-König**.

Für 1–4 Spieler im Browser. Diese Version läuft über einen **eigenen
Node-Server** (`server.js`), der das Spiel autoritativ simuliert und den
Zustand per WebSocket an alle Spieler sendet — kein Peer-to-Peer, kein
NAT-/Firewall-Ärger, funktioniert auch in restriktiveren Netzwerken.

## Spielprinzip

- Jeder Spieler startet als Level-1-Held am **Altar** (sichere Zone,
  respawnt hier auch nach dem Tod).
- Linksklick auf den Boden: Held bewegt sich dorthin.
- Linksklick auf ein Monster: Held greift es an (läuft automatisch hin).
- Tasten **1 / 2 / 3**: Fähigkeiten
  - **1 – Kraftschlag** (ab Level 1): Burst-Schaden auf das nächste Monster
    in der Nähe des Mauszeigers.
  - **2 – Heilung** (ab Level 3): heilt den eigenen Helden.
  - **3 – Wirbelwind** (ab Level 5): Flächenschaden um den Helden herum.
- Monster geben beim Tod **XP** (Level-Aufstieg = mehr HP/Mana/Schaden,
  volle Heilung) und **Gold**.
- Am Altar könnt ihr mit Gold Tränke oder ein permanentes HP-Amulett kaufen.
- Stirbt ein Held, respawnt er nach 5 Sekunden am Altar (kein Verlust,
  rein kosmetische Pause).
- Ziel: gemeinsam zum Lager des **Oger-Königs** vorstoßen (weit im Osten
  der Karte) und ihn besiegen — das gewinnt das Spiel für alle Mitspieler.

Die Werte lassen sich leicht in `public/game.js` (`CONFIG`) anpassen —
z. B. weitere Monster-Typen, andere Fähigkeiten oder ein größeres
Lager-Layout.

## Lokal starten

Voraussetzung: [Node.js](https://nodejs.org/) (Version 18 oder neuer).

```bash
npm install
npm start
```

Der Server läuft danach auf `http://localhost:3000`. Öffnet die Adresse
in mehreren Browser-Tabs/-Fenstern (oder auf mehreren Rechnern im selben
Netz mit eurer lokalen IP statt `localhost`), um zu mehreren zu spielen.

Ein Spieler klickt auf **„Spiel erstellen (Host)"** und bekommt einen
5-stelligen Raum-Code, den er den anderen schickt. Die anderen klicken
auf **„Beitreten"** und geben den Code ein. Sobald alle im Raum sind,
startet der Ersteller mit **„Spiel starten"**.

## Auf einem echten Server hosten

Da jetzt ein echter Node-Prozess läuft (statt eines rein statischen
GitHub-Pages-Hostings), braucht ihr eine Plattform, die dauerhaft
laufende Node-Server erlaubt, z. B.:

- **Render**, **Railway**, **Fly.io** — jeweils: Repo verbinden,
  Build-Befehl `npm install`, Start-Befehl `npm start`.
- Ein eigener (V)Server (z. B. via `pm2` oder `systemd`, plus einem
  Reverse Proxy wie nginx für HTTPS/WSS).

Wichtig für alle Varianten:
- Die Plattform muss WebSockets unterstützen (bei den meisten Node-fähigen
  Hosts ist das automatisch der Fall).
- Der Server liest den Port aus `process.env.PORT` (Fallback: `3000`) —
  passend für Plattformen, die den Port selbst vorgeben.
- Läuft die Seite über HTTPS, verbindet sich der Client automatisch per
  `wss://` (siehe `public/network.js`).

GitHub Pages **allein** reicht für diese Version nicht mehr aus, da es
nur statische Dateien ausliefert und keinen Node-Prozess ausführen kann.

## Architektur

```
server.js          Node-Server: WebSocket-Räume, autoritative Simulation, Tick-Loop
public/
  index.html        Lobby- und Spiel-UI
  style.css         Gesamtes Styling
  game.js           Spielzustand & Simulation (läuft auf Server UND Client),
                     plus Rendering (nur Client)
  network.js        WebSocket-Verbindung zum Server, Nachrichtenprotokoll
  main.js           UI-Verdrahtung, Eingabe, Render-Loop, HUD
```

**Ablauf:** Clients senden nur Befehle (Bewegen, Angreifen, Fähigkeit,
Kaufen) an den Server. Der Server führt `game.js` mit denselben
Funktionen wie zuvor der P2P-Host aus, simuliert ca. 10× pro Sekunde
(`CONFIG.TICK_MS`) und sendet den kompletten Spielzustand an alle
Spieler im Raum zurück. Die Clients zeichnen nur, was sie vom Server
bekommen — keine Spiellogik läuft mehr lokal im Browser.

## Technische Hinweise & Grenzen

- **Autorität:** Der Server simuliert das Spiel serverseitig — fällt der
  Server aus, enden alle laufenden Spiele. Für Heim-/Hobby-Betrieb
  völlig ausreichend, es gibt aber keine Persistenz (kein Neustart-
  Recovery, kein Speichern von Spielständen).
- **Verbindungsabbruch:** Verlässt ein Spieler während des Spiels die
  Verbindung, bleibt sein Held einfach stehen (kein Verlust für die
  anderen, aber auch keine automatische Übernahme/KI).
- **Umfang:** Bewusst ein kleines Grundgerüst — 1 Heldentyp (alle
  Spieler identisch, nur durch Level unterschieden), 3 Monster-Typen,
  1 Boss, 3 Fähigkeiten, 3 Shop-Items. Leicht erweiterbar in
  `public/game.js`.
