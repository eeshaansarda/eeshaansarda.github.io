# 🌌 eeshaansarda.github.io

My personal page: a minimal landing page with a drifting starfield behind my name.

## 🌐 About

The site is live at [eeshaansarda.github.io](https://eeshaansarda.github.io), served by GitHub Pages from the `master` branch. It has a name header, a "Computer Science Graduate" footer, and links to my GitHub profile and my résumé.

## ✨ What it does

* Shows my name over an animated starry background
* Links to [GitHub](https://github.com/eeshaansarda/) and to the résumé PDF (`static/Resume - Eeshaan Sarda.pdf`)

## 🧠 How it works

It is plain HTML, CSS and JavaScript, with no build step or dependencies (apart from the Spectral web font loaded from Google Fonts).

| File | Purpose |
| ---- | ------- |
| `index.html` | Page structure |
| `css/style.css` | Layout and colours |
| `js/script.js` | Draws the moving stars on a full-screen `<canvas>` |
| `static/` | The résumé PDF |

## 🏗️ Run it locally

Open `index.html` in a browser, or serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## 📄 Résumé

[Resume - Eeshaan Sarda.pdf](./static/Resume%20-%20Eeshaan%20Sarda.pdf)
