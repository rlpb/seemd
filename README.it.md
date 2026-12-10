<div align="center">

<img src="docs/hero.jpg" alt="SeeMD: un # che passo dopo passo diventa una pagina formattata" width="820">

# SeeMD

**Un lettore ed editor Markdown piccolo e veloce.**
Formule, diagrammi e codice disegnati come si deve, in una finestra discreta che non si mette in mezzo.

[![CI](https://github.com/rlpb/seemd/actions/workflows/ci.yml/badge.svg)](https://github.com/rlpb/seemd/actions/workflows/ci.yml)
[![Ultima release](https://img.shields.io/github/v/release/rlpb/seemd?display_name=tag&sort=semver)](https://github.com/rlpb/seemd/releases/latest)
[![Licenza: Apache 2.0](https://img.shields.io/badge/licenza-Apache%202.0-black.svg)](LICENSE)
[![Windows 10 e 11](https://img.shields.io/badge/piattaforma-Windows%2010%20%7C%2011-lightgrey.svg)](#download)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-sostieni-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/rlpb_)

[Guardalo](#guardalo) · [Download](#download) · [Funzioni](#funzioni) · [Sicurezza](#sicurezza) · [Domande](#domande-frequenti) · [English](README.md)

</div>

<p align="center">
  <img src="docs/reading.png" alt="SeeMD con un documento, la barra laterale con l'indice, una formula e un diagramma" width="900">
</p>

---

## Il problema

Su Windows un file `.md` si apre nel Blocco note, o in un editor di codice che mostra il sorgente. Vederlo per bene di
solito vuol dire un'estensione del browser, un'app per appunti che vuole gestire le tue cartelle, o un programma
Electron che pesa qualche centinaio di megabyte e mostra comunque LaTeX e Mermaid come testo.

SeeMD nasce come lettore. Fai doppio clic su un file Markdown e si apre in circa un secondo, con formule, diagrammi ed
evidenziazione del codice già disegnati, in una finestra senza bordi la cui barra compare solo quando muovi il mouse.
Quando serve modificare qualcosa, l'editor è a una scorciatoia di distanza, con l'anteprima dal vivo accanto. L'intero
programma pesa circa 8 MB.

## Guardalo

**Leggere.** Formule, diagrammi, codice evidenziato, tabelle ed elenchi di attività sono disegnati appena il file si
apre. Le barre spariscono mentre leggi e tornano quando muovi il mouse.

<p align="center">
  <img src="docs/dark.png" alt="Un diagramma Mermaid, codice Python e una tabella con il tema scuro" width="820">
</p>

**Modificare.** Ctrl+E mette il sorgente accanto alla pagina, e la pagina segue mentre scrivi: una formula compare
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

Scarica `SeeMD-<versione>-windows-x64-portable.zip` dall'[ultima release](https://github.com/rlpb/seemd/releases/latest),
estrailo dove vuoi e avvia `SeeMD.exe`. Le impostazioni restano nella cartella `data` accanto al programma, quindi la
copia è portatile. Se cancelli quella cartella, SeeMD usa `%LOCALAPPDATA%\SeeMD`.

Perché SeeMD apra i file `.md` con un doppio clic, esegui una volta `SeeMD.exe --register` (non servono diritti di
amministratore). Windows chiede di confermarlo come app predefinita la prima volta. `--unregister` lo toglie.

Requisiti: Windows 10 versione 1809 o successiva, oppure Windows 11, a 64 bit, con Edge WebView2 Runtime (incluso in
Windows 11, di solito presente su Windows 10 insieme a Edge; se manca, SeeMD propone la pagina da cui scaricarlo).

Il programma non ha una firma digitale, quindi Windows SmartScreen mostra un avviso sulle copie scaricate.
[SECURITY.md](SECURITY.md#verifying-a-download) spiega come verificare che lo zip sia stato creato qui, da un commit
con tag.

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
- La matita (Ctrl+E) apre l'editor del sorgente con anteprima dal vivo, barra di formattazione, elenchi intelligenti e
  salvataggio automatico che mantiene codifica e fine riga del file.
- Le immagini incollate vengono salvate in `assets/`. Il contenuto incollato dal web, da Word o da Excel diventa
  Markdown (Ctrl+Maiusc+V incolla testo semplice). Tab e Invio si muovono tra le celle delle tabelle e tengono
  allineate le colonne.
- Esportazione in PDF (A4, sempre su pagina chiara).

**La finestra**
- Senza bordi, con barre in vetro che compaiono quando muovi il mouse e si adattano alla larghezza della finestra.
- Tema chiaro, seppia, scuro o automatico. Cambiandolo, il nuovo aspetto si scopre a partire dal colore che hai cliccato,
  invece di sfumare due pagine.
- 16 lingue dell'interfaccia, da cambiare senza riavviare: Deutsch, English, Español, Français, Italiano, Nederlands,
  Polski, Português, Türkçe, Русский, العربية, हिन्दी, 简体中文, 繁體中文, 日本語, 한국어.
- Niente resta attivo in background, a meno che tu non attivi "Apertura istantanea": SeeMD resta residente e apre il
  testo in circa 0,45 s, al costo di circa 400 MB di memoria.

Tutte le scorciatoie da tastiera sono nel menu `…`.

## Sicurezza

Un documento è contenuto, mai codice.

- L'HTML al suo interno viene ripulito: niente script, niente gestori di eventi, niente attributi `data-*`, niente id o
  nomi che coincidono con quelli del programma.
- Un documento su un disco locale non può far contattare a SeeMD un server di rete: immagini e link `\\server\share`
  vengono rifiutati, a meno che il documento stesso non sia stato aperto da quel server. Così aprire un file non può
  far trapelare l'accesso a Windows.
- Un link apre un altro programma solo per i normali tipi di documento e di media. Tutto il resto viene mostrato in
  Esplora file.
- La pagina non può navigare fuori da SeeMD.

Queste regole sono verificate dallo smoke test a ogni modifica e prima di ogni release.

## Cosa SeeMD non è

- **Non è un'app per appunti.** Non ha archivio, database, sincronizzazione o account. Apre i file dove sono.
- **Non è ancora multipiattaforma.** La finestra è codice nativo Windows. La pagina è portabile, e un port richiede una
  shell per ogni sistema (vedi [CONTRIBUTING.md](CONTRIBUTING.md#porting)).
- **Non è un IDE.** L'editor serve a modificare un documento, non a scrivere codice.

## Domande frequenti

**Perché serve WebView2?** Il documento viene disegnato dal motore di Edge già presente in Windows. Per questo il
programma pesa 8 MB e non qualche centinaio: non si porta dietro un browser.

**Manda qualcosa da qualche parte?** No. SeeMD non ha telemetria, controllo degli aggiornamenti o account, e non carica
mai i tuoi file. Le uniche connessioni sono quelle che chiede il documento: un'immagine collegata dal web, come un
badge in un README, viene caricata da quel sito, come in qualsiasi visualizzatore Markdown. Le cartelle di rete sono
l'eccezione descritta in [Sicurezza](#sicurezza).

**Dove sono le mie impostazioni?** Nella cartella `data` accanto a `SeeMD.exe` per la copia portatile, altrimenti in
`%LOCALAPPDATA%\SeeMD`.

**C'è un programma di installazione?** È scritto (`src/Setup.cs`) ma non è ancora stato provato, quindi le release
contengono solo lo zip portatile.

## Segnalare una vulnerabilità

Le vulnerabilità vanno segnalate in privato dalla scheda **Security** del repository. [SECURITY.md](SECURITY.md)
spiega cosa conta e come verificare un download.

## Sviluppo

```powershell
.\build\fetch-deps.ps1   # una volta: pacchetti npm bloccati e SDK di WebView2
.\build.ps1              # -> dist\SeeMD.exe
.\tests\smoke.ps1        # verifica il programma compilato, esce con 1 se qualcosa non va
.\package.ps1            # -> release\
```

Serve solo quello che c'è già in Windows, più Node.js per gli script di build. [CONTRIBUTING.md](CONTRIBUTING.md)
spiega l'architettura, i test e le cose da non disfare.

## Sostegno

SeeMD è gratuito e resta gratuito. Se ti ha fatto risparmiare tempo, puoi offrirmi un caffè.

<div align="center">
<a href="https://ko-fi.com/rlpb_"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Sostieni il progetto su Ko-fi" height="36"></a>
</div>

## Licenza

[Apache License 2.0](LICENSE), con la nota di attribuzione in [NOTICE](NOTICE). Il programma include componenti di
terze parti con le loro licenze, elencate in `THIRD-PARTY-NOTICES.txt` dentro ogni release.
