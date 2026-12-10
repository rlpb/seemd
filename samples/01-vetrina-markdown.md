---
title: Vetrina completa del Markdown
author: SeeMD
tags: [test, markdown, commonmark, gfm]
date: 2026-11-05
description: >
  Ogni elemento che può comparire in un file .md, per mettere alla prova il visualizzatore.
---

# Vetrina completa del Markdown

[TOC]

Questo documento contiene **tutti** gli elementi Markdown comuni: CommonMark, le estensioni di GitHub (GFM) e quelle più diffuse. Il blocco *Proprietà* qui sopra è il *front matter* YAML. L'altro file di prova è [Formule, diagrammi e link](02-formule-diagrammi-link.md).

## Titoli

# Titolo di livello 1
## Titolo di livello 2
### Titolo di livello 3
#### Titolo di livello 4
##### Titolo di livello 5
###### Titolo di livello 6

Titolo alternativo di livello 1
===============================

Titolo alternativo di livello 2
-------------------------------

### Titolo con `codice`, **grassetto** e un link [interno](#tabelle)

## Paragrafi e a capo

Questo è un paragrafo normale. Le righe consecutive
nello stesso paragrafo vengono unite in un'unica riga, come prevede CommonMark.

Questa riga finisce con due spazi  
quindi qui c'è un a capo forzato.

Questa riga finisce con una barra rovesciata\
e anche qui c'è un a capo forzato.

Un paragrafo molto lungo per provare la leggibilità: la misura della colonna di testo dovrebbe restare intorno ai 70 caratteri per riga, con un'interlinea generosa, così che l'occhio possa tornare all'inizio della riga successiva senza perdersi. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.

## Enfasi e stili del testo

- *Corsivo con asterisco* e _corsivo con trattino basso_
- **Grassetto con asterischi** e __grassetto con trattini bassi__
- ***Grassetto e corsivo*** insieme
- ~~Testo barrato~~
- ==Testo evidenziato==
- H~2~O con pedice e E = mc^2^ con apice
- `codice in linea` e ``codice con un ` apice inverso``
- <kbd>Ctrl</kbd> + <kbd>Maiusc</kbd> + <kbd>P</kbd> come tasti
- <ins>Testo sottolineato in HTML</ins>, <sub>pedice HTML</sub>, <sup>apice HTML</sup>, <small>testo piccolo</small>
- Tipografia automatica: "virgolette", 'apostrofi', -- trattino, --- lineetta, ... puntini, (c) (r) (tm) +-

## Citazioni

> Una citazione semplice.
>
> Su più paragrafi, con **formattazione** e `codice`.
>
> > Una citazione annidata.
> >
> > > E una ancora più interna.
>
> — Autore della citazione

## Riquadri di avviso (stile GitHub)

> [!NOTE]
> Informazioni utili che l'utente dovrebbe conoscere anche leggendo in fretta.

> [!TIP]
> Un consiglio per fare le cose meglio o più facilmente.

> [!IMPORTANT]
> Informazione chiave necessaria per raggiungere l'obiettivo.

> [!WARNING]
> Informazione urgente che richiede attenzione immediata.

> [!CAUTION]
> Avvisa dei rischi o delle conseguenze negative di certe azioni.

> [!NOTE] Titolo personalizzato
> Un avviso con un titolo scelto dall'autore e più paragrafi.
>
> - con un elenco
> - dentro

## Elenchi

### Puntati

- Primo elemento
- Secondo elemento
  - Annidato di secondo livello
    - Annidato di terzo livello
      - Di quarto livello
- Terzo elemento con più paragrafi

  Questo paragrafo appartiene ancora al terzo elemento.

* Elenco con asterischi
+ Elenco con più

### Numerati

1. Primo
2. Secondo
   1. Sotto-elemento
   2. Altro sotto-elemento
3. Terzo

7. Un elenco che parte da sette
8. Otto
9. Nove
10. Dieci, per vedere l'allineamento dei numeri

### Elenco delle cose da fare

- [x] Scrivere il visualizzatore
- [x] Supportare il LaTeX
- [ ] Leggere tutto questo file
  - [x] Sotto-attività completata
  - [ ] Sotto-attività da fare
- [ ] Attività con **formattazione** e un [link](https://example.com)

### Elenco di definizioni

Markdown
:   Un linguaggio di marcatura leggero creato nel 2004.

CommonMark
:   Una specifica rigorosa del Markdown.
:   Seconda definizione dello stesso termine.

## Link

- Link esterno: [Sito di esempio](https://example.com)
- Link con titolo: [passa il mouse](https://example.com "Titolo del link")
- Link automatico: <https://www.commonmark.org>
- Link riconosciuto da solo: https://github.github.com/gfm/
- Email: <nome@example.com> e [mailto](mailto:nome@example.com)
- Link di riferimento: [CommonMark][cm] e [GFM][]
- Link a un'ancora: [vai alle tabelle](#tabelle) e [al titolo con codice](#titolo-con-codice-grassetto-e-un-link-interno)
- Link a un altro file Markdown: [secondo file](02-formule-diagrammi-link.md)
- Link a una sezione di un altro file: [formule a blocco](02-formule-diagrammi-link.md#formule-a-blocco)
- Link a un file non Markdown: [immagine SVG](assets/diagramma.svg) e [file di testo](assets/note.txt)
- Link a una cartella: [cartella assets](assets/)
- Link a un file che non esiste: [file mancante](non-esiste.md)

[cm]: https://commonmark.org "CommonMark"
[GFM]: https://github.github.com/gfm/

## Immagini

Immagine locale con percorso relativo:

![Diagramma di prova](assets/diagramma.svg "Un'immagine SVG locale")

Immagine in linea nel testo: ![icona](assets/punto.svg) accanto alle parole.

Immagine come link: [![miniatura](assets/punto.svg)](https://example.com)

Immagine inesistente: ![questa immagine non esiste](assets/manca.png)

Immagine remota (serve la rete): ![segnaposto remoto](https://dummyimage.com/600x200/0a5fe0/ffffff.png&text=Immagine+remota)

## Codice

Blocco rientrato di quattro spazi:

    function vecchiaManiera() {
        return "codice rientrato";
    }

Blocco recintato senza linguaggio:

```
Testo semplice in un blocco di codice,
    con l'indentazione preservata.
