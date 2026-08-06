# Emberhold — Koop-Aufbaustrategie (RTS, Server-Version)

Ein kleines Warcraft-artiges Koop-RTS für den Browser: Jeder Spieler startet
mit einem **Hauptgebäude und 3 Bauern**, baut eine Wirtschaft auf (Gold +
Holz), errichtet eine **Kaserne**, bildet Soldaten aus, erstellt **einmalig
einen Helden**, farmt Monsterlager (Wölfe, Trolle, Oger) für Gold und
Helden-XP — und stürmt am Ende gemeinsam das Lager des **Oger-Königs**.

Für 1–4 Spieler im Browser, läuft über einen eigenen **Node-Server**
(`server.js`, WebSocket, server-autoritativ) — kein Peer-to-Peer.

## Spielprinzip

- Start: **Hauptgebäude** + **3 Bauern**, etwas Startgold und -holz.
- Bauern **sammeln** Gold (Mine) und Holz (Wald) — Linksklick auf einen
  Bauern, dann Linksklick auf eine Goldmine oder einen Baum. Der Bauer
  läuft automatisch zwischen Ressource und Hauptgebäude hin und her.
- Am **Hauptgebäude** (anklicken): weitere Bauern ausbilden, einmalig
  einen **Helden erstellen**, und einen gefallenen Helden **wiederbeleben**
  (kostet Gold + etwas Zeit — kein automatischer Respawn).
- Ein Bauer kann eine **Kaserne** bauen (Bauer auswählen → „Kaserne bauen“
  → Klick auf die Karte). Sie hat wie alle Gebäude eigene HP und wird über
  die Bauzeit hochgezogen, während der Bauer in der Nähe bleibt.
- An der **Kaserne**: Fußsoldaten ausbilden.
- **Monsterlager** (Wölfe, Trolle, Oger) sind über die Karte verteilt —
  greift sie mit Held oder Soldaten an, für Gold und (beim Helden) XP zum
  Aufleveln. Sie respawnen nach einer Weile.
- In der Kartenmitte lauert der **Oger-König** als Endgegner — besiegt ihn
  gemeinsam für den Sieg.
- Gebäude und Einheiten haben alle Lebenspunkte und können sterben bzw.
  zerstört werden.

Alle Werte (Kosten, HP, Schaden, Kartenlayout, Lagerpositionen) lassen sich
in `public/game.js` (`CONFIG`) anpassen.

## Lokal starten

Voraussetzung: [Node.js](https://nodejs.org/) (Version 18 oder neuer).

```bash
npm install
npm start
```

Der Server läuft danach auf `http://localhost:3000`. Öffnet die Adresse in
mehreren Browser-Tabs/-Fenstern (oder auf mehreren Rechnern im selben Netz
mit eurer lokalen IP statt `localhost`), um zu mehreren zu spielen.

Ein Spieler klickt auf **„Spiel erstellen (Host)"** und bekommt einen
5-stelligen Raum-Code für die anderen. Die anderen klicken auf
**„Beitreten"** und geben den Code ein. Sobald alle da sind, startet der
Ersteller mit **„Spiel starten"**.

## Auf einem echten Server hosten

Da ein echter Node-Prozess läuft (statt reinem statischen Hosting), braucht
ihr eine Plattform, die dauerhaft laufende Node-Server erlaubt, z. B.
**Render**, **Railway**, **Fly.io** (Build: `npm install`, Start:
`npm start`) oder ein eigener (V)Server mit `pm2`/`systemd` + Reverse
Proxy für HTTPS/WSS. Der Server liest den Port aus `process.env.PORT`
(Fallback `3000`); über HTTPS verbindet sich der Client automatisch per
`wss://`. GitHub Pages allein reicht nicht, da es keinen Node-Prozess
ausführen kann.

## Architektur

```
server.js          Node-Server: WebSocket-Räume, autoritative Simulation, Tick-Loop
public/
  index.html         Lobby- und Spiel-UI
  style.css           Gesamtes Styling
  game.js              Spielzustand & Simulation (läuft auf Server UND Client),
                        plus Rendering (nur Client)
  network.js           WebSocket-Verbindung zum Server, Nachrichtenprotokoll
  main.js               UI-Verdrahtung: Auswahl, Baumenü, Ausbildung, Klicks
```

**Ablauf:** Clients senden nur Befehle (Bewegen, Angreifen, Sammeln, Bauen,
Ausbilden, Held erstellen/wiederbeleben, Fähigkeit) an den Server. Der
Server führt `game.js` autoritativ aus (ca. 10 Ticks/Sekunde,
`CONFIG.TICK_MS`) und sendet den kompletten Spielzustand an alle Spieler im
Raum zurück. Die Clients zeichnen nur, was der Server schickt.

## Steuerung

- **Linksklick** auf eine eigene Einheit oder ein eigenes Gebäude: auswählen.
- Mit ausgewählter Einheit: Linksklick auf leeren Boden = bewegen,
  auf ein Monster = angreifen, auf eine Ressource (nur Bauer) = sammeln.
- Mit ausgewähltem Bauer: Button „Kaserne bauen“ → Platzierungsmodus →
  Klick auf die Karte setzt die Baustelle (Rechtsklick oder Esc bricht ab).
- Mit ausgewähltem Hauptgebäude/Kaserne: Ausbildungs-Buttons im unteren
  Panel.
- Mit ausgewähltem Helden: Tasten **1 / 2 / 3** für Fähigkeiten
  (Kraftschlag, Heilung ab Level 3, Wirbelwind ab Level 5).

## Technische Hinweise & Grenzen

- **Einzelauswahl:** Es kann jeweils nur eine Einheit/ein Gebäude
  gleichzeitig ausgewählt werden (kein Mehrfach-Select mit Ziehrahmen).
  Für ein größeres Projekt wäre das der naheliegendste nächste Ausbau.
- **Keine Wegfindung:** Einheiten laufen geradlinig zum Ziel, ohne
  Hindernissen (Gebäuden) auszuweichen.
- **Kein PvP:** Alle Spieler sind kooperativ gegen dieselben Monsterlager
  unterwegs, es gibt keine Kämpfe zwischen Spielern.
- **Ein Gebäudetyp zusätzlich zum Hauptgebäude:** aktuell nur die Kaserne
  baubar — weitere Gebäude/Einheiten lassen sich in `CONFIG.BUILDINGS`
  bzw. mit eigenen Einheitsobjekten in `public/game.js` ergänzen.
- **Autorität:** Der Server simuliert alles serverseitig — fällt er aus,
  endet das laufende Spiel; es gibt keine Persistenz/Speicherstände.
