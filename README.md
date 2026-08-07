# Emberhold — Koop-Helden-RPG (eigener Server)

Ein kleines Koop-RPG für den Browser im Stil von Warcraft-3-Heldenkarten,
stark vereinfacht: Jeder Spieler steuert **einen Helden**, kämpft sich durch
Monster-Lager (Goblins, Orks, Trolle), sammelt Gold und XP, levelt auf,
schaltet Fähigkeiten frei — und am Ende besiegt ihr gemeinsam den
**Oger-König**.

Läuft komplett über einen **eigenen Node.js-Server**: du startest den
Server, deine Freunde öffnen einfach die URL im Browser — kein Beitritts-
Code, kein Drittanbieter-Signaling-Dienst nötig. Der Server ist die
alleinige Spiel-Autorität (autoritative Simulation, ca. 10 Ticks/Sekunde).

## Starten

Voraussetzung: [Node.js](https://nodejs.org/) (LTS-Version reicht).

```bash
npm install
npm start
```

Danach im Browser `http://localhost:3000` öffnen. Für Freunde im selben
WLAN/LAN: deine lokale IP statt `localhost` verwenden, z. B.
`http://192.168.1.23:3000` (IP mit `ipconfig` / `ifconfig` / `ip addr`
herausfinden). Für Freunde übers Internet: den Server auf einem kleinen
VPS deployen (siehe unten) oder Port `3000` in deinem Router auf deinen
Rechner weiterleiten (Portforwarding) und die öffentliche IP teilen.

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
- Stirbt ein Held, respawnt er nach 5 Sekunden am Altar.
- Ziel: gemeinsam zum Lager des **Oger-Königs** vorstoßen (weit im Osten
  der Karte) und ihn besiegen — das gewinnt das Spiel für alle Mitspieler.

Die Werte lassen sich leicht in `game.js` (`CONFIG`) anpassen — z. B.
weitere Monster-Typen, andere Fähigkeiten oder ein größeres Lager-Layout.
`server.js` muss dafür nicht angefasst werden, da es `game.js` direkt
importiert.

## Wie der Beitritt funktioniert

1. Wer die Seite zuerst öffnet und einen Namen eingibt, wird automatisch
   **Host** des Raums (erkennbar am Label „— Host" in der Spielerliste)
   und sieht den Button „Spiel starten".
2. Alle anderen sehen „Warte, bis der Host das Spiel startet …".
3. Sobald der Host startet, beginnt die Simulation auf dem Server und
   alle Spieler landen gleichzeitig im Spiel.
4. Der Raum ist auf `CONFIG.MAX_PLAYERS` (Standard: 4) begrenzt.

Für eine **neue Runde** aktuell einfach den Server neu starten
(`Strg+C`, dann `npm start`) — der Prozess hält bewusst nur eine
Runde pro Start, das hält den Code einfach.

## Auf einem VPS deployen (optional, für Freunde übers Internet)

Kurzfassung für z. B. einen kleinen Ubuntu-VPS:

```bash
# Auf dem Server: Node.js installieren, Projekt hochladen, dann:
npm install
npm start
# Läuft standardmäßig auf Port 3000 — ggf. in der Firewall freigeben,
# oder PORT=80 npm start für Port 80 (dann braucht es meist sudo/root).
```

Damit der Server auch nach dem Schließen der SSH-Sitzung weiterläuft,
z. B. mit `pm2`, `tmux`/`screen`, oder als `systemd`-Service starten.

## Technische Hinweise

- **Autorität:** `server.js` führt `simulateTick()`/`applyCommand()` aus
  derselben `game.js` aus, die auch der Browser zum Zeichnen nutzt. So
  gibt es nur eine Quelle für die Spielregeln.
- **Netzwerk:** reines WebSocket (Paket `ws`), kein externer
  Signaling-/TURN-Dienst nötig — läuft überall dort, wo der Server
  selbst erreichbar ist.
- **Trennt sich ein Spieler** mitten im Spiel, bleibt sein Held einfach
  stehen (keine automatische Host-Migration nötig, da der Server ja
  weiterläuft). Trennt sich der **Server**, endet die Runde für alle.
- **Umfang:** bewusst ein kleines Grundgerüst — 1 Heldentyp (alle
  Spieler identisch, nur durch Level unterschieden), 3 Monster-Typen,
  1 Boss, 3 Fähigkeiten, 3 Shop-Items. Leicht erweiterbar in `game.js`.

## Dateistruktur

```
server.js       Node.js-Server: liefert Dateien aus + führt die Simulation aus
package.json    Abhängigkeiten (ws) + Start-Skript
index.html      Lobby- und Spiel-UI
style.css       Gesamtes Styling
game.js         Spielzustand, Simulation, Rendering (von Server UND Browser genutzt)
network.js      WebSocket-Verbindung zum Server, Nachrichtenprotokoll
main.js         UI-Verdrahtung, Eingabe, HUD
```
