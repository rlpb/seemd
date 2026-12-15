<div align="center">

<img src="docs/hero.jpg" alt="SeeMD, un manifesto in stile Bauhaus: un grande # si scompone in quadrati e cerchi che compongono una pagina formattata" width="820">

# SeeMD

**Un lettore ed editor Markdown piccolo e veloce.**
Formule, diagrammi e codice disegnati come si deve, in una finestra discreta che non si mette in mezzo.

[![CI](https://github.com/rlpb/seemd/actions/workflows/ci.yml/badge.svg)](https://github.com/rlpb/seemd/actions/workflows/ci.yml)
[![Ultima release](https://img.shields.io/github/v/release/rlpb/seemd?display_name=tag&sort=semver)](https://github.com/rlpb/seemd/releases/latest)
[![Licenza: Apache 2.0](https://img.shields.io/badge/licenza-Apache%202.0-black.svg)](LICENSE)
[![Windows, macOS, Linux](https://img.shields.io/badge/piattaforma-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](#download)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-sostieni-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/rlpb_)

[Guardalo](#guardalo) · [Download](#download) · [Funzioni](#funzioni) · [Sicurezza](#sicurezza) · [Domande](#domande-frequenti) · [English](README.md)

</div>

<p align="center">
  <img src="docs/reading.png" alt="SeeMD con un documento, la barra laterale con l'indice, una formula e un diagramma" width="900">
</p>

---

## Il problema

Un file `.md` di solito si apre in un editor di testo semplice, o in un editor di codice che mostra il sorgente. Vederlo per bene di
solito vuol dire un'estensione del browser, un'app per appunti che vuole gestire le tue cartelle, o un programma
Electron che pesa qualche centinaio di megabyte e mostra comunque LaTeX e Mermaid come testo.

SeeMD nasce come lettore. Fai doppio clic su un file Markdown e si apre in circa un secondo, con formule, diagrammi ed
evidenziazione del codice già disegnati, in una finestra senza bordi la cui barra compare solo quando muovi il mouse.
Quando serve modificare qualcosa, l'editor è a una scorciatoia di distanza, con l'anteprima dal vivo accanto. Il
download pesa pochi megabyte: SeeMD disegna con il motore web che il tuo sistema ha già.

## Guardalo

**Leggere.** Formule, diagrammi, codice evidenziato, tabelle ed elenchi di attività sono disegnati appena il file si
apre. Le barre spariscono mentre leggi e tornano quando muovi il mouse.

<p align="center">
  <img src="docs/dark.png" alt="Un diagramma Mermaid, codice Python e una tabella con il tema scuro" width="820">
</p>

**Modificare.** Ctrl+E (⌘E su Mac) mette il sorgente accanto alla pagina, e la pagina segue mentre scrivi: una formula compare
quando chiudi il `$`, un diagramma quando il blocco è completo.

<p align="center">
  <img src="docs/editing.gif" alt="Markdown scritto a sinistra mentre a destra compaiono la pagina formattata, una formula e un diagramma" width="820">
</p>

**Su misura.** Chiaro, seppia, scuro o automatico. Il nuovo aspetto si scopre a partire dal colore che hai cliccato;
carattere, dimensione e larghezza della colonna sono nello stesso menu.

<p align="center">
  <img src="docs/themes.gif" alt="La pagina che passa da chiaro a scuro a seppia e torna chiara, a partire dal colore cliccato" width="820">
</p>

Il documento di queste immagini è [docs/tour.md](docs/tour.md) (in inglese): aprilo in SeeMD per provare le stesse cose.

## Download

Scegli il file per il tuo sistema dall'[ultima release](https://github.com/rlpb/seemd/releases/latest):

| Sistema | Download | Come installarlo |
|---|---|---|
| **Windows** 10 e 11 | `SeeMD-<versione>-windows-x64-setup.exe` | Avvialo. Installa solo per il tuo utente, senza diritti di amministratore, e propone SeeMD per i file `.md`. |
| | `SeeMD-<versione>-windows-x64-portable.zip` | Estrailo dove vuoi e avvia `SeeMD.exe`. Non installa nulla. |
| **Windows su Arm** | `…-windows-arm64-setup.exe`, `…-windows-arm64-portable.zip` | Come sopra. |
| **macOS** 11 o successivo, Apple silicon e Intel | `SeeMD-<versione>-macos-universal.dmg` | Aprilo e trascina SeeMD in Applicazioni. |
| **Linux**, qualsiasi distribuzione | `SeeMD-<versione>-linux-x86_64.AppImage` (o `-aarch64`) | Rendilo eseguibile e avvialo. |
| **Debian, Ubuntu, Mint** | `seemd_<versione>_amd64.deb` (o `_arm64`) | `sudo apt install ./seemd_<versione>_amd64.deb` |
| **Fedora, openSUSE** | `seemd-<versione>-1.x86_64.rpm` (o `.aarch64`) | `sudo dnf install ./seemd-<versione>-1.x86_64.rpm` |

SeeMD è gratuito e non ha una firma digitale (un certificato costa ogni anno), quindi il sistema chiede conferma al
primo avvio:

- **Windows:** SmartScreen dice "Windows ha protetto il PC". Clicca **Ulteriori informazioni**, poi **Esegui
  comunque**.
- **macOS:** la prima volta macOS dice che non può verificare SeeMD. Apri **Impostazioni di Sistema** > **Privacy e
  sicurezza**, scorri in basso e clicca **Apri comunque** accanto a SeeMD. Serve una volta sola.
- **Linux:** niente da confermare. Su alcune distribuzioni l'AppImage richiede FUSE 2 (`libfuse2`).

[SECURITY.md](SECURITY.md#verifying-a-download) spiega come verificare, prima di consentirlo, che un download sia
stato creato qui, da un commit con tag.

**Copia portatile (Windows).** Le impostazioni restano nella cartella `data` accanto al programma, quindi la cartella
può viaggiare su una chiavetta. Se cancelli quella cartella, SeeMD usa `%LOCALAPPDATA%\SeeMD`. Perché la copia
portatile apra i file `.md` con un doppio clic, esegui una volta `SeeMD.exe --register` (non servono diritti di
amministratore); `--unregister` lo toglie.

**Requisiti.** Su Windows serve Edge WebView2 Runtime, incluso in Windows 11 e in un Windows 10 aggiornato: il
programma di installazione lo aggiunge se manca, la copia portatile propone la pagina da cui scaricarlo. macOS 11 Big
Sur o successivo. Su Linux i pacchetti `.deb` e `.rpm` installano WebKitGTK; l'AppImage lo porta con sé.

## Funzioni

**Lettura**
- LaTeX con KaTeX, chimica con `\ce{…}`, diagrammi Mermaid, evidenziazione del codice, note a piè di pagina con
  anteprima al passaggio del mouse, liste di attività, callout di ogni tipo anche richiudibili, `[[wiki link]]` e
  `![[immagine.png|300]]` di Obsidian.
- Ricarica automatica quando il file cambia sul disco. SeeMD riapre ogni file dove eri arrivato.
- Clic su un'immagine o un diagramma per ingrandirlo. Alt+← o il tasto indietro del mouse riportano dov'eri prima di
  seguire un link.
- La barra laterale mostra i titoli, oppure i file Markdown della cartella.
- Lo zoom (Ctrl+rotellina o pizzico sul touchpad) e la larghezza della colonna si ricordano per ogni file. Il testo si
  riadatta a ogni fotogramma del gesto e il blocco sotto il puntatore resta fermo.

**Più documenti**
- Una sola istanza in esecuzione. Aprendo un altro file, SeeMD chiede se mostrarlo affiancato, in una nuova finestra o
  al posto di quello attuale, oppure fa quello che hai scelto nelle Impostazioni.
- Trascina un documento per il nome su un bordo di un altro per dividere lo spazio, o al centro per scambiarli.

**Modifica**
- La matita (Ctrl+E, ⌘E su Mac) apre l'editor del sorgente con anteprima dal vivo, barra di formattazione, elenchi intelligenti e
  salvataggio automatico che mantiene codifica e fine riga del file.
- Le immagini incollate vengono salvate in `assets/`. Il contenuto incollato dal web, da Word o da Excel diventa
  Markdown (Ctrl+Maiusc+V incolla testo semplice). Tab e Invio si muovono tra le celle delle tabelle e tengono
  allineate le colonne.
- Esportazione in PDF (A4, sempre su pagina chiara).

**La finestra**
- Senza bordi, con barre in vetro che compaiono quando muovi il mouse e si adattano alla larghezza della finestra. Su
  Mac la finestra tiene i suoi pulsanti nell'angolo, e le scorciatoie usano ⌘.
- Tema chiaro, seppia, scuro o automatico. Cambiandolo, il nuovo aspetto si scopre a partire dal colore che hai cliccato,
  invece di sfumare due pagine.
- 16 lingue dell'interfaccia, da cambiare senza riavviare: Deutsch, English, Español, Français, Italiano, Nederlands,
  Polski, Português, Türkçe, Русский, العربية, हिन्दी, 简体中文, 繁體中文, 日本語, 한국어.
- Niente resta attivo in background, a meno che tu non attivi "Apertura istantanea": SeeMD resta pronto nell'area di
  notifica o nella barra dei menu e un file si apre all'istante, al costo della memoria di una finestra pronta.

Tutte le scorciatoie da tastiera sono nel menu `…`.

## Sicurezza

Un documento è contenuto, mai codice.

- L'HTML al suo interno viene ripulito: niente script, niente gestori di eventi, niente attributi `data-*`, niente id o
  nomi che coincidono con quelli del programma.
- Su Windows, un documento su un disco locale non può far contattare a SeeMD un server di rete: immagini e link
  `\\server\share` vengono rifiutati, a meno che il documento stesso non sia stato aperto da quel server. Così aprire
  un file non può far trapelare l'accesso a Windows.
- Un link apre un altro programma solo per i normali tipi di documento e di media. Tutto il resto, applicazioni
  comprese, viene mostrato nella sua cartella.
- La pagina non può navigare fuori da SeeMD.

Lo smoke test verifica la ripulitura dell'HTML, i link `javascript:`, i link a programmi e il blocco della
navigazione a ogni modifica e prima di ogni release, su Windows, macOS e Linux.

## Cosa SeeMD non è

- **Non è un'app per appunti.** Non ha archivio, database, sincronizzazione o account. Apre i file dove sono.
- **Non è un IDE.** L'editor serve a modificare un documento, non a scrivere codice.

## Domande frequenti

**Perché è così leggero?** Il documento viene disegnato dal motore web che il sistema ha già (Edge WebView2 su
Windows, WebKit su macOS e Linux), quindi SeeMD non si porta dietro un browser. L'eccezione è l'AppImage per Linux,
che include WebKitGTK per funzionare su qualsiasi distribuzione.

**Manda qualcosa da qualche parte?** No. SeeMD non ha telemetria, controllo degli aggiornamenti o account, e non carica
mai i tuoi file. Le uniche connessioni sono quelle che chiede il documento: un'immagine collegata dal web, come un
badge in un README, viene caricata da quel sito, come in qualsiasi visualizzatore Markdown. Le cartelle di rete sono
l'eccezione descritta in [Sicurezza](#sicurezza).

**Dove sono le mie impostazioni?** Su Windows in `%LOCALAPPDATA%\SeeMD` (o nella cartella `data` accanto a
`SeeMD.exe` per la copia portatile), su macOS in `~/Library/Application Support/SeeMD`, su Linux in
`~/.local/share/SeeMD`.

**Come lo disinstallo?** Windows: Impostazioni > App > App installate. macOS: trascina SeeMD da Applicazioni al
Cestino. Linux: `sudo apt remove seemd` o `sudo dnf remove seemd`, oppure cancella l'AppImage. I tuoi documenti non
vengono mai toccati; la cartella delle impostazioni indicata sopra si può cancellare a mano.

## Segnalare una vulnerabilità

Le vulnerabilità vanno segnalate in privato dalla scheda **Security** del repository. [SECURITY.md](SECURITY.md)
spiega cosa conta e come verificare un download.

## Sviluppo

```sh
npm ci                 # gli strumenti di build, come bloccati
npm run dev            # costruisce la pagina e avvia SeeMD dai sorgenti
npm run build          # il programma e i pacchetti per questo sistema -> src-tauri/target/release/bundle
node tests/smoke.js    # verifica il programma compilato, esce con 1 se qualcosa non va
```

Servono Node.js e Rust, più i [prerequisiti di Tauri](https://v2.tauri.app/start/prerequisites/) del tuo sistema.
[CONTRIBUTING.md](CONTRIBUTING.md) descrive l'architettura, i test e le cose da non disfare.

## Sostegno

SeeMD è gratuito e resta gratuito. Se ti ha fatto risparmiare tempo, puoi offrirmi un caffè.

<div align="center">
<a href="https://ko-fi.com/rlpb_"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Sostieni il progetto su Ko-fi" height="36"></a>
</div>

## Licenza

[Apache License 2.0](LICENSE), con la nota di attribuzione in [NOTICE](NOTICE). Il programma include componenti di
terze parti con le loro licenze, elencate in `THIRD-PARTY-NOTICES.txt` dentro ogni release.
