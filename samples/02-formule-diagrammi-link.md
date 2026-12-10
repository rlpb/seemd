# Formule, diagrammi e link

Secondo file di prova: LaTeX in tutte le sintassi diffuse, diagrammi Mermaid e navigazione tra file. Torna alla [vetrina completa](01-vetrina-markdown.md) o salta alle [formule in linea](#formule-in-linea).

## Formule in linea

Con il dollaro: l'energia è $E = mc^2$, la radice è $\sqrt{x^2 + y^2}$ e la somma $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$.

Con le parentesi tonde LaTeX: \(\alpha + \beta = \gamma\) e \(\int_0^1 x\,dx = \tfrac12\).

Lettere greche $\alpha, \beta, \gamma, \delta, \varepsilon, \pi, \Omega$, insiemi $\mathbb{N} \subset \mathbb{Z} \subset \mathbb{Q} \subset \mathbb{R} \subset \mathbb{C}$, logica $\forall x \, \exists y : x < y$.

Una formula in linea con doppio dollaro dentro la frase: $$\lim_{x \to 0} \frac{\sin x}{x} = 1$$ e il testo continua.

## Formule a blocco

Con il doppio dollaro su più righe:

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

Su una riga sola:

$$ e^{i\pi} + 1 = 0 $$

Con le parentesi quadre LaTeX:

\[
\frac{\partial u}{\partial t} = \alpha \nabla^2 u
\]

Con un blocco di codice `math`:

```math
\mathbf{A} = \begin{pmatrix} a_{11} & a_{12} & a_{13} \\ a_{21} & a_{22} & a_{23} \\ a_{31} & a_{32} & a_{33} \end{pmatrix}
```

## Ambienti LaTeX

`equation`:

\begin{equation}
f(x) = \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!} (x-a)^n
\end{equation}

`align*` con allineamento:

\begin{align*}
(a+b)^2 &= (a+b)(a+b) \\
        &= a^2 + ab + ba + b^2 \\
        &= a^2 + 2ab + b^2
\end{align*}

`gather`:

\begin{gather}
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a} \\
\Delta = b^2 - 4ac
\end{gather}

Casi e matrici:

$$
|x| = \begin{cases} x & \text{se } x \ge 0 \\ -x & \text{se } x < 0 \end{cases}
\qquad
\det\begin{vmatrix} a & b \\ c & d \end{vmatrix} = ad - bc
$$

Macro definite nel documento e riusate dopo:

$$\newcommand{\Rn}{\mathbb{R}^{n}} \newcommand{\norm}[1]{\left\lVert #1 \right\rVert} f: \Rn \to \mathbb{R}, \quad \norm{x}_2 = \sqrt{x^\top x}$$

Le macro valgono anche più avanti: $g: \Rn \to \Rn$ e $\norm{v} \le 1$.

Simboli vari: $\nabla \cdot \vec{E} = \frac{\rho}{\varepsilon_0}$, $\hbar\omega$, $\langle \psi | \phi \rangle$, $\overbrace{1+2+\cdots+n}^{n \text{ termini}}$, $\xrightarrow{\text{limite}}$, $\cancel{x}$, $\comandoinesistente{x}$ (comando sconosciuto: deve comparire in rosso senza rompere la pagina).

Formula sbagliata che deve mostrare l'errore senza bloccare il resto: $\frac{1}{$.

Testo che **non** deve diventare formula: costa $5 e poi $10, oppure 3 $ a testa, e `$codice$` resta codice.

## Chimica

Formule chimiche con `\ce`: acqua $\ce{H2O}$, ione solfato $\ce{SO4^2-}$, isotopo $\ce{^{14}_{6}C}$.

$$\ce{2H2 + O2 -> 2H2O} \qquad \ce{CO2 + C <=> 2CO} \qquad \ce{Zn^2+ + 2OH- -> Zn(OH)2 v}$$

Unità di misura con `\pu`: $\pu{123 kJ/mol}$, $\pu{1.2e3 kg*m/s^2}$.

## Diagrammi

Diagramma di flusso:

```mermaid
flowchart LR
    A[Doppio clic su un file .md] --> B{SeeMD è già aperto?}
    B -- No --> C[Apre una finestra]
    B -- Sì --> D{Come aprirlo?}
    D --> E[Affianca]
    D --> F[Nuova finestra]
    D --> G[Sostituisci]
```

Diagramma di sequenza:

```mermaid
sequenceDiagram
    participant U as Utente
    participant E as Esplora file
    participant S as SeeMD
    U->>E: doppio clic su note.md
    E->>S: avvia SeeMD.exe note.md
    S-->>S: è già in esecuzione?
    S->>U: chiede dove aprire il file
    U->>S: Affianca
```

Diagramma di Gantt:

```mermaid
gantt
    title Piano di prova
    dateFormat YYYY-MM-DD
    section Lettura
    Vetrina Markdown :a1, 2026-11-01, 3d
    Formule e diagrammi :after a1, 2d
    section Finestre
    Affiancamento :2026-11-04, 2d
```

Grafico a torta:

```mermaid
pie title Elementi di questo file
    "Formule" : 45
    "Diagrammi" : 35
    "Link" : 20
```

Diagramma con un errore di sintassi (deve mostrare un avviso):

```mermaid
flowchart LR
    A --> 
```

## Link e navigazione

- [Torna all'inizio](#formule-e-diagrammi-e-link) (ancora sbagliata di proposito: compare un avviso)
- [Torna all'inizio, ancora giusta](#formule-diagrammi-e-link)
- [Vetrina: sezione Tabelle](01-vetrina-markdown.md#tabelle)
- [Vetrina: riquadri di avviso](01-vetrina-markdown.md#riquadri-di-avviso-stile-github)
- Ctrl+clic su [questo link](01-vetrina-markdown.md) apre il file **affiancato**; Maiusc+clic lo apre in una **nuova finestra**
- [File nella sottocartella](assets/sotto/annidato.md) e da lì si torna indietro con Alt+←
- [Sito esterno](https://www.markdownguide.org/extended-syntax/) si apre nel browser predefinito
- [Email](mailto:esempio@example.com) apre il programma di posta

## Ricaricamento automatico

Apri questo file in un editor, modificalo e salva: SeeMD lo aggiorna da solo mantenendo la posizione di lettura.
