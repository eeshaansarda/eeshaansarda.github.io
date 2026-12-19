# 🌌 eeshaansarda.github.io

My personal page: thousands of dots assemble my name, then redraw themselves into a picture of each section as you scroll.

## 🌐 About

The site is live at [eeshaansarda.github.io](https://eeshaansarda.github.io), served by GitHub Pages from the `master` branch.
It covers what I do now at Simplismart, selected work, everything else I have built, my experience, and how to reach me.

## ✨ What it does

* Assembles my name from thousands of dots, which part around your pointer and spring back
* Redraws the dots into a picture for each section: the console I work on, each selected project, a career timeline and a blue full stop
* Plays a Gosper glider gun in the same dots, a nod to my 2020 Game of Life project; hover any other project to see its drawing
* Stays a complete, readable page without WebGL2 or JavaScript, and holds the dots still when reduced motion is on

## 🧠 How it works

It is plain HTML, CSS and JavaScript, with no build step, framework or dependencies.
All content is written in `index.html`; the script only decorates it.
The dots are simulated on the GPU with WebGL2 transform feedback, and their targets are sampled from drawings on an offscreen canvas.
The animation loop sleeps once the dots settle and wakes on scroll, pointer movement or resize.

| File | Purpose |
| ---- | ------- |
| `index.html` | All page content |
| `css/style.css` | Layout, type and colours |
| `js/field.js` | The dots: physics, drawings and scene changes |
| `fonts/` | Self-hosted Spectral and Hanken Grotesk, with their SIL Open Font Licenses |
| `404.html` | The page GitHub Pages shows for missing URLs |
| `og.png`, `favicon.*`, `apple-touch-icon.png` | Link preview image and icons |
| `resume.pdf` | The résumé, built from `resume/resume.tex` |
| `resume/` | LaTeX sources: `resume.tex` (the linked résumé) and `resume-product.tex` (a product-manager version, not linked) |

## 🏗️ Run it locally

Serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## 📄 Résumé

[resume.pdf](./resume.pdf), served at [eeshaansarda.github.io/resume.pdf](https://eeshaansarda.github.io/resume.pdf).
To rebuild it, compile `resume/resume.tex` with pdfLaTeX (two runs) and copy the result to `resume.pdf`.
