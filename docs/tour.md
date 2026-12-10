# A short tour of SeeMD

SeeMD opens a Markdown file and draws it the way it was meant to be read: proper type, formulas, diagrams and code, in a window that stays out of the way. Press **Ctrl+E** to edit, and the page follows every keystroke.

> [!TIP]
> **Ctrl+B** opens the sidebar: the headings of this page, or the other Markdown files in its folder.

## Formulas

The heat equation, typeset with KaTeX:

$$
\frac{\partial u}{\partial t} = \alpha \, \nabla^2 u
$$

Inline maths works too: the Gaussian integral is $\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}$.

## Diagrams

```mermaid
flowchart LR
    A[Plain text] --> B{SeeMD}
    B --> C[Formulas]
    B --> D[Diagrams]
    B --> E[Code]
```

## Code

```python
def diffuse(u, alpha, dt, dx):
    lap = (u[:-2] - 2 * u[1:-1] + u[2:]) / dx**2
    return u[1:-1] + alpha * dt * lap
```

## Tables and lists

| Feature      | Shortcut | Notes                           |
|--------------|----------|---------------------------------|
| Edit         | Ctrl+E   | Live preview, side by side    |
| Find         | Ctrl+F   | Also replaces in the editor   |
| Sidebar      | Ctrl+B   | Headings, or the folder's files |
| Print or PDF | Ctrl+P   | Formulas and diagrams included |

- [x] Read any `.md` file
- [x] Edit with a live preview
- [ ] Your next document