```

```javascript
// JavaScript
async function carica(url) {
  const risposta = await fetch(url, { cache: 'no-store' });
  if (!risposta.ok) throw new Error(`HTTP ${risposta.status}`);
  return risposta.json();
}
```

```python
# Python
from dataclasses import dataclass

@dataclass
class Punto:
    x: float
    y: float

    def distanza(self, altro: "Punto") -> float:
        return ((self.x - altro.x) ** 2 + (self.y - altro.y) ** 2) ** 0.5
```

```csharp
// C#
public static int Somma(IEnumerable<int> numeri) => numeri.Where(n => n > 0).Sum();
```

```powershell
Get-ChildItem -Recurse -Filter *.md | Where-Object Length -gt 1KB | Select-Object Name, Length
```

```json
{ "nome": "SeeMD", "versione": 1, "leggero": true, "tag": ["markdown", "lettore"] }
```

```diff
- riga rimossa
+ riga aggiunta
  riga invariata
```

```sql
SELECT nome, COUNT(*) AS totale FROM documenti WHERE estensione = '.md' GROUP BY nome ORDER BY totale DESC;
```

```html
<!-- HTML -->
<button class="primario" onclick="apri()">Apri</button>
```

Una riga di codice molto lunga per provare lo scorrimento orizzontale:

```bash
echo "questa è una riga di codice volutamente lunghissima che non deve andare a capo ma deve scorrere in orizzontale dentro il proprio riquadro senza rompere l'impaginazione della pagina"
```

## Tabelle

| Allineato a sinistra | Centrato | Allineato a destra |
| :------------------- | :------: | -----------------: |
| Mele                 | Rosse    | 1,20 €             |
| Banane               | Gialle   | 0,89 €             |
| Kiwi                 | Verdi    | 2,35 €             |
| **Totale**           |          | **4,44 €**         |

Tabella con formattazione nelle celle:

| Elemento | Esempio | Note |
| --- | --- | --- |
| Codice | `let x = 1` | in linea |
| Link | [esempio](https://example.com) | esterno |
| Formula | $a^2 + b^2 = c^2$ | LaTeX in linea |
| Barra verticale | `a \| b` | carattere di escape |

Tabella molto larga, da scorrere:

| Colonna 1 | Colonna 2 | Colonna 3 | Colonna 4 | Colonna 5 | Colonna 6 | Colonna 7 | Colonna 8 | Colonna 9 | Colonna 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo | valore piuttosto lungo |

## Linee orizzontali

Tre modi di scriverle:

---

***

___

## Note a piè di pagina

Ecco una frase con una nota[^1] e un'altra con una nota più lunga[^lunga]. Si può anche scrivere una nota in linea.^[Questa è una nota in linea.] Passando il mouse sul numero della nota compare il suo testo.

[^1]: Questa è la prima nota.
[^lunga]: Questa nota ha più paragrafi.

    E anche un blocco rientrato.

## Abbreviazioni

Il formato HTML è descritto dal W3C.

*[HTML]: HyperText Markup Language
*[W3C]: World Wide Web Consortium

## Emoji

Codici brevi: :smile: :heart: :thumbsup: :rocket: :warning: :white_check_mark:
Emoji Unicode diretti: 🎉 📄 ✅ 🇮🇹

## HTML incorporato

<details>
<summary>Clicca per espandere</summary>

Contenuto nascosto con **Markdown** al suo interno.

- Un elenco
- dentro un `details`

</details>

<details open>
<summary>Sezione già aperta</summary>

Questo blocco parte espanso.

</details>

<div align="center">
  <p>Un <code>div</code> centrato con HTML grezzo.</p>
</div>

<p>Un paragrafo con <span style="color: #c41a16">colore inline</span> e <abbr title="Interfaccia utente">UI</abbr>.</p>

<dl>
  <dt>Termine HTML</dt>
  <dd>Definizione scritta in HTML.</dd>
</dl>

Contenuto pericoloso che deve essere neutralizzato (non deve succedere nulla):

<script>alert('questo script non deve partire')</script>
<img src="x" onerror="alert('neanche questo')">
<a href="javascript:alert('no')">link javascript disattivato</a>
<iframe src="https://example.com"></iframe>

## Caratteri speciali ed escape

\*non corsivo\*, \_non corsivo\_, \# non titolo, \[non link\](non-url), \`non codice\`

Simboli e accenti: à è é ì ò ù — « » „ “ ” ‘ ’ € £ ¥ © ® ™ ° ± × ÷ ≠ ≤ ≥ ∞ → ←

Entità HTML: &copy; &amp; &lt; &gt; &quot; &nbsp;fine &#9731; &hearts;

Testi in altre scritture: Ελληνικά, Русский, العربية, עברית, 日本語, 中文, 한국어, हिन्दी.

Prezzi con il dollaro che non devono diventare formule: costa $5 e poi $10, e anche \$20.

## Sintassi in stile Obsidian

Link tra note con doppie parentesi quadre: [[02-formule-diagrammi-link]], con etichetta [[02-formule-diagrammi-link|il file delle formule]], a una sezione [[02-formule-diagrammi-link#Diagrammi]], a un titolo di questo file [[#Tabelle]], a una nota in una sottocartella trovata per nome [[annidato]] e a una nota che non esiste [[nota-inesistente]].

Immagine incorporata con larghezza: ![[diagramma.svg|260]]

> [!info] Riquadri di tutti i tipi
> Oltre ai cinque di GitHub funzionano anche `info`, `todo`, `success`, `question`, `failure`, `bug`, `example`, `quote` e gli altri.

> [!success]
> Operazione completata.

> [!bug] Difetto noto
> Descrizione del problema.

> [!example]- Riquadro richiudibile (parte chiuso)
> Questo contenuto compare solo aprendo il riquadro.
>
> - con un elenco
> - e `codice`

> [!question]+ Riquadro richiudibile (parte aperto)
> Clicca sul titolo per chiuderlo.

> [!quote]
> La semplicità è la sofisticazione suprema.

## Elementi limite

Un titolo seguito subito da un elenco:
- uno
- due

Paragrafo con una parola lunghissima: Supercalifragilistichespiralidosoeancorapiùlungopervederecomevaacapoquandononcisonospazi.

Un URL lungo: https://example.com/un/percorso/molto/lungo/che/potrebbe/uscire/dalla/colonna/se/non/gestito/bene?con=parametri&e=altri

Fine del documento. Torna all'[inizio](#vetrina-completa-del-markdown).
